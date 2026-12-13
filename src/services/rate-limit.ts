import "server-only";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { audit } from "./audit";

/**
 * Limite de requisições por usuário (docs/seguranca, P-03; migração 0064).
 * Só nas ações com custo (IA) ou que chamam serviços externos. Inscrição, PICK,
 * votos e bolão ficam de fora: já são limitados pelas próprias regras.
 *
 * Falha aberta: sem a migração ou com erro no banco, a ação segue normalmente.
 */
export const RATE_LIMITS = {
  /** Análise do print do CSRep pela IA (jogador, no próprio perfil). */
  csrep_ai: [
    { limit: 5, windowSeconds: 3600 },
    { limit: 20, windowSeconds: 86_400 },
  ],
  /** Leitura do print da GC pela IA ao finalizar (admin: limite generoso). */
  gc_ocr: [{ limit: 40, windowSeconds: 3600 }],
  /** Crônica e análise do mix pela IA (admin da liga). */
  mix_ai: [{ limit: 20, windowSeconds: 3600 }],
  /** Vincular Steam ou canal da Twitch/YouTube. */
  profile_link: [{ limit: 10, windowSeconds: 3600 }],
  /** Enviar um clipe. */
  clip_add: [{ limit: 20, windowSeconds: 3600 }],
  /** Importar ou completar clipes (admin). */
  clip_import: [{ limit: 20, windowSeconds: 3600 }],
} as const satisfies Record<string, readonly { limit: number; windowSeconds: number }[]>;

export type RateLimitAction = keyof typeof RATE_LIMITS;

/** Nome no log de auditoria. */
const ACTION_NAMES: Record<RateLimitAction, string> = {
  csrep_ai: "Análise do CSRep pela IA",
  gc_ocr: "Leitura do print da GC pela IA",
  mix_ai: "Crônica / análise do mix pela IA",
  profile_link: "Vincular Steam / Twitch / YouTube",
  clip_add: "Enviar clipe",
  clip_import: "Importar clipes",
};

/** Texto da espera ("1 hora", "20 minutos", "amanhã"). */
export function waitText(windowSeconds: number, now = new Date()) {
  if (windowSeconds >= 86_400) return "amanhã";
  const left = Math.ceil((windowSeconds - ((now.getTime() / 1000) % windowSeconds)) / 60);
  return left >= 60 ? "1 hora" : `${left} ${left === 1 ? "minuto" : "minutos"}`;
}

/**
 * Conta uma tentativa e diz se pode seguir. Chamar depois da checagem de
 * permissão e antes da chamada cara. Devolve a mensagem para o usuário quando
 * passou do limite (e registra no log de auditoria), ou null se pode seguir.
 */
export async function checkRateLimit(action: RateLimitAction, userId: string): Promise<string | null> {
  const admin = createSupabaseAdminClient();
  if (!admin) return null;
  for (const { limit, windowSeconds } of RATE_LIMITS[action]) {
    const { data, error } = await admin.rpc("rate_limit_hit", {
      p_key: `${action}:${windowSeconds}:${userId}`,
      p_limit: limit,
      p_window_seconds: windowSeconds,
    });
    // Sem a migração 0064 ou erro no banco: não limita.
    if (error || data !== false) continue;
    await audit({
      action: "security.rate_limited",
      outcome: "denied",
      actorId: userId,
      detail: { action: ACTION_NAMES[action], limit, window_seconds: windowSeconds },
    });
    return `Muitas tentativas. Tente de novo ${windowSeconds >= 86_400 ? "amanhã" : `em ${waitText(windowSeconds)}`}.`;
  }
  return null;
}
