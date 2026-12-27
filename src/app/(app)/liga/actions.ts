"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "@/lib/shared-cache";
import { ensureProfile } from "@/services/profile-ensure";
import { LEAGUE_COOKIE, leagueCookieValue, validLeagueSlug } from "@/lib/league";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { audit } from "@/services/audit";
import { getSession } from "@/services/auth";
import { getCurrentLeague, listLeagues, visibleLeagues } from "@/services/league";
import { generateJoinCode, missing, normalizeCode } from "@/lib/championship";
import { randomInt } from "node:crypto";

/** Troca a liga do seletor do topo (guardada num cookie por 1 ano). */
export async function setLeague(slug: string): Promise<{ ok: boolean; message: string }> {
  if (!validLeagueSlug(slug)) return { ok: false, message: "Liga inválida." };
  const league = (await visibleLeagues()).find((l) => l.slug === slug);
  if (!league) return { ok: false, message: "Você não participa dessa liga." };
  (await cookies()).set(LEAGUE_COOKIE, leagueCookieValue(slug), {
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
    sameSite: "lax",
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
  });
  revalidatePath("/", "layout");
  return { ok: true, message: `Liga: ${league.name}.` };
}

/** Renomeia uma liga (só o super admin). */
export async function renameLeague(id: string, name: string): Promise<{ ok: boolean; message: string }> {
  const session = await getSession();
  if (!session?.isSuperAdmin) return { ok: false, message: "Só o super admin renomeia as ligas." };
  const clean = name.replace(/\s+/g, " ").trim();
  if (clean.length < 3 || clean.length > 40) return { ok: false, message: "Use um nome de 3 a 40 caracteres." };
  if (!/^[0-9a-f-]{36}$/i.test(id)) return { ok: false, message: "Liga inválida." };
  const admin = createSupabaseAdminClient();
  if (!admin) return { ok: false, message: "O banco de dados não está configurado no servidor." };
  const { data: before } = await admin.from("communities").select("name").eq("id", id).maybeSingle();
  if (!before) return { ok: false, message: "Liga não encontrada." };
  const { error } = await admin.from("communities").update({ name: clean }).eq("id", id);
  if (error) return { ok: false, message: "Não foi possível salvar o nome." };
  await audit({
    action: "league.rename",
    outcome: "success",
    actorId: session.id,
    detail: { leagueId: id, de: before.name, para: clean },
  });
  revalidatePath("/", "layout");
  return { ok: true, message: `Liga renomeada: ${clean}.` };
}

/* -------------------------- Convite e membros (Fase 4) -------------------------- */

type Result = { ok: boolean; message: string };
const validId = (id: string) => /^[0-9a-f-]{36}$/i.test(id);
const MIGRATION = "Rode a migração 0049_league_access.sql no Supabase.";
const secureRandom = () => randomInt(0, 1_000_000_000) / 1_000_000_000;

/**
 * Quem gerencia a liga: na liga atual, o super admin ou quem é admin dela (admin de outra
 * liga não vale aqui); numa liga escolhida pelo id (tela Comunidade), só o super admin.
 */
async function leagueManager(leagueId?: string) {
  const session = await getSession();
  if (leagueId) {
    const admin = createSupabaseAdminClient();
    if (!session?.isSuperAdmin) return { error: "Só o super admin gerencia todas as ligas." } as const;
    const league = ((await listLeagues()) ?? []).find((l) => l.id === leagueId);
    if (!league || !admin) return { error: "Liga não encontrada." } as const;
    return { session, league, admin } as const;
  }
  const league = await getCurrentLeague();
  const admin = createSupabaseAdminClient();
  if (!session || !league || league.none || !admin) return { error: "Escolha uma liga no topo da página." } as const;
  if (!session.isSuperAdmin && session.communityRole !== "admin" && session.communityRole !== "owner")
    return { error: "Apenas administradores da liga." } as const;
  return { session, league, admin } as const;
}

function refreshAll() {
  revalidatePath("/", "layout");
}

