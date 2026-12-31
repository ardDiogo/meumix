"use server";

import { canManageLeagueOf } from "@/services/league";
import { allPages, inChunks } from "@/services/db-batch";
import { gcExtrasLookup } from "@/lib/gc-analysis";
import type { GcMapStored } from "@/lib/gc-api";
import { recomputeBadgesSafely } from "@/services/badge-sync";
import { revalidatePath } from "@/lib/shared-cache";
import {
  canManageAdmins,
  canManageMixes,
  isSuperAdminEmail,
  type PlatformRole,
  isPlatformAdmin,
} from "@/lib/auth/permissions";
import { communityToday, describeRecurrence, parseSchedule, type ScheduleErrors } from "@/lib/mix-schedule";
import { DEFAULT_MAP_COUNT, MAP_COUNT_MAX, MAP_COUNT_MIN, mapCountOf } from "@/lib/mix-rules";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { validatePassword } from "@/lib/auth/validation";
import { parseBulkUsers } from "@/lib/bulk-users";
import { initialEloFromGc, levelForElo } from "@/lib/levels";
import { getLevels } from "@/services/levels";
import { audit } from "@/services/audit";
import { STRIKES_TO_SUSPEND } from "@/lib/strikes";
import { activeSuspensions, isManualSuspension } from "@/services/strikes";
import { sendPush } from "@/services/push";
import { getSession } from "@/services/auth";
import { DEFAULT_COMMUNITY_SLUG } from "@/services/mix-events";
import { getCurrentLeague, listLeagues, manageableLeagues } from "@/services/league";

export type CreateMixState =
  | { status: "idle" }
  | { status: "invalid"; errors: ScheduleErrors }
  | { status: "error"; message: string }
  | { status: "saved"; message: string };

/**
 * Cria um evento de mix. A permissão é SEMPRE verificada aqui no servidor —
 * esconder o botão na interface não é suficiente.
 */
export async function createMixSchedule(_prev: CreateMixState, formData: FormData): Promise<CreateMixState> {
  const session = await getSession();
  if (!canManageMixes(session)) {
    return { status: "error", message: "Apenas administradores podem criar mixes." };
  }

  const input = {
    recurrence: String(formData.get("recurrence") ?? ""),
    date: String(formData.get("date") ?? ""),
    eventTime: String(formData.get("eventTime") ?? ""),
    registrationOpensAt: String(formData.get("registrationOpensAt") ?? ""),
  };
  const { recurrence, errors } = parseSchedule(input, communityToday(new Date()));
  if (Object.keys(errors).length) return { status: "invalid", errors };
  const mapCount = Number(formData.get("mapCount") ?? DEFAULT_MAP_COUNT);
  if (!Number.isInteger(mapCount) || mapCount < MAP_COUNT_MIN || mapCount > MAP_COUNT_MAX)
    return { status: "error", message: `Escolha de ${MAP_COUNT_MIN} a ${MAP_COUNT_MAX} mapas.` };

  const admin = createSupabaseAdminClient();
  if (!admin) return { status: "error", message: "O banco de dados não está configurado no servidor." };

  // De qual mix é este jogo (pergunta do formulário); sem ligas: a comunidade padrão.
  const allowed = await manageableLeagues();
  const chosenId = String(formData.get("leagueId") ?? "");
  const league = allowed.length
    ? (allowed.find((l) => l.id === chosenId) ?? (allowed.length === 1 ? allowed[0]! : null))
    : await getCurrentLeague();
  if (allowed.length > 1 && !league) return { status: "error", message: "Escolha de qual mix é este jogo." };
  const { data: community } = league
    ? { data: { id: league.id } }
    : await admin.from("communities").select("id").eq("slug", DEFAULT_COMMUNITY_SLUG).maybeSingle();
  if (!community) return { status: "error", message: "Comunidade padrão não encontrada. Rode a migração 0003." };

  // Cada jogador vota nessa quantidade: precisa haver mapas ativos suficientes.
  const { count: activeMaps } = await admin
    .from("maps")
    .select("id", { count: "exact", head: true })
    .eq("active", true);
  if (activeMaps != null && activeMaps < mapCount)
    return {
      status: "error",
      message: `Há só ${activeMaps} mapas ativos. Ative mais mapas ou escolha até ${activeMaps}.`,
    };

  const row = {
    community_id: community.id,
    recurrence_kind: recurrence.kind,
    weekday: recurrence.kind === "weekly" ? recurrence.weekday : null,
    event_date: recurrence.kind === "once" ? recurrence.date : null,
    event_time: input.eventTime,
    registration_opens_at: input.registrationOpensAt,
    created_by: session!.id,
  };
  let { error } = await admin.from("mix_schedules").insert({ ...row, map_count: mapCount });
  // Sem a migração 0076 (coluna map_count): com 4 mapas salva como antes; com outro número, avisa.
  if (error && (error.code === "42703" || error.code === "PGRST204")) {
    if (mapCount !== DEFAULT_MAP_COUNT)
      return {
        status: "error",
        message: "Para escolher a quantidade de mapas, rode a migração 0076_mix_map_count.sql no Supabase.",
      };
    ({ error } = await admin.from("mix_schedules").insert(row));
  }
  if (error) return { status: "error", message: "Não foi possível salvar o mix. Tente novamente." };
  await audit({
    action: "admin.schedule_create",
    outcome: "success",
    actorId: session!.id,
    detail: {
      recorrencia: describeRecurrence(recurrence),
      horario: input.eventTime,
      mapas: mapCount,
      liga: league?.slug ?? null,
    },
  });

  revalidatePath("/admin");
  revalidatePath("/dashboard");
  return {
    status: "saved",
    message: `Mix criado${league ? ` no ${league.name}` : ""}: ${describeRecurrence(recurrence)} às ${input.eventTime}, com ${mapCount} mapas.`,
  };
}

