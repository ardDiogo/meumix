"use server";

import { eloInLeague, getCurrentLeague, listLeagues } from "@/services/league";
import { recomputeBadgesSafely } from "@/services/badge-sync";
import { randomInt } from "node:crypto";
import { revalidatePath } from "@/lib/shared-cache";
import { canManageAdmins, isSuperAdminEmail, isPlatformAdmin } from "@/lib/auth/permissions";
import { validateDisplayName, validatePassword } from "@/lib/auth/validation";
import { fetchSteamProfile, parseSteamInput, pendingSteamLink } from "@/lib/integrations/steam";
import { resolveTwitchLogin } from "@/services/twitch";
import { resolveYoutubeChannel } from "@/services/youtube";
import { youtubeChannelUrl } from "@/lib/youtube";
import { deleteAccount } from "@/services/account";
import { ELO_CAP, levelForElo } from "@/lib/levels";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { isMasked } from "@/lib/pii-mask";
import { audit } from "@/services/audit";
import { getSession } from "@/services/auth";
import { confirmLinkUrl, ensureConfirmTokens, getOrCreateConfirmToken } from "@/services/confirm-links";
import { getLevels } from "@/services/levels";

export type UserActionResult = { ok: true; message: string } | { ok: false; message: string };

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Carrega o alvo e confere a hierarquia: administradores gerenciam jogadores;
 * só o master gerencia administradores; o master não é alterado por aqui.
 */
async function authorize(userId: string) {
  const session = await getSession();
  if (!isPlatformAdmin(session)) return { error: "Apenas administradores podem gerenciar usuários." } as const;
  const admin = createSupabaseAdminClient();
  if (!admin) return { error: "Gestão de usuários não configurada no servidor." } as const;

  const { data, error } = await admin.auth.admin.getUserById(userId);
  if (error || !data.user) return { error: "Usuário não encontrado." } as const;
  const target = data.user;
  const targetIsMaster = isSuperAdminEmail(target.email, !!target.email_confirmed_at);
  const { data: profile } = await admin.from("profiles").select("role, elo, level").eq("id", userId).maybeSingle();
  const targetIsAdmin = profile?.role === "admin";
  const isSelf = session!.id === userId;

  if (targetIsMaster && !isSelf) return { error: "O super administrador não pode ser alterado por aqui." } as const;
  if (targetIsAdmin && !isSelf && !canManageAdmins(session)) {
    return { error: "Apenas o master pode alterar outro administrador." } as const;
  }
  return { session: session!, admin, target, profile, isSelf } as const;
}

function refresh() {
  revalidatePath("/", "layout");
}

/* ------------------------------ Editar dados ------------------------------ */

export interface UserDataInput {
  nick: string;
  fullName: string;
  email: string;
  steam: string;
  /** Canal da Twitch (link ou nome); vazio remove. */
  twitch: string;
  /** Canal do YouTube (@nome ou link); vazio remove; ausente não mexe. */
  youtube?: string;
}