/** Entra na liga pelo código do convite (link /liga/entrar?codigo=...). */
export async function joinLeagueByCode(raw: string): Promise<Result & { slug?: string }> {
  const session = await getSession();
  if (!session) return { ok: false, message: "Entre na sua conta para usar o convite." };
  const code = normalizeCode(raw);
  if (code.length !== 6) return { ok: false, message: "O código tem 6 letras e números." };
  const admin = createSupabaseAdminClient();
  if (!admin) return { ok: false, message: "O banco de dados não está configurado no servidor." };
  const { data: invite, error } = await admin
    .from("league_codes")
    .select("league_id, communities(slug, name)")
    .eq("code", code)
    .maybeSingle();
  if (error) return { ok: false, message: missing(error.code) ? MIGRATION : "Não foi possível usar o código." };
  const league = (Array.isArray(invite?.communities) ? invite.communities[0] : invite?.communities) as
    { slug: string; name: string } | undefined;
  if (!invite || !league) {
    await audit({ action: "league.join", outcome: "invalid_code", actorId: session.id });
    return { ok: false, message: "Código não encontrado. Confira com o admin da liga." };
  }
  const { data: before } = await admin
    .from("league_members")
    .select("active")
    .eq("league_id", invite.league_id)
    .eq("user_id", session.id)
    .maybeSingle();
  // Sem perfil o banco recusa a entrada: garante o perfil antes (regra do cadastro faltando).
  await ensureProfile({ id: session.id, email: session.email }, admin);
  const { error: joinError } = await admin
    .from("league_members")
    .upsert({ league_id: invite.league_id, user_id: session.id, active: true }, { onConflict: "league_id,user_id" });
  if (joinError) {
    console.error("[liga] entrar pelo código:", joinError.code, joinError.message);
    return { ok: false, message: "Não foi possível entrar na liga." };
  }
  // Quem é novo na liga começa no ELO inicial do nível GC.
  if (!before) await admin.rpc("recompute_league_elo", { p_league: invite.league_id });
  (await cookies()).set(LEAGUE_COOKIE, leagueCookieValue(league.slug), {
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
    sameSite: "lax",
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
  });
  await audit({
    action: "league.join",
    outcome: "success",
    actorId: session.id,
    detail: { liga: league.slug, ja_era_membro: before?.active === true },
  });
  refreshAll();
  return {
    ok: true,
    slug: league.slug,
    message: before?.active ? `Você já está no ${league.name}.` : `Bem-vindo ao ${league.name}!`,
  };
}

/** Código de convite da liga atual (cria na primeira vez). */
export async function leagueInvite(leagueId?: string): Promise<Result & { code?: string }> {
  const r = await leagueManager(leagueId);
  if ("error" in r) return { ok: false, message: r.error ?? "Sem permissão." };
  const { data, error } = await r.admin.from("league_codes").select("code").eq("league_id", r.league.id).maybeSingle();
  if (error) return { ok: false, message: missing(error.code) ? MIGRATION : "Não foi possível ler o código." };
  if (data) return { ok: true, message: "", code: data.code as string };
  return newCode(r);
}

/** Gera outro código (o anterior deixa de valer; quem já entrou continua na liga). */
export async function regenerateLeagueCode(leagueId?: string): Promise<Result & { code?: string }> {
  const r = await leagueManager(leagueId);
  if ("error" in r) return { ok: false, message: r.error ?? "Sem permissão." };
  return newCode(r);
}

async function newCode(r: Exclude<Awaited<ReturnType<typeof leagueManager>>, { error: string }>) {
  for (let i = 0; i < 5; i++) {
    const code = generateJoinCode(secureRandom);
    const { error } = await r.admin
      .from("league_codes")
      .upsert({ league_id: r.league.id, code, updated_at: new Date().toISOString() }, { onConflict: "league_id" });
    if (!error) {
      await audit({
        action: "league.code",
        outcome: "success",
        actorId: r.session.id,
        detail: { liga: r.league.slug },
      });
      return { ok: true, message: "Novo código gerado. O anterior deixou de valer.", code };
    }
    if (error.code !== "23505")
      return { ok: false, message: missing(error.code) ? MIGRATION : "Não foi possível gerar." };
  }
  return { ok: false, message: "Não foi possível gerar um código. Tente de novo." };
}

/** Adiciona (ou reativa) e remove alguém da liga atual. */
export async function setLeagueMember(userId: string, on: boolean, leagueId?: string): Promise<Result> {
  const r = await leagueManager(leagueId);
  if ("error" in r) return { ok: false, message: r.error ?? "Sem permissão." };
  if (!validId(userId)) return { ok: false, message: "Jogador inválido." };
  // Acesso a uma liga só vem de outra pessoa: só o super admin pode se dar acesso.
  if (on && userId === r.session.id && !r.session.isSuperAdmin)
    return { ok: false, message: "Só o super admin pode se dar acesso a uma liga. Peça a outro admin." };
  if (!on && userId === r.session.id && !r.session.isSuperAdmin)
    return { ok: false, message: "Você não pode remover a si mesmo." };
  const { data: before } = await r.admin
    .from("league_members")
    .select("user_id")
    .eq("league_id", r.league.id)
    .eq("user_id", userId)
    .maybeSingle();
  const { error } = on
    ? await r.admin
        .from("league_members")
        .upsert({ league_id: r.league.id, user_id: userId, active: true }, { onConflict: "league_id,user_id" })
    : await r.admin
        .from("league_members")
        .update({ active: false, role: "player" })
        .eq("league_id", r.league.id)
        .eq("user_id", userId);
  if (error) return { ok: false, message: missing(error.code) ? MIGRATION : "Não foi possível salvar." };
  if (on && !before) await r.admin.rpc("recompute_league_elo", { p_league: r.league.id });
  await audit({
    action: on ? "league.member_add" : "league.member_remove",
    outcome: "success",
    actorId: r.session.id,
    detail: { liga: r.league.slug, userId },
  });
  refreshAll();
  return { ok: true, message: on ? `Adicionado ao ${r.league.name}.` : `Removido do ${r.league.name}.` };
}