/** Desativa uma agenda de mix (deixa de aparecer para inscrições). */
export async function deactivateSchedule(scheduleId: string): Promise<RoleChangeResult> {
  if (!canManageMixes(await getSession()) || !(await canManageLeagueOf({ scheduleId })))
    return { ok: false, message: "Apenas administradores podem encerrar mixes." };
  const admin = createSupabaseAdminClient();
  if (!admin) return { ok: false, message: "O banco de dados não está configurado no servidor." };
  const { error } = await admin.from("mix_schedules").update({ active: false }).eq("id", scheduleId);
  if (error) return { ok: false, message: "Não foi possível encerrar o mix." };
  await audit({ action: "admin.schedule_end", outcome: "success", actorId: (await getSession())?.id, scheduleId });
  revalidatePath("/admin");
  revalidatePath("/dashboard");
  return { ok: true, message: "Mix encerrado." };
}

/**
 * Ajusta o horário do mix e o da abertura das inscrições na agenda (vale para esta e as
 * próximas ocorrências). Admin da liga do mix ou super admin.
 */
export async function updateScheduleTimes(
  scheduleId: string,
  eventTime: string,
  registrationOpensAt: string,
): Promise<RoleChangeResult> {
  const session = await getSession();
  if (!canManageMixes(session) || !(await canManageLeagueOf({ scheduleId })))
    return { ok: false, message: "Apenas administradores podem ajustar o horário." };
  // Mesma validação do formulário de novo mix (formato e abertura antes do mix).
  const { errors } = parseSchedule(
    { recurrence: "weekly:0", date: "", eventTime, registrationOpensAt },
    communityToday(new Date()),
  );
  const invalid = errors.eventTime ?? errors.registrationOpensAt;
  if (invalid) return { ok: false, message: invalid };

  const admin = createSupabaseAdminClient();
  if (!admin) return { ok: false, message: "O banco de dados não está configurado no servidor." };
  const { data: before } = await admin
    .from("mix_schedules")
    .select("event_time, registration_opens_at")
    .eq("id", scheduleId)
    .maybeSingle();
  if (!before) return { ok: false, message: "Mix não encontrado." };
  const { error } = await admin
    .from("mix_schedules")
    .update({ event_time: eventTime, registration_opens_at: registrationOpensAt })
    .eq("id", scheduleId);
  if (error) return { ok: false, message: "Não foi possível salvar o horário." };
  await audit({
    action: "admin.schedule_time",
    outcome: "success",
    actorId: session!.id,
    scheduleId,
    detail: {
      antes: {
        mix: String(before.event_time).slice(0, 5),
        inscricoes: String(before.registration_opens_at).slice(0, 5),
      },
      depois: { mix: eventTime, inscricoes: registrationOpensAt },
    },
  });
  revalidatePath("/admin");
  revalidatePath("/dashboard");
  return { ok: true, message: `Horário ajustado: inscrições às ${registrationOpensAt}, mix às ${eventTime}.` };
}

/**
 * Muda a quantidade de mapas de uma agenda (vale para esta e as próximas ocorrências).
 * Admin da liga do mix ou super admin.
 */