export async function updateUserData(userId: string, input: UserDataInput): Promise<UserActionResult> {
  const auth = await authorize(userId);
  if ("error" in auth) return { ok: false, message: auth.error! };
  const { admin, target, session } = auth;

  const nick = input.nick.trim().replace(/\s+/g, " ");
  // P-14: o admin (não o super) recebe e-mail e nome mascarados; campo vazio mantém o atual.
  const masked = !session.isSuperAdmin;
  if (isMasked(input.email) || isMasked(input.fullName)) {
    return { ok: false, message: "Digite o dado completo (ou deixe o campo vazio para manter o atual)." };
  }
  const { data: currentName } = masked
    ? await admin.from("profiles").select("full_name").eq("id", userId).maybeSingle()
    : { data: null };
  const fullName =
    masked && !input.fullName.trim()
      ? ((currentName?.full_name as string | null) ?? "")
      : input.fullName.trim().replace(/\s+/g, " ");
  const email = masked && !input.email.trim() ? (target.email ?? "").toLowerCase() : input.email.trim().toLowerCase();
  const nickError = validateDisplayName(nick);
  if (nickError) return { ok: false, message: nickError };
  if (fullName.length > 80) return { ok: false, message: "Nome muito longo." };
  if (!EMAIL.test(email)) return { ok: false, message: "E-mail inválido." };
  if (email !== (target.email ?? "").toLowerCase() && isSuperAdminEmail(target.email, true)) {
    return { ok: false, message: "O e-mail do super administrador não pode ser trocado por aqui." };
  }

  // Steam: só busca de novo se o link mudou.
  const { data: current } = await admin.from("profiles").select("steam_url").eq("id", userId).maybeSingle();
  const steamInput = input.steam.trim();
  let steamPatch: Record<string, unknown> = {};
  let steamLater = false;
  if (!steamInput) {
    if (current?.steam_url) steamPatch = { steam_id: null, steam_url: null, avatar_url: null, steam_synced_at: null };
  } else {
    const parsed = parseSteamInput(steamInput);
    if (!parsed) return { ok: false, message: "Link da Steam inválido. Ex.: https://steamcommunity.com/id/seunick" };
    // Mesmo link já salvo (com número, ou apelido ainda aguardando a Steam): não busca de novo.
    const sameLink =
      !!current?.steam_url &&
      (parsed.kind === "id64"
        ? current.steam_url.endsWith(`/profiles/${parsed.value}`)
        : current.steam_url.toLowerCase().endsWith(`/id/${encodeURIComponent(parsed.value)}`.toLowerCase()));
    if (!sameLink) {
      try {
        const p = await fetchSteamProfile(parsed);
        steamPatch = {
          steam_id: p.steamId,
          steam_url: p.profileUrl,
          avatar_url: p.avatarUrl,
          steam_synced_at: new Date().toISOString(),
        };
      } catch (e) {
        // Steam limitando as consultas: vincula o link agora; número (se faltar) e foto vêm depois.
        const pending = pendingSteamLink(parsed, e);
        if (pending) {
          steamPatch = { steam_id: pending.steamId, steam_url: pending.steamUrl, steam_synced_at: null };
          steamLater = true;
        } else
          return {
            ok: false,
            message: `Não foi possível ler o perfil na Steam (${e instanceof Error ? e.message : "erro"}).`,
          };
      }
    }
  }

  // Twitch: só grava se mudou (sem a migração 0022, o resto continua salvando).
  const { data: twitchRow, error: twitchReadError } = await admin
    .from("profiles")
    .select("twitch_login")
    .eq("id", userId)
    .maybeSingle();
  const twitch = await resolveTwitchLogin(input.twitch ?? "");
  if (!twitch.ok) return { ok: false, message: twitch.message };
  const twitchChanged = !twitchReadError && (twitchRow?.twitch_login ?? null) !== twitch.login;
  if (twitchReadError && twitch.login) {
    return { ok: false, message: "Rode a migração 0022_twitch.sql no Supabase para cadastrar a Twitch." };
  }

  // YouTube: só consulta o YouTube se o campo mudou (sem a migração 0067, o resto continua salvando).
  let youtubePatch: Record<string, unknown> = {};
  if (input.youtube !== undefined) {
    const { data: ytRow, error: ytReadError } = await admin
      .from("profiles")
      .select("youtube_channel_id, youtube_handle")
      .eq("id", userId)
      .maybeSingle();
    const currentId = (ytRow?.youtube_channel_id as string | null | undefined) ?? null;
    const currentUrl = currentId ? youtubeChannelUrl(currentId, (ytRow?.youtube_handle as string | null) ?? null) : "";
    const ytInput = input.youtube.trim();
    if (ytReadError) {
      if (ytInput)
        return { ok: false, message: "Rode a migração 0067_youtube.sql no Supabase para cadastrar o YouTube." };
    } else if (ytInput !== currentUrl) {
      const yt = await resolveYoutubeChannel(ytInput);
      if (!yt.ok) return { ok: false, message: yt.message };
      if (
        (yt.channel?.channelId ?? null) !== currentId ||
        (yt.channel?.handle ?? null) !== (ytRow?.youtube_handle ?? null)
      ) {
        youtubePatch = {
          youtube_channel_id: yt.channel?.channelId ?? null,
          youtube_handle: yt.channel?.handle ?? null,
        };
      }
    }
  }

  if (email !== (target.email ?? "").toLowerCase()) {
    const { error } = await admin.auth.admin.updateUserById(userId, { email, email_confirm: true });
    if (error) {
      return {
        ok: false,
        message: /already|registered|exists/i.test(error.message)
          ? "Esse e-mail já está em uso por outra conta."
          : "Não foi possível alterar o e-mail.",
      };
    }
  }

  const { error } = await admin
    .from("profiles")
    .update({
      display_name: nick,
      full_name: fullName || null,
      ...steamPatch,
      ...(twitchChanged ? { twitch_login: twitch.login } : {}),
      ...youtubePatch,
    })
    .eq("id", userId);
  if (error) {
    return {
      ok: false,
      message:
        error.code === "23505"
          ? error.message.includes("twitch")
            ? "Esse canal da Twitch já está cadastrado para outro jogador."
            : error.message.includes("youtube")
              ? "Esse canal do YouTube já está cadastrado para outro jogador."
              : "Esse perfil Steam já está vinculado a outro jogador."
          : error.code === "42703"
            ? "Rode as migrações 0008 e 0009 no Supabase."
            : "Não foi possível salvar.",
    };
  }
  await admin.auth.admin.updateUserById(userId, {
    user_metadata: { ...target.user_metadata, display_name: nick, full_name: fullName || null },
  });
  await audit({ action: "admin.user_edit", outcome: "success", actorId: session.id, detail: { userId, nick } });
  refresh();
  return {
    ok: true,
    message: steamLater
      ? `Dados de ${nick} salvos. A Steam está limitando as consultas agora: o perfil foi vinculado e a foto chega sozinha em alguns minutos.`
      : `Dados de ${nick} salvos.`,
  };
}