/** Torna (ou deixa de ser) admin da liga atual. */
export async function setLeagueAdmin(userId: string, on: boolean, leagueId?: string): Promise<Result> {
  const r = await leagueManager(leagueId);
  if ("error" in r) return { ok: false, message: r.error ?? "Sem permissão." };
  if (!validId(userId)) return { ok: false, message: "Jogador inválido." };
  // Um admin pode tornar outra pessoa admin, mas não a si mesmo (só o super admin).
  if (on && userId === r.session.id && !r.session.isSuperAdmin)
    return { ok: false, message: "Só o super admin pode se tornar admin. Peça a outro admin." };
  if (!on && userId === r.session.id && !r.session.isSuperAdmin)
    return { ok: false, message: "Peça a outro admin para tirar o seu acesso." };
  const { data, error } = await r.admin
    .from("league_members")
    .update({ role: on ? "admin" : "player" })
    .eq("league_id", r.league.id)
    .eq("user_id", userId)
    .eq("active", true)
    .select("user_id");
  if (error) return { ok: false, message: missing(error.code) ? MIGRATION : "Não foi possível salvar." };
  if (!data?.length) return { ok: false, message: "A pessoa precisa ser membro da liga." };
  await audit({
    action: on ? "league.admin_add" : "league.admin_remove",
    outcome: "success",
    actorId: r.session.id,
    detail: { liga: r.league.slug, userId },
  });
  refreshAll();
  return { ok: true, message: on ? `Agora é admin do ${r.league.name}.` : `Deixou de ser admin do ${r.league.name}.` };
}

/* ------------------------------ Comunidade (super admin) ------------------------------ */

const slugify = (s: string) =>
  s
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40) || "liga";

/** Cria uma liga nova (um mix novo, com dia da semana). */
export async function createLeague(name: string, weekday: number | null): Promise<Result> {
  const session = await getSession();
  if (!session?.isSuperAdmin) return { ok: false, message: "Só o super admin cria ligas." };
  const clean = name.replace(/\s+/g, " ").trim();
  if (clean.length < 3 || clean.length > 40) return { ok: false, message: "Use um nome de 3 a 40 caracteres." };
  if (weekday != null && !(Number.isInteger(weekday) && weekday >= 0 && weekday <= 6))
    return { ok: false, message: "Dia da semana inválido." };
  const admin = createSupabaseAdminClient();
  if (!admin) return { ok: false, message: "O banco de dados não está configurado no servidor." };
  const { data: rows, error: listError } = await admin.from("communities").select("slug, sort_order");
  if (listError) return { ok: false, message: "Não foi possível criar a liga." };
  const used = new Set((rows ?? []).map((r) => r.slug as string));
  const base = slugify(clean);
  let slug = base;
  for (let n = 2; used.has(slug) || slug === "geral" || slug === "sem-liga"; n++) slug = `${base}-${n}`;
  const order = Math.max(0, ...(rows ?? []).map((r) => Number(r.sort_order ?? 0))) + 1;
  const { error } = await admin
    .from("communities")
    .insert({ slug, name: clean, description: null, starting_elo: 0, weekday, sort_order: order });
  if (error) return { ok: false, message: "Não foi possível criar a liga." };
  await audit({ action: "league.create", outcome: "success", actorId: session.id, detail: { slug, name: clean } });
  refreshAll();
  return { ok: true, message: `Liga criada: ${clean}. Gere o convite e crie a agenda do mix nela.` };
}

/** Exclui uma liga sem nenhum mix (finalizado ou agendado). */
export async function deleteLeague(id: string): Promise<Result> {
  const session = await getSession();
  if (!session?.isSuperAdmin) return { ok: false, message: "Só o super admin exclui ligas." };
  if (!validId(id)) return { ok: false, message: "Liga inválida." };
  const admin = createSupabaseAdminClient();
  if (!admin) return { ok: false, message: "O banco de dados não está configurado no servidor." };
  const [{ data: league }, { count: matches }, { count: schedules }] = await Promise.all([
    admin.from("communities").select("slug, name").eq("id", id).maybeSingle(),
    admin.from("mix_matches").select("id", { count: "exact", head: true }).eq("league_id", id),
    admin.from("mix_schedules").select("id", { count: "exact", head: true }).eq("community_id", id),
  ]);
  if (!league) return { ok: false, message: "Liga não encontrada." };
  if (league.slug === "principal") return { ok: false, message: "A liga principal não pode ser excluída." };
  if (matches || schedules)
    return {
      ok: false,
      message: "Esta liga já tem mixes ou agenda. Para não perder histórico, só ligas vazias podem ser excluídas.",
    };
  const { error } = await admin.from("communities").delete().eq("id", id);
  if (error) return { ok: false, message: "Não foi possível excluir a liga." };
  await audit({ action: "league.delete", outcome: "success", actorId: session.id, detail: { slug: league.slug } });
  refreshAll();
  return { ok: true, message: `Liga excluída: ${league.name}.` };
}