export async function updateScheduleMapCount(scheduleId: string, mapCount: number): Promise<RoleChangeResult> {
  const session = await getSession();
  if (!canManageMixes(session) || !(await canManageLeagueOf({ scheduleId })))
    return { ok: false, message: "Apenas administradores podem mudar a quantidade de mapas." };
  if (!Number.isInteger(mapCount) || mapCount < MAP_COUNT_MIN || mapCount > MAP_COUNT_MAX)
    return { ok: false, message: `Escolha de ${MAP_COUNT_MIN} a ${MAP_COUNT_MAX} mapas.` };
  const admin = createSupabaseAdminClient();
  if (!admin) return { ok: false, message: "O banco de dados não está configurado no servidor." };
  const [{ data: before }, { count: activeMaps }] = await Promise.all([
    admin.from("mix_schedules").select("*").eq("id", scheduleId).maybeSingle(),
    admin.from("maps").select("id", { count: "exact", head: true }).eq("active", true),
  ]);
  if (!before) return { ok: false, message: "Mix não encontrado." };
  if (activeMaps != null && activeMaps < mapCount)
    return { ok: false, message: `Há só ${activeMaps} mapas ativos. Ative mais mapas ou escolha até ${activeMaps}.` };
  const { error } = await admin.from("mix_schedules").update({ map_count: mapCount }).eq("id", scheduleId);
  if (error)
    return {
      ok: false,
      message:
        error.code === "42703" || error.code === "PGRST204"
          ? "Rode a migração 0076_mix_map_count.sql no Supabase."
          : "Não foi possível salvar.",
    };
  await audit({
    action: "admin.schedule_maps",
    outcome: "success",
    actorId: session!.id,
    scheduleId,
    detail: { antes: mapCountOf(before as { map_count?: number | null }), depois: mapCount },
  });
  revalidatePath("/admin");
  revalidatePath("/dashboard");
  return { ok: true, message: `Quantidade de mapas: ${mapCount}.` };
}

export type RoleChangeResult = { ok: true; message: string } | { ok: false; message: string };

/** Concede ou remove o papel de administrador. Somente super admins. */
export async function setUserRole(userId: string, role: PlatformRole): Promise<RoleChangeResult> {
  const session = await getSession();
  if (!canManageAdmins(session)) return { ok: false, message: "Apenas o super administrador pode alterar papéis." };
  if (role !== "admin" && role !== "user") return { ok: false, message: "Papel inválido." };

  const admin = createSupabaseAdminClient();
  if (!admin) return { ok: false, message: "Gestão de usuários não configurada no servidor." };

  const { data: target, error: findError } = await admin.auth.admin.getUserById(userId);
  if (findError || !target.user) return { ok: false, message: "Usuário não encontrado." };
  if (isSuperAdminEmail(target.user.email, !!target.user.email_confirmed_at)) {
    return { ok: false, message: "O papel do super administrador não pode ser alterado aqui." };
  }

  if (role === "admin" && !target.user.email_confirmed_at) {
    return { ok: false, message: "O usuário precisa confirmar o e-mail antes de virar administrador." };
  }

  const { error } = await admin.from("profiles").update({ role }).eq("id", userId);
  if (error) return { ok: false, message: "Não foi possível salvar a alteração." };
  await audit({ action: "admin.set_role", outcome: "success", actorId: session!.id, detail: { userId, role } });

  revalidatePath("/admin");
  const name = target.user.email ?? "usuário";
  return {
    ok: true,
    message: role === "admin" ? `${name} agora é administrador.` : `${name} não é mais administrador.`,
  };
}

/* ------------------------------- Punições -------------------------------- */

export type PenaltyState =
  { status: "idle" } | { status: "error"; message: string } | { status: "saved"; message: string };

