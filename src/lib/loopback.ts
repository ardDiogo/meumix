/**
 * A requisição veio da própria máquina, direto (sem passar pelo Caddy)? O Next preenche o
 * X-Forwarded-For com o endereço da conexão quando ele não vem; o Caddy sempre coloca o
 * IP de quem acessou (e descarta o que o cliente mandar). Então "só loopback" = local.
 */
export function isLoopbackForwardedFor(header: string | null): boolean {
  if (!header) return false;
  const parts = header.split(",").map((p) => p.trim());
  return parts.length === 1 && ["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(parts[0]!);
}
