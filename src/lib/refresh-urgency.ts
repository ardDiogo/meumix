/**
 * Janela da abertura das inscrições (o botão de inscrição avisa): nela, voltar para a
 * aba atualiza a página mais cedo (as 10 vagas acabam em segundos). Fora dela, a
 * página só é refeita depois de mais tempo fora, para gastar menos servidor.
 */
let urgentUntil = 0;

export function markRefreshUrgent(untilMs: number) {
  urgentUntil = Math.max(urgentUntil, untilMs);
}

export function clearRefreshUrgent() {
  urgentUntil = 0;
}

export function isRefreshUrgent(now = Date.now()) {
  return now < urgentUntil;
}