/** Cria uma punição (só master / super admin). */
export async function createPenalty(_prev: PenaltyState, fd: FormData): Promise<PenaltyState> {
  const session = await getSession();
  if (!canManageAdmins(session)) return { status: "error", message: "Apenas o master pode aplicar punições." };
  const userId = String(fd.get("userId") ?? "");
  const delay = Number(fd.get("delaySeconds"));
  const reason = String(fd.get("reason") ?? "").trim();
  const expires = String(fd.get("expiresAt") ?? "");
  const silent = fd.get("silent") === "on";
  if (!userId) return { status: "error", message: "Selecione o jogador." };
  if (
    silent
      ? !Number.isInteger(delay) || delay < 1 || delay > 10
      : !Number.isInteger(delay) || delay < 30 || delay > 3600
  ) {
    return {
      status: "error",
      message: silent
        ? "O atraso silencioso vai de 1 a 10 segundos."
        : "O atraso deve ficar entre 30 segundos e 1 hora.",
    };
  }
  if (reason.length < 3) return { status: "error", message: "Informe o motivo da punição." };
  const expiresAt = expires ? new Date(`${expires}T23:59:59-03:00`) : null;
  if (expiresAt && expiresAt.getTime() < Date.now())
    return { status: "error", message: "A data de expiração já passou." };

  const admin = createSupabaseAdminClient();
  if (!admin) return { status: "error", message: "O banco de dados não está configurado no servidor." };
  const { error } = await admin.from("user_penalties").insert({
    user_id: userId,
    delay_seconds: delay,
    reason,
    expires_at: expiresAt?.toISOString() ?? null,
    applied_by: session!.id,
    // Só manda a coluna quando precisa: sem a migração 0074 o atraso comum continua funcionando.
    ...(silent ? { silent: true } : {}),
  });
  if (error)
    return {
      status: "error",
      message:
        silent && (error.code === "PGRST204" || error.code === "42703" || error.code === "23514")
          ? "Rode a migração 0074_silent_penalty.sql no banco para usar o atraso silencioso."
          : "Não foi possível aplicar a punição.",
    };
  await audit({
    action: "admin.penalty_create",
    outcome: "success",
    actorId: session!.id,
    detail: { user_id: userId, delay, reason, expires, silent },
  });
  revalidatePath("/admin");
  revalidatePath("/dashboard");
  return { status: "saved", message: "Punição aplicada." };
}

/** Desativa uma punição (só master). */
export async function deactivatePenalty(penaltyId: string): Promise<RoleChangeResult> {
  const session = await getSession();
  if (!canManageAdmins(session)) return { ok: false, message: "Apenas o master pode remover punições." };
  const admin = createSupabaseAdminClient();
  if (!admin) return { ok: false, message: "O banco de dados não está configurado no servidor." };
  const { error } = await admin.from("user_penalties").update({ is_active: false }).eq("id", penaltyId);
  if (error) return { ok: false, message: "Não foi possível remover a punição." };
  await audit({
    action: "admin.penalty_deactivate",
    outcome: "success",
    actorId: session!.id,
    detail: { penalty_id: penaltyId },
  });
  revalidatePath("/admin");
  revalidatePath("/dashboard");
  return { ok: true, message: "Punição removida." };
}

/* ------------------------ Chaves de funcionalidades ----------------------- */

/** Liga/desliga uma funcionalidade (admin). */
export async function setFeature(
  key: "map_tiebreaker" | "captain_proposal" | "strike_late_leave" | "strike_no_show" | "recap",
  enabled: boolean,
): Promise<RoleChangeResult> {
  const session = await getSession();
  if (!isPlatformAdmin(session)) return { ok: false, message: "Apenas administradores podem alterar funcionalidades." };
  if (!["map_tiebreaker", "captain_proposal", "strike_late_leave", "strike_no_show", "recap"].includes(key)) {
    return { ok: false, message: "Funcionalidade ainda não disponível." };
  }
  const admin = createSupabaseAdminClient();
  if (!admin) return { ok: false, message: "O banco de dados não está configurado no servidor." };
  const { error } = await admin
    .from("feature_settings")
    .upsert({ feature_key: key, enabled, updated_by: session!.id, updated_at: new Date().toISOString() });
  if (error) return { ok: false, message: "Não foi possível salvar." };
  await audit({ action: "admin.feature_toggle", outcome: "success", actorId: session!.id, detail: { key, enabled } });
  revalidatePath("/admin");
  revalidatePath("/dashboard");
  return { ok: true, message: enabled ? "Funcionalidade ligada." : "Funcionalidade desligada." };
}

/* --------------------------- Cadastro em lote ---------------------------- */

export interface BulkCreateResult {
  ok: boolean;
  message: string;
  rows: { email: string; nick: string; status: "created" | "exists" | "error"; detail?: string }[];
}

/**
 * Master cadastra jogadores em lote com uma senha inicial. As contas já
 * nascem confirmadas; cada jogador troca a senha em "Alterar senha".
 */