/* ------------------------------- Editar ELO ------------------------------- */

export async function updateUserElo(userId: string, elo: number, gcLevel?: number | null): Promise<UserActionResult> {
  const auth = await authorize(userId);
  if ("error" in auth) return { ok: false, message: auth.error! };
  const { admin, profile, session } = auth;
  if (!Number.isInteger(elo) || elo < 0 || elo > ELO_CAP) {
    return { ok: false, message: `O ELO deve ser um número inteiro de 0 a ${ELO_CAP}.` };
  }
  if (gcLevel != null && (!Number.isInteger(gcLevel) || gcLevel < 0 || gcLevel > 20)) {
    return { ok: false, message: "Nível GC inválido." };
  }
  const level = levelForElo(elo, await getLevels()).level;
  const league = await getCurrentLeague();

  // Com ligas: o ELO é o da liga do topo, guardado como ajuste que vale nos próximos mixes.
  if (league) {
    const before = (await eloInLeague(admin, league.id, [userId])).get(userId);
    const oldElo = before?.elo ?? 0;
    if (gcLevel != null) {
      const { error } = await admin.from("profiles").update({ gc_level: gcLevel }).eq("id", userId);
      if (error) return { ok: false, message: "Não foi possível salvar o nível GC." };
    }
    const { data: newElo, error } = await admin.rpc("set_league_elo", {
      p_league: league.id,
      p_user: userId,
      p_elo: elo,
    });
    if (error) {
      console.error("[elo] liga:", error.code, error.message);
      return {
        ok: false,
        message:
          error.code === "PGRST202"
            ? "Rode a migração 0047_leagues_badges.sql no Supabase."
            : "Não foi possível salvar o ELO.",
      };
    }
    // O nível GC mexe no ELO inicial das outras ligas também.
    if (gcLevel != null) {
      const leagues = (await listLeagues()) ?? [];
      await Promise.all(
        leagues.filter((l) => l.id !== league.id).map((l) => admin.rpc("recompute_league_elo", { p_league: l.id })),
      );
    }
    const final = (newElo as number | null) ?? elo;
    await admin.from("elo_change_logs").insert({
      user_id: userId,
      old_elo: oldElo,
      new_elo: final,
      old_level: before?.level ?? 1,
      new_level: levelForElo(final, await getLevels()).level,
      reason: `ajuste manual (${league.name})`,
      changed_by: session.id,
      league_id: league.id,
    });
    await audit({
      action: "admin.elo_edit",
      outcome: "success",
      actorId: session.id,
      detail: { userId, from: oldElo, to: final, liga: league.slug },
    });
    await recomputeBadgesSafely();
    refresh();
    return {
      ok: true,
      message: `ELO no ${league.name}: ${oldElo} → ${final} (nível ${levelForElo(final, await getLevels()).level}).`,
    };
  }

  const oldElo = (profile?.elo as number | undefined) ?? 0;
  const { error } = await admin
    .from("profiles")
    .update({ elo, level, last_elo_change: elo - oldElo, ...(gcLevel != null ? { gc_level: gcLevel } : {}) })
    .eq("id", userId);
  if (error) return { ok: false, message: "Não foi possível salvar o ELO." };
  await admin.from("elo_change_logs").insert({
    user_id: userId,
    old_elo: oldElo,
    new_elo: elo,
    old_level: profile?.level ?? null,
    new_level: level,
    reason: "ajuste manual",
    changed_by: session.id,
  });
  await audit({
    action: "admin.elo_edit",
    outcome: "success",
    actorId: session.id,
    detail: { userId, from: oldElo, to: elo },
  });
  // O ranking mudou: o Rei do Mix pode mudar de dono.
  await recomputeBadgesSafely();
  refresh();
  return { ok: true, message: `ELO atualizado: ${oldElo} → ${elo} (nível ${level}).` };
}

