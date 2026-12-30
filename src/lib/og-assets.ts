import { readFile } from "node:fs/promises";
import path from "node:path";

const TYPES: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml",
};

/**
 * Imagem de public/ (ex.: "/brand/logo.png") lida direto do disco, como data URI, para as
 * imagens geradas no servidor (compartilhar). Buscar pelo endereço do site passa pelo
 * Cloudflare e pelo proxy e pode voltar uma página em vez da imagem; do disco, não.
 * null se o arquivo não existir, for grande demais ou de um tipo que a imagem não aceita.
 */
export async function publicAsset(file: string): Promise<string | null> {
  const type = TYPES[path.extname(file).toLowerCase()];
  if (!type) return null;
  const rel = path.normalize(file).replace(/^[/\\]+/, "");
  if (rel.startsWith("..") || path.isAbsolute(rel)) return null;
  try {
    const buf = await readFile(path.join(process.cwd(), "public", rel));
    if (buf.length > 600_000) return null;
    return `data:${type};base64,${buf.toString("base64")}`;
  } catch {
    return null;
  }
}