export async function bulkCreateUsers(text: string, password: string): Promise<BulkCreateResult> {
  const session = await getSession();
  if (!canManageAdmins(session)) return { ok: false, message: "Apenas o master pode cadastrar jogadores.", rows: [] };
  const passwordError = validatePassword(password);
  if (passwordError) return { ok: false, message: passwordError, rows: [] };
  const admin = createSupabaseAdminClient();
  if (!admin) return { ok: false, message: "O banco de dados não está configurado no servidor.", rows: [] };

  const parsed = parseBulkUsers(text);
  if (!parsed.length) return { ok: false, message: "Cole ao menos uma linha.", rows: [] };
  const invalid = parsed.filter((r) => r.error);
  if (invalid.length) {
    return {
      ok: false,
      message: `Corrija a lista: ${invalid.map((r) => `linha ${r.line} (${r.error})`).join("; ")}.`,
      rows: [],
    };
  }

  const rows: BulkCreateResult["rows"] = [];
  for (const r of parsed) {
    const { error } = await admin.auth.admin.createUser({
      email: r.email,
      password,
      email_confirm: true,
      user_metadata: { display_name: r.nick, full_name: r.fullName || null, gc_level: r.gcLevel },
    });
    if (!error) rows.push({ email: r.email, nick: r.nick, status: "created" });
    else if (error.code === "email_exists" || /already|registered|exists/i.test(error.message)) {
      rows.push({ email: r.email, nick: r.nick, status: "exists" });
    } else rows.push({ email: r.email, nick: r.nick, status: "error", detail: error.message });
  }

  const created = rows.filter((r) => r.status === "created").length;
  await audit({
    action: "admin.bulk_create_users",
    outcome: "success",
    actorId: session!.id,
    detail: { created, total: rows.length },
  });
  revalidatePath("/admin");
  revalidatePath("/jogadores");
  return { ok: true, message: `${created} de ${rows.length} jogadores cadastrados.`, rows };
}

/** Define o nível GC (e o ELO inicial) de um jogador que ainda não tem partidas. */
export async function setGcLevel(userId: string, gcLevel: number): Promise<RoleChangeResult> {
  const session = await getSession();
  if (!canManageAdmins(session)) return { ok: false, message: "Apenas o master pode alterar o nível GC." };
  if (!Number.isInteger(gcLevel) || gcLevel < 0 || gcLevel > 20) return { ok: false, message: "Nível GC inválido." };
  const admin = createSupabaseAdminClient();
  if (!admin) return { ok: false, message: "O banco de dados não está configurado no servidor." };

  const { data: profile } = await admin
    .from("profiles")
    .select("elo, level, mixes_played")
    .eq("id", userId)
    .maybeSingle();
  if (!profile) return { ok: false, message: "Jogador não encontrado." };
  if ((profile.mixes_played as number) > 0) {
    return { ok: false, message: "O jogador já tem partidas: o ELO agora é definido pelos mixes." };
  }
  const elo = initialEloFromGc(gcLevel);
  const level = levelForElo(elo, await getLevels()).level;
  const { error } = await admin.from("profiles").update({ gc_level: gcLevel, elo, level }).eq("id", userId);
  if (error) return { ok: false, message: "Não foi possível salvar." };
  // O nível GC define o ELO inicial em cada liga.
  for (const l of (await listLeagues()) ?? []) await admin.rpc("recompute_league_elo", { p_league: l.id });
  await admin.from("elo_change_logs").insert({
    user_id: userId,
    old_elo: profile.elo,
    new_elo: elo,
    old_level: profile.level,
    new_level: level,
    reason: `nível GC ${gcLevel}`,
    changed_by: session!.id,
  });
  await audit({
    action: "admin.set_gc_level",
    outcome: "success",
    actorId: session!.id,
    detail: { user_id: userId, gcLevel, elo },
  });
  revalidatePath("/admin");
  revalidatePath("/rankings");
  return { ok: true, message: `Nível GC ${gcLevel} → ELO inicial ${elo} (nível ${level}).` };
}

/* --------------------------- Faltas e suspensões -------------------------- */

/** A liga é uma das que a pessoa logada administra. */
async function managesLeague(leagueId: string) {
  const session = await getSession();
  if (!session) return null;
  const leagues = await manageableLeagues();
  return leagues.some((l) => l.id === leagueId) ? session : null;
}

/** Inscrições abertas do jogador na liga voltam à ordem normal de chegada (fim da suspensão). */
async function clearReserveOnly(
  admin: NonNullable<ReturnType<typeof createSupabaseAdminClient>>,
  userId: string,
  leagueId: string,
) {
  const { data: regs } = await admin
    .from("mix_registrations")
    .select("id, schedule_id")
    .eq("user_id", userId)
    .eq("reserve_only", true);
  for (const r of regs ?? []) {
    const { data: league } = await admin.rpc("league_of_schedule", { p_schedule: r.schedule_id as string });
    if (league === leagueId) await admin.from("mix_registrations").update({ reserve_only: false }).eq("id", r.id);
  }
}

