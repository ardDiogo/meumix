"use server";

import { revalidatePath } from "@/lib/shared-cache";
import { isPlatformAdmin } from "@/lib/auth/permissions";
import { fetchSteamProfile, parseSteamInput, pendingSteamLink } from "@/lib/integrations/steam";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { audit } from "@/services/audit";
import { getSession } from "@/services/auth";
import { confirmLinkUrl, getOrCreateConfirmToken } from "@/services/confirm-links";
import { resolveTwitchLogin } from "@/services/twitch";
import { resolveYoutubeChannel } from "@/services/youtube";
import type { ConfirmLinkResult } from "../admin/user-actions";
import { checkRateLimit } from "@/services/rate-limit";

export type SteamResult =
  { ok: true; message: string; avatarUrl: string | null; steamUrl: string | null } | { ok: false; message: string };

/** O próprio jogador ou um administrador. */
async function authorize(targetUserId?: string) {
  const session = await getSession();
  if (!session) return { error: "Entre na sua conta para continuar." } as const;
  const userId = targetUserId ?? session.id;
  if (userId !== session.id && !isPlatformAdmin(session)) {
    return { error: "Apenas administradores podem alterar o perfil de outro jogador." } as const;
  }
  const admin = createSupabaseAdminClient();
  if (!admin) return { error: "O banco de dados não está configurado no servidor." } as const;
  return { session, userId, admin } as const;
}

function dbError(error: { code?: string } | null) {
  if (error?.code === "23505") return "Esse perfil Steam já está vinculado a outro jogador.";
  if (error?.code === "42703") return "Rode a migração 0009_steam.sql no Supabase para ativar a foto da Steam.";
  return "Não foi possível salvar.";
}

function refresh() {
  revalidatePath("/", "layout");
}

/** Vincula o perfil Steam (link, SteamID64 ou apelido) e importa a foto. */
export async function linkSteamProfile(input: string, targetUserId?: string): Promise<SteamResult> {
  const auth = await authorize(targetUserId);
  if ("error" in auth) return { ok: false, message: auth.error! };
  const limited = await checkRateLimit("profile_link", auth.session.id);
  if (limited) return { ok: false, message: limited };

  const parsed = parseSteamInput(input);
  if (!parsed) {
    return { ok: false, message: "Cole o link do perfil, ex.: https://steamcommunity.com/id/seunick" };
  }

  let profile: { steamId: string | null; steamUrl: string; avatarUrl: string | null; nickname: string | null };
  let later = false;
  try {
    const p = await fetchSteamProfile(parsed);
    profile = { steamId: p.steamId, steamUrl: p.profileUrl, avatarUrl: p.avatarUrl, nickname: p.nickname };
  } catch (e) {
    // Steam limitando as consultas: vincula o link agora; número (se faltar) e foto vêm depois.
    const pending = pendingSteamLink(parsed, e);
    if (!pending) {
      const reason = e instanceof Error ? e.message : "erro desconhecido";
      return { ok: false, message: `Não foi possível ler o perfil na Steam (${reason}).` };
    }
    profile = { ...pending, avatarUrl: null, nickname: null };
    later = true;
  }

  const { error } = await auth.admin
    .from("profiles")
    .update({
      steam_id: profile.steamId,
      steam_url: profile.steamUrl,
      ...(later ? {} : { avatar_url: profile.avatarUrl }),
      steam_synced_at: later ? null : new Date().toISOString(),
    })
    .eq("id", auth.userId);
  if (error) return { ok: false, message: dbError(error) };

  await audit({
    action: "profile.steam_link",
    outcome: "success",
    actorId: auth.session.id,
    detail: { userId: auth.userId, steamId: profile.steamId },
  });
  refresh();
  return {
    ok: true,
    message: later
      ? "Perfil Steam vinculado. A Steam está limitando as consultas agora: a foto chega sozinha em alguns minutos."
      : profile.avatarUrl
        ? `Perfil Steam vinculado${profile.nickname ? ` (${profile.nickname})` : ""}.`
        : "Perfil vinculado, mas a Steam não retornou foto.",
    avatarUrl: profile.avatarUrl,
    steamUrl: profile.steamUrl,
  };
}

