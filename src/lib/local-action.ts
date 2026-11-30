/**
 * Ação feita nesta aba (ex.: um pick). Enquanto ela está em andamento, o aviso do
 * tempo real da própria escrita não recarrega a página: a resposta da ação já traz
 * a página nova, montada depois da escrita. Depois que ela termina, todo aviso volta
 * a recarregar normalmente (nada é descartado: o pick do outro capitão logo em
 * seguida aparece na hora).
 */
let inFlight = 0;

export function localActionStart() {
  inFlight++;
}

export function localActionEnd() {
  inFlight = Math.max(0, inFlight - 1);
}

/** Há uma ação desta aba em andamento. */
export function isLocalActionEcho() {
  return inFlight > 0;
}