/** Admin da liga: perdoa uma falta (imprevisto justificado). */
export async function pardonStrike(strikeId: number): Promise<RoleChangeResult> {
  const admin = createSupabaseAdminClient();
  if (!admin) return { ok: false, message: "O banco de dados não está configurado no servidor." };
  const { data: strike } = await admin.from("mix_strikes").select("*").eq("id", strikeId).maybeSingle();
  if (!strike) return { ok: false, message: "Falta não encontrada." };
  const session = await managesLeague(strike.league_id as string);
  if (!session) return { ok: false, message: "Apenas administradores da liga podem perdoar faltas." };
  if (strike.suspension_id !== null)
    return { ok: false, message: "Esta falta já gerou uma suspensão: encerre a suspensão." };
  const { error } = await admin
    .from("mix_strikes")
    .update({ pardoned_at: new Date().toISOString(), pardoned_by: session.id })
    .eq("id", strikeId);
  if (error) return { ok: false, message: "Não foi possível perdoar a falta." };
  await audit({
    action: "admin.strike_pardon",
    outcome: "success",
    actorId: session.id,
    detail: { strike_id: strikeId, user_id: strike.user_id },
  });
  revalidatePath("/admin");
  return { ok: true, message: "Falta perdoada." };
}

/** Admin da liga: encerra uma suspensão antes do fim (volta a entrar normalmente). */
export async function endSuspension(suspensionId: number): Promise<RoleChangeResult> {
  const admin = createSupabaseAdminClient();
  if (!admin) return { ok: false, message: "O banco de dados não está configurado no servidor." };
  const { data: susp } = await admin.from("mix_suspensions").select("*").eq("id", suspensionId).maybeSingle();
  if (!susp) return { ok: false, message: "Suspensão não encontrada." };
  const session = await managesLeague(susp.league_id as string);
  if (!session) return { ok: false, message: "Apenas administradores da liga podem encerrar suspensões." };
  // Suspensão aplicada à mão (sem faltas por trás): só o super admin tira.
  if (!session.isSuperAdmin && (await isManualSuspension(admin, suspensionId)))
    return { ok: false, message: "Punição manual: só o super admin pode remover." };
  const { error } = await admin
    .from("mix_suspensions")
    .update({ ended_at: new Date().toISOString(), ended_by: session.id })
    .eq("id", suspensionId);
  if (error) return { ok: false, message: "Não foi possível encerrar a suspensão." };
  await clearReserveOnly(admin, susp.user_id as string, susp.league_id as string);
  await audit({
    action: "admin.suspension_end",
    outcome: "success",
    actorId: session.id,
    detail: { suspension_id: suspensionId, user_id: susp.user_id },
  });
  revalidatePath("/admin");
  revalidatePath("/dashboard");
  return { ok: true, message: "Suspensão encerrada." };
}

export type ManualSuspensionState = PenaltyState;

/**
 * Super admin: suspende o jogador à mão nos próximos 1 ou 2 mixes da liga (a mesma suspensão
 * das faltas: pode se inscrever, mas só como reserva). Sem faltas ligadas a ela, só o super
 * admin consegue encerrar.
 */
