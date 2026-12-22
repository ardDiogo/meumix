// Teste de carga simples (sem dependências): node carga.mjs URL_BASE USUARIOS [COOKIE_ARQUIVO]
// Cada "usuário" abre 3 páginas, todos ao mesmo tempo. Mostra mediana, p95, pior e erros.
import fs from "node:fs";

const [base, n = "10", cookieFile] = process.argv.slice(2);
const cookie = cookieFile && fs.existsSync(cookieFile) ? fs.readFileSync(cookieFile, "utf8").trim() : "";
const pages = (process.env.PAGINAS ?? (cookie ? "/dashboard,/rankings,/mixes" : "/,/entrar,/termos")).split(",");
const times = [];
let errors = 0;
const codes = {};
const t0 = Date.now();
await Promise.all(
  Array.from({ length: Number(n) }, async (_, i) => {
    for (let k = 0; k < 3; k++) {
      const s = Date.now();
      try {
        const r = await fetch(base + pages[(i + k) % pages.length], {
          headers: cookie ? { cookie } : {},
          redirect: "manual",
          signal: AbortSignal.timeout(30_000),
        });
        await r.arrayBuffer();
        codes[r.status] = (codes[r.status] ?? 0) + 1;
        if (r.status >= 500) errors++;
      } catch {
        errors++;
      }
      times.push(Date.now() - s);
    }
  }),
);
times.sort((a, b) => a - b);
const q = (p) => times[Math.min(times.length - 1, Math.floor(p * times.length))];
console.log(
  `${String(n).padStart(3)} simultâneos: ${times.length} páginas · erros ${errors} · mediana ${q(0.5)} ms · ` +
    `p95 ${q(0.95)} ms · pior ${times.at(-1)} ms · total ${Date.now() - t0} ms · status ${JSON.stringify(codes)}`,
);
