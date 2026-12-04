import { test } from "node:test";
import assert from "node:assert/strict";
import { captainTiebreakLog } from "./tiebreak-log";

const names: Record<string, string> = { anubis: "Anubis", nuke: "Nuke", vertigo: "Vertigo", ancient: "Ancient" };
const mapName = (id: string) => names[id] ?? id;
const A = { userId: "a", name: "belongeR" };
const B = { userId: "b", name: "TM" };

test("os dois escolhem o mesmo: entrou pelos dois", () => {
  assert.deepEqual(
    captainTiebreakLog({
      captains: [
        { ...A, choice: ["anubis", "nuke"] },
        { ...B, choice: ["nuke", "anubis"] },
      ],
      pptLoser: null,
      winning: ["anubis", "nuke"],
      random: [],
      mapName,
    }),
    [
      "belongeR escolheu Anubis e Nuke",
      "TM escolheu Nuke e Anubis",
      "Anubis: escolhido pelos dois",
      "Nuke: escolhido pelos dois",
    ],
  );
});

test("divergência: vale a escolha de quem perdeu o pedra-papel-tesoura", () => {
  assert.deepEqual(
    captainTiebreakLog({
      captains: [
        { ...A, choice: ["anubis", "nuke"] },
        { ...B, choice: ["anubis", "vertigo"] },
      ],
      pptLoser: "b",
      winning: ["anubis", "vertigo"],
      random: [],
      mapName,
    }),
    [
      "belongeR escolheu Anubis e Nuke",
      "TM escolheu Anubis e Vertigo",
      "Anubis: escolhido pelos dois",
      "Vertigo: capitães divergiram, vale a escolha de TM, que perdeu no pedra-papel-tesoura",
    ],
  );
});

test("admin fechou: um capitão só escolheu e o resto foi sorteado", () => {
  assert.deepEqual(
    captainTiebreakLog({
      captains: [
        { ...A, choice: ["nuke"] },
        { ...B, choice: null },
      ],
      pptLoser: null,
      winning: ["nuke"],
      random: ["ancient"],
      mapName,
    }),
    [
      "belongeR escolheu Nuke",
      "TM não escolheu",
      "Nuke: escolha de belongeR (o outro capitão não escolheu)",
      "Ancient: sorteado (fechado pelo admin)",
    ],
  );
});