export async function createManualSuspension(
  _prev: ManualSuspensionState,
  formData: FormData,
): Promise<ManualSuspensionState> {
  const session = await getSession();
  if (!session?.isSuperAdmin) return { status: "error", message: "Apenas o super admin pode suspender." };
  const admin = createSupabaseAdminClient();
  if (!admin) return { status: "error", message: "O banco de dados não está configurado no servidor." };

  const userId = String(formData.get("user_id") ?? "");
  const leagueId = String(formData.get("league_id") ?? "");
  const mixes = Number(formData.get("mixes"));
  const reason = String(formData.get("reason") ?? "")
    .trim()
    .slice(0, 300);
  if (!leagueId) return { status: "error", message: "Escolha a liga." };
  if (!userId) return { status: "error", message: "Escolha o jogador." };
  if (mixes !== 1 && mixes !== 2) return { status: "error", message: "Escolha 1 ou 2 mixes." };
  if (reason.length < 3) return { status: "error", message: "Informe o motivo." };

  const { data: member } = await admin
    .from("league_members")
    .select("active")
    .eq("league_id", leagueId)
    .eq("user_id", userId)
    .maybeSingle();
  if (!member || member.active === false) return { status: "error", message: "O jogador não é membro desta liga." };
  if ((await activeSuspensions([userId])).some((x) => x.leagueId === leagueId))
    return { status: "error", message: "O jogador já está suspenso nesta liga." };

  // Contam os mixes da liga depois de from_date: o de hoje ainda conta se não foi jogado.
  const today = communityToday(new Date());
  const y = new Date(`${today}T00:00:00Z`);
  y.setUTCDate(y.getUTCDate() - 1);
  let fromDate = y.toISOString().slice(0, 10);
  const { data: last } = await admin
    .from("mix_matches")
    .select("event_date")
    .eq("league_id", leagueId)
    .order("event_date", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (last?.event_date && (last.event_date as string) > fromDate) fromDate = last.event_date as string;

  const { data: created, error } = await admin
    .from("mix_suspensions")
    .insert({ user_id: userId, league_id: leagueId, from_date: fromDate, mixes })
    .select("id")
    .single();
  if (error || !created) return { status: "error", message: "Não foi possível aplicar a suspensão." };

  // Já inscrito num mix da liga que ainda não começou: passa para reserva.
  const { data: regs } = await admin
    .from("mix_registrations")
    .select("id, schedule_id, event_date")
    .eq("user_id", userId)
    .gt("event_date", fromDate);
  for (const r of regs ?? []) {
    const { data: league } = await admin.rpc("league_of_schedule", { p_schedule: r.schedule_id as string });
    if (league !== leagueId) continue;
    const { count } = await admin
      .from("mix_matches")
      .select("id", { count: "exact", head: true })
      .eq("schedule_id", r.schedule_id as string)
      .eq("event_date", r.event_date as string);
    if (!count) await admin.from("mix_registrations").update({ reserve_only: true }).eq("id", r.id);
  }

  await audit({
    action: "admin.suspension_manual",
    outcome: "success",
    actorId: session.id,
    detail: { suspension_id: created.id, user_id: userId, league_id: leagueId, mixes, reason },
  });
  const label = mixes === 1 ? "no próximo mix" : "nos próximos 2 mixes";
  await sendPush(
    { userIds: [userId], once: `suspensao-manual:${created.id}` },
    {
      title: `Suspenso ${label}`,
      body: `${reason}. Você pode se inscrever, mas só entra como reserva ${label} da liga.`,
      url: "/dashboard",
      tag: "falta",
    },
  ).catch(() => 0);
  revalidatePath("/admin");
  revalidatePath("/dashboard");
  return { status: "saved", message: `Suspensão aplicada (${mixes} ${mixes === 1 ? "mix" : "mixes"}).` };
}

/**
 * Super admin: exclui uma falta, como se ela nunca tivesse existido (falta lançada por
 * engano). Se ela fazia parte de uma suspensão e, sem ela, as outras faltas dessa
 * suspensão somam menos de 2, a suspensão é encerrada e essas faltas voltam a contar
 * normalmente (como antes de suspender).
 */
export async function deleteStrike(strikeId: number): Promise<RoleChangeResult> {
  const session = await getSession();
  if (!session?.isSuperAdmin) return { ok: false, message: "Apenas o super admin pode excluir faltas." };
  const admin = createSupabaseAdminClient();
  if (!admin) return { ok: false, message: "O banco de dados não está configurado no servidor." };
  const { data: strike } = await admin.from("mix_strikes").select("*").eq("id", strikeId).maybeSingle();
  if (!strike) return { ok: false, message: "Falta não encontrada." };

  let endedSuspension = false;
  const suspensionId = strike.suspension_id as number | null;
  if (suspensionId !== null) {
    const { data: others, error: othersError } = await admin
      .from("mix_strikes")
      .select("id, points")
      .eq("suspension_id", suspensionId)
      .neq("id", strikeId)
      .is("pardoned_at", null);
    if (othersError) return { ok: false, message: "Não foi possível excluir a falta." };
    const remaining = (others ?? []).reduce((sum, r) => sum + (r.points as number), 0);
    if (remaining < STRIKES_TO_SUSPEND) {
      const { data: susp } = await admin
        .from("mix_suspensions")
        .select("id, ended_at")
        .eq("id", suspensionId)
        .maybeSingle();
      if (susp && !susp.ended_at) {
        const { error } = await admin
          .from("mix_suspensions")
          .update({ ended_at: new Date().toISOString(), ended_by: session.id })
          .eq("id", suspensionId);
        if (error) return { ok: false, message: "Não foi possível encerrar a suspensão desta falta." };
        await clearReserveOnly(admin, strike.user_id as string, strike.league_id as string);
        endedSuspension = true;
      }
      if (others?.length) {
        await admin
          .from("mix_strikes")
          .update({ suspension_id: null })
          .in(
            "id",
            others.map((r) => r.id as number),
          );
      }
    }
  }

  const { error } = await admin.from("mix_strikes").delete().eq("id", strikeId);
  if (error) return { ok: false, message: "Não foi possível excluir a falta." };
  await audit({
    action: "admin.strike_delete",
    outcome: "success",
    actorId: session.id,
    detail: {
      strike_id: strikeId,
      user_id: strike.user_id,
      league_id: strike.league_id,
      event_date: strike.event_date,
      kind: strike.kind,
      points: strike.points,
      suspension_id: suspensionId,
      ended_suspension: endedSuspension,
    },
  });
  revalidatePath("/admin");
  revalidatePath("/dashboard");
  return { ok: true, message: endedSuspension ? "Falta excluída e suspensão encerrada." : "Falta excluída." };
}

/* --------------------------- PTS com os trades da GC -------------------------- */

/**
 * Super admin: preenche os dados da GC que entram na PTS (mortes trocadas, Swing e clutches)
 * dos mixes já importados e refaz o MVP e o ELO das ligas (migração 0063).
 */
export async function recalcPtsFromGc(): Promise<RoleChangeResult> {
  const session = await getSession();
  if (!session?.isSuperAdmin) return { ok: false, message: "Apenas o super admin pode recalcular." };
  const admin = createSupabaseAdminClient();
  if (!admin) return { ok: false, message: "O banco de dados não está configurado no servidor." };
  // Em páginas: o `.limit(5000)` de antes era cortado em 1000 linhas pelo Supabase.
  const gc = await allPages<{ match_id: string; map_order: number; map_id: string; data: unknown }>((from, to) =>
    admin
      .from("match_gc_maps")
      .select("match_id, map_order, map_id, data")
      .order("match_id")
      .order("map_order")
      .range(from, to),
  ).catch(() => null);
  if (!gc) return { ok: false, message: "Não foi possível ler os dados da GC." };
  const byMatch = new Map<string, GcMapStored[]>();
  for (const r of gc ?? []) {
    const m = { ...(r.data as GcMapStored), mapId: r.map_id as string };
    if (!Array.isArray(m.players)) continue;
    byMatch.set(r.match_id as string, [...(byMatch.get(r.match_id as string) ?? []), m]);
  }
  if (!byMatch.size) return { ok: true, message: "Nenhum mix com dados da GC para recalcular." };
  const records = await inChunks<{ id: string; match_id: string; user_id: string | null; player_name: string }>(
    [...byMatch.keys()],
    50,
    (ids) => admin.from("player_match_records").select("id, match_id, user_id, player_name").in("match_id", ids),
  ).catch(() => []);
  const rows = records.flatMap((r) => {
    const e = gcExtrasLookup(byMatch.get(r.match_id as string) ?? [])(
      (r.user_id as string | null) ?? null,
      r.player_name as string,
    );
    return e
      ? [
          {
            record_id: r.id as string,
            traded: e.traded,
            swing_rounds: e.swingRounds,
            clutch_1v1: e.clutch1v1,
            clutch_nv: e.clutchNv,
          },
        ]
      : [];
  });
  const { data: changed, error: rpcError } = await admin.rpc("set_gc_extras", { p_rows: rows });
  if (rpcError)
    return {
      ok: false,
      message:
        rpcError.code === "PGRST202" || rpcError.code === "42883"
          ? "Rode a migração 0063_pts_clutch_swing.sql no Supabase."
          : "Não foi possível recalcular.",
    };
  await recomputeBadgesSafely();
  await audit({
    action: "admin.recalc_pts",
    outcome: "success",
    actorId: session.id,
    detail: { mixes: byMatch.size, records: rows.length },
  });
  for (const path of ["/dashboard", "/rankings", "/mixes", "/jogadores", "/estatisticas"])
    revalidatePath(path, "layout");
  return {
    ok: true,
    message: `PTS recalculada em ${byMatch.size} mixes da GC (${(changed as number) ?? rows.length} jogadores atualizados). MVP e ELO refeitos.`,
  };
}

/** Admin: manda um aviso de teste só para os aparelhos de quem pediu. */
export async function sendTestPush(): Promise<RoleChangeResult> {
  const session = await getSession();
  if (!canManageMixes(session)) return { ok: false, message: "Apenas administradores." };
  const { sendPush } = await import("@/services/push");
  const n = await sendPush(
    { userIds: [session!.id] },
    {
      title: "🔔 Aviso de teste do MeuMix",
      body: "Se chegou, os avisos estão funcionando.",
      url: "/dashboard",
      tag: "teste",
    },
  );
  return n > 0
    ? { ok: true, message: `Aviso enviado para ${n} aparelho${n === 1 ? "" : "s"} seu${n === 1 ? "" : "s"}.` }
    : {
        ok: false,
        message: "Nenhum aparelho seu recebeu: ative os avisos em Minha conta → Avisos (no celular) e tente de novo.",
      };
}