export async function unlinkSteamProfile(targetUserId?: string): Promise<SteamResult> {
  const auth = await authorize(targetUserId);
  if ("error" in auth) return { ok: false, message: auth.error! };
  const { error } = await auth.admin
    .from("profiles")
    .update({ steam_id: null, steam_url: null, avatar_url: null, steam_synced_at: null })
    .eq("id", auth.userId);
  if (error) return { ok: false, message: dbError(error) };
  refresh();
  return { ok: true, message: "Perfil Steam removido.", avatarUrl: null, steamUrl: null };
}

/** O próprio jogador: link pessoal de confirmação; `rotate` gera um novo. */
export async function myConfirmLink(rotate = false): Promise<ConfirmLinkResult> {
  const session = await getSession();
  if (!session) return { ok: false, message: "Entre na sua conta para continuar." };
  const token = await getOrCreateConfirmToken(session.id, rotate);
  if (!token) return { ok: false, message: "Link pessoal indisponível no momento." };
  if (rotate) await audit({ action: "profile.rotate_confirm_link", outcome: "success", actorId: session.id });
  return {
    ok: true,
    message: rotate ? "Novo link gerado; o anterior parou de funcionar." : "",
    url: await confirmLinkUrl(token),
  };
}

export type TwitchResult = { ok: true; message: string; login: string | null } | { ok: false; message: string };

/**
 * Canal da Twitch (link twitch.tv/canal ou só o nome). Vazio remove.
 * Com a Twitch configurada, confere se o canal existe.
 */
export async function setTwitchChannel(input: string, targetUserId?: string): Promise<TwitchResult> {
  const auth = await authorize(targetUserId);
  if ("error" in auth) return { ok: false, message: auth.error! };
  const limited = await checkRateLimit("profile_link", auth.session.id);
  if (limited) return { ok: false, message: limited };
  const result = await resolveTwitchLogin(input);
  if (!result.ok) return result;
  const { login } = result;

  const { error } = await auth.admin.from("profiles").update({ twitch_login: login }).eq("id", auth.userId);
  if (error) {
    return {
      ok: false,
      message:
        error.code === "23505"
          ? "Esse canal da Twitch já está cadastrado para outro jogador."
          : error.code === "42703" || error.code === "PGRST204"
            ? "Rode a migração 0022_twitch.sql no Supabase."
            : "Não foi possível salvar.",
    };
  }
  await audit({
    action: "profile.twitch_link",
    outcome: "success",
    actorId: auth.session.id,
    detail: { userId: auth.userId, twitch: login },
  });
  refresh();
  return { ok: true, message: login ? `Canal da Twitch salvo: ${login}.` : "Canal da Twitch removido.", login };
}

export type YoutubeResult =
  | { ok: true; message: string; channel: { channelId: string; handle: string | null } | null }
  | { ok: false; message: string };

/**
 * Canal do YouTube (@nome, link do canal ou de um vídeo dele). Vazio remove.
 * Confere no YouTube se o canal existe e guarda o ID (UC…) e o @nome.
 */
export async function setYoutubeChannel(input: string, targetUserId?: string): Promise<YoutubeResult> {
  const auth = await authorize(targetUserId);
  if ("error" in auth) return { ok: false, message: auth.error! };
  const limited = await checkRateLimit("profile_link", auth.session.id);
  if (limited) return { ok: false, message: limited };
  const result = await resolveYoutubeChannel(input);
  if (!result.ok) return result;
  const { channel } = result;

  const { error } = await auth.admin
    .from("profiles")
    .update({ youtube_channel_id: channel?.channelId ?? null, youtube_handle: channel?.handle ?? null })
    .eq("id", auth.userId);
  if (error) {
    return {
      ok: false,
      message:
        error.code === "23505"
          ? "Esse canal do YouTube já está cadastrado para outro jogador."
          : error.code === "42703" || error.code === "PGRST204"
            ? "Rode a migração 0067_youtube.sql no Supabase."
            : "Não foi possível salvar.",
    };
  }
  await audit({
    action: "profile.youtube_link",
    outcome: "success",
    actorId: auth.session.id,
    detail: { userId: auth.userId, youtube: channel?.channelId ?? null },
  });
  refresh();
  return {
    ok: true,
    message: channel
      ? `Canal do YouTube salvo${channel.handle ? `: @${channel.handle}` : ""}.`
      : "Canal do YouTube removido.",
    channel,
  };
}