/* ------------------------------ Titulares ------------------------------ */

const STARTERS_MIGRATION = "Rode a migração 0054_league_starters.sql no Supabase.";

/** Marca (ou desmarca) um membro como titular da liga: entra na abertura das inscrições. */
export async function setLeagueStarter(userId: string, on: boolean, leagueId?: string): Promise<Result> {
  const r = await leagueManager(leagueId);
  if ("error" in r) return { ok: false, message: r.error ?? "Sem permissão." };
  if (!validId(userId)) return { ok: false, message: "Jogador inválido." };
  const { data, error } = await r.admin
    .from("league_members")
    .update({ starter: on })
    .eq("league_id", r.league.id)
    .eq("user_id", userId)
    .eq("active", true)
    .select("user_id");
  if (error) return { ok: false, message: error.code === "42703" ? STARTERS_MIGRATION : "Não foi possível salvar." };
  if (!data?.length) return { ok: false, message: "A pessoa precisa ser membro da liga." };
  await audit({
    action: on ? "league.starter_add" : "league.starter_remove",
    outcome: "success",
    actorId: r.session.id,
    detail: { liga: r.league.slug, userId },
  });
  refreshAll();
  return {
    ok: true,
    message: on ? `Agora é titular do ${r.league.name}.` : `Deixou de ser titular do ${r.league.name}.`,
  };
}

/** Atraso da inscrição de quem não é titular, em minutos (0 = todos abrem juntos). */
/** Foto (capa) da liga: PNG em base64 (quadrado, reduzido no navegador) ou null para tirar. */
export async function setLeagueLogo(leagueId: string, logo: string | null): Promise<Result> {
  const r = await leagueManager(leagueId);
  if ("error" in r) return { ok: false, message: r.error ?? "Sem permissão." };
  if (logo !== null) {
    if (typeof logo !== "string" || logo.length > 400_000 || !/^[A-Za-z0-9+/=]+$/.test(logo))
      return { ok: false, message: "Imagem inválida ou grande demais." };
    // Confere a assinatura do PNG (o navegador sempre manda PNG).
    if (
      !Buffer.from(logo.slice(0, 12), "base64")
        .subarray(0, 4)
        .equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]))
    )
      return { ok: false, message: "Imagem inválida." };
  }
  const { error } = await r.admin
    .from("communities")
    .update({ logo, logo_updated_at: logo ? new Date().toISOString() : null })
    .eq("id", r.league.id);
  if (error)
    return {
      ok: false,
      message: error.code === "42703" ? "Rode a migração 0072_league_logo.sql no banco." : "Não foi possível salvar.",
    };
  await audit({
    action: logo ? "league.logo_set" : "league.logo_remove",
    outcome: "success",
    actorId: r.session.id,
    detail: { liga: r.league.slug },
  });
  refreshAll();
  return { ok: true, message: logo ? `Foto do ${r.league.name} atualizada.` : `Foto do ${r.league.name} removida.` };
}

export async function setStarterDelay(minutes: number, leagueId?: string): Promise<Result> {
  const r = await leagueManager(leagueId);
  if ("error" in r) return { ok: false, message: r.error ?? "Sem permissão." };
  if (!Number.isInteger(minutes) || minutes < 0 || minutes > 1440)
    return { ok: false, message: "Atraso inválido (0 a 24h)." };
  const { error } = await r.admin
    .from("communities")
    .update({ non_starter_delay_minutes: minutes })
    .eq("id", r.league.id);
  if (error) return { ok: false, message: error.code === "42703" ? STARTERS_MIGRATION : "Não foi possível salvar." };
  await audit({
    action: "league.starter_delay",
    outcome: "success",
    actorId: r.session.id,
    detail: { liga: r.league.slug, minutes },
  });
  refreshAll();
  const h = minutes % 60 ? `${minutes} min` : `${minutes / 60}h`;
  return {
    ok: true,
    message: minutes
      ? `Quem não é titular do ${r.league.name} se inscreve ${h} depois da abertura.`
      : `Atraso desligado: todos do ${r.league.name} abrem juntos.`,
  };
}