/* ------------------------------ Resetar senha ------------------------------ */

/** Senha temporária legível (sem caracteres ambíguos). */
export async function suggestPassword(): Promise<string> {
  const chars = "abcdefghjkmnpqrstuvwxyz23456789";
  const pick = (n: number) => Array.from({ length: n }, () => chars[randomInt(chars.length)]).join("");
  return `mix-${pick(4)}-${pick(4)}`;
}

export async function resetUserPassword(userId: string, password: string): Promise<UserActionResult> {
  const auth = await authorize(userId);
  if ("error" in auth) return { ok: false, message: auth.error! };
  const invalid = validatePassword(password);
  if (invalid) return { ok: false, message: invalid };
  const { error } = await auth.admin.auth.admin.updateUserById(userId, { password });
  if (error) return { ok: false, message: "Não foi possível redefinir a senha." };
  await audit({ action: "admin.password_reset", outcome: "success", actorId: auth.session.id, detail: { userId } });
  return { ok: true, message: "Senha redefinida. Envie a nova senha ao jogador em particular." };
}

/* ------------------------------ Excluir usuário ------------------------------ */

export async function deleteUser(userId: string): Promise<UserActionResult> {
  const auth = await authorize(userId);
  if ("error" in auth) return { ok: false, message: auth.error! };
  if (auth.isSelf) return { ok: false, message: "Você não pode excluir a própria conta por aqui." };
  // Mesma exclusão do "Excluir minha conta": placares anonimizados, resto apagado.
  const result = await deleteAccount(auth.admin, userId);
  if (!result.ok) return { ok: false, message: result.message ?? "Não foi possível excluir o usuário." };
  // Sem e-mail nem nick no log: o titular não existe mais.
  await audit({ action: "admin.user_delete", outcome: "success", actorId: auth.session.id });
  refresh();
  return { ok: true, message: "Usuário excluído. Nos placares ele aparece como “Jogador removido”." };
}

/* --------------------------- Link pessoal (sem login) --------------------------- */

export type ConfirmLinkResult = { ok: true; message: string; url: string } | { ok: false; message: string };

