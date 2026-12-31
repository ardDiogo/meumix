import "server-only";
import { existsSync } from "node:fs";
import path from "node:path";
import type { TrophyModels } from "@/lib/trophies";

/**
 * Modelos 3D do troféu e da medalha. Para usar um modelo próprio, coloque o arquivo .glb em
 * public/trofeus/ com estes nomes: as partes de metal (metalness ≥ 0,5 ou nome com
 * "metal", "gold", "cup", "medal"...) recebem ouro, prata, bronze ou o dourado do MVP, e o
 * tamanho é ajustado sozinho. Sem o arquivo, o site usa o modelo gerado em trophy-scene.ts.
 *
 * A medalha de MVP e os troféus de ouro, prata e bronze também podem vir de uma arte 2D com fundo transparente
 * (medalha-mvp.webp, trofeu-ouro.webp, trofeu-prata.webp, trofeu-bronze.webp), acompanhada de -normal.webp (relevo) e -orm.png
 * (rugosidade/metal).
 */
const FILES = {
  trophy: "trofeus/trofeu.glb",
  medal: "trofeus/medalha.glb",
  medalImage: "trofeus/medalha-mvp.webp",
  goldImage: "trofeus/trofeu-ouro.webp",
  silverImage: "trofeus/trofeu-prata.webp",
  bronzeImage: "trofeus/trofeu-bronze.webp",
} as const;

export function trophyModels(): TrophyModels {
  const out: TrophyModels = {};
  for (const [k, f] of Object.entries(FILES) as [keyof TrophyModels, string][])
    if (existsSync(path.join(process.cwd(), "public", f))) out[k] = `/${f}`;
  return out;
}
