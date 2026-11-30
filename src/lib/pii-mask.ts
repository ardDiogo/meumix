/**
 * Máscara de dados pessoais para os admins da plataforma (docs/seguranca, P-14).
 * Só o super admin recebe o e-mail e o nome completo; os outros admins recebem a
 * versão mascarada (feita no servidor) e podem revelar um por vez, com registro no log.
 */

export const MASK = "•••";

/** "diogo@gmail.com" → "di•••@gmail.com"; local curto: só a 1ª letra. */
export function maskEmail(email: string | null | undefined): string {
  const e = (email ?? "").trim();
  if (!e) return "";
  const at = e.lastIndexOf("@");
  if (at <= 0) return `${e.slice(0, 1)}${MASK}`;
  const local = e.slice(0, at);
  const keep = local.length > 3 ? 2 : 1;
  return `${local.slice(0, keep)}${MASK}${e.slice(at)}`;
}

/** "Diogo Araujo Silva" → "D••• A••• S•••". */
export function maskName(name: string | null | undefined): string | null {
  const n = (name ?? "").trim();
  if (!n) return null;
  return n
    .split(/\s+/)
    .map((w) => `${w.slice(0, 1)}${MASK}`)
    .join(" ");
}

/** O valor veio mascarado (não pode ser gravado). */
export const isMasked = (value: string) => value.includes(MASK) || value.includes("•");