/** Link pessoal de confirmação do jogador; `rotate` gera um novo e invalida o antigo. */
export async function getConfirmLink(userId: string, rotate = false): Promise<ConfirmLinkResult> {
  const auth = await authorize(userId);
  if ("error" in auth) return { ok: false, message: auth.error! };
  const token = await getOrCreateConfirmToken(userId, rotate);
  if (!token) return { ok: false, message: "Rode a migração 0017_confirm_links.sql no Supabase." };
  if (rotate) {
    await audit({
      action: "admin.rotate_confirm_link",
      outcome: "success",
      actorId: auth.session.id,
      detail: { user_id: userId },
    });
  }
  return {
    ok: true,
    message: rotate ? "Novo link gerado; o anterior parou de funcionar." : "",
    url: await confirmLinkUrl(token),
  };
}

export type ConfirmLinksResult =
  { ok: true; links: { userId: string; name: string; url: string }[] } | { ok: false; message: string };

/** Links pessoais de todos os jogadores (cria os que faltam), para enviar no privado. */
export async function listConfirmLinks(): Promise<ConfirmLinksResult> {
  const session = await getSession();
  if (!isPlatformAdmin(session)) return { ok: false, message: "Apenas administradores podem ver os links." };
  const admin = createSupabaseAdminClient();
  if (!admin) return { ok: false, message: "Banco de dados não configurado no servidor." };
  const { data, error } = await admin.from("profiles").select("id, display_name").order("display_name");
  if (error || !data) return { ok: false, message: "Não foi possível carregar os jogadores." };
  const tokens = await ensureConfirmTokens(data.map((p) => p.id as string));
  if (!tokens) return { ok: false, message: "Rode a migração 0017_confirm_links.sql no Supabase." };
  const base = (await confirmLinkUrl("x")).slice(0, -1);
  return {
    ok: true,
    links: data
      .filter((p) => tokens.has(p.id as string))
      .map((p) => ({
        userId: p.id as string,
        name: (p.display_name as string) ?? "Jogador",
        url: base + tokens.get(p.id as string)!,
      })),
  };
}

/* ------------------------- Dados pessoais (P-14) -------------------------- */

export type RevealResult = { ok: true; value: string | null } | { ok: false; message: string };

/**
 * Mostra o e-mail ou o nome completo de um jogador a um admin (o super admin já vê
 * tudo). Cada uso fica no log de auditoria: quem revelou o quê de quem.
 */
export async function revealUserPii(userId: string, field: "email" | "fullName"): Promise<RevealResult> {
  if (field !== "email" && field !== "fullName") return { ok: false, message: "Campo inválido." };
  const session = await getSession();
  if (!isPlatformAdmin(session)) return { ok: false, message: "Apenas administradores." };
  const admin = createSupabaseAdminClient();
  if (!admin) return { ok: false, message: "Gestão de usuários não configurada no servidor." };
  const [{ data, error }, { data: profile }] = await Promise.all([
    admin.auth.admin.getUserById(userId),
    admin.from("profiles").select("display_name, full_name").eq("id", userId).maybeSingle(),
  ]);
  if (error || !data.user) return { ok: false, message: "Usuário não encontrado." };
  const value = field === "email" ? (data.user.email ?? null) : ((profile?.full_name as string | null) ?? null);
  await audit({
    action: "admin.reveal_pii",
    outcome: "success",
    actorId: session!.id,
    detail: {
      userId,
      nick: (profile?.display_name as string | undefined) ?? null,
      field: field === "email" ? "e-mail" : "nome completo",
    },
  });
  return { ok: true, value };
}

/** Busca exata por e-mail (para o admin que não vê os e-mails): devolve só o id da conta. */
export async function findUserIdByEmail(email: string): Promise<string | null> {
  const session = await getSession();
  if (!isPlatformAdmin(session)) return null;
  const e = email.trim().toLowerCase();
  if (!EMAIL.test(e)) return null;
  const admin = createSupabaseAdminClient();
  if (!admin) return null;
  const { data } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
  return data?.users.find((u) => (u.email ?? "").toLowerCase() === e)?.id ?? null;
}
