import type { Metadata } from "next";
import { ArrowDown, CalendarDays, Clock, Flame, Star, Swords, Trophy, Users, type LucideIcon } from "lucide-react";
import { Logo } from "@/components/brand/logo";

/**
 * Explicação pública da Copa Lanterna (proposta para janeiro): 6 times, todos contra
 * todos e mata-mata. Página estática, só texto: não cria nem altera nada no banco.
 */
export const metadata: Metadata = {
  title: "Copa Lanterna: como funciona",
  description:
    "6 times, todo mundo joga toda semana, sem inscrição: vale a honra, a glória e a zoeira. Tudo em MD3 na GC.",
  openGraph: {
    title: "Copa Lanterna: como funciona",
    description:
      "6 times, todo mundo joga toda semana, sem inscrição: vale a honra, a glória e a zoeira. Tudo em MD3 na GC.",
  },
};

const TEAMS: Record<string, string> = {
  A: "#5da3e8",
  B: "#e3bd5a",
  C: "#22c55e",
  D: "#f05252",
  E: "#a78bfa",
  F: "#2dd4bf",
};

/** Todos contra todos (método do círculo): cada time enfrenta os outros 5, um jogo por rodada. */
const ROUNDS: [string, string][][] = [
  [
    ["A", "F"],
    ["B", "E"],
    ["C", "D"],
  ],
  [
    ["A", "E"],
    ["F", "D"],
    ["B", "C"],
  ],
  [
    ["A", "D"],
    ["E", "C"],
    ["F", "B"],
  ],
  [
    ["A", "C"],
    ["D", "B"],
    ["E", "F"],
  ],
  [
    ["A", "B"],
    ["C", "F"],
    ["D", "E"],
  ],
];

const card = "rounded-2xl border border-border bg-surface";

function Team({ id }: { id: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-bold text-fg">
      <span className="size-2.5 rounded-[3px]" style={{ background: TEAMS[id] }} aria-hidden />
      Time {id}
    </span>
  );
}

function Match({ a, b }: { a: string; b: string }) {
  return (
    <div className="flex items-center justify-between gap-1.5 rounded-lg border border-border bg-surface-2 px-2.5 py-2">
      <Team id={a} />
      <span className="text-[10px] font-extrabold text-muted">VS</span>
      <Team id={b} />
    </div>
  );
}

function Dots({ on, color }: { on: number; color: string }) {
  return (
    <div className="grid max-w-[300px] grid-cols-10 gap-1.5" aria-hidden>
      {Array.from({ length: 30 }, (_, i) => (
        <span key={i} className="aspect-square rounded-full" style={{ background: i < on ? color : "#26282e" }} />
      ))}
    </div>
  );
}

const STEPS: [LucideIcon, string, string][] = [
  [
    Users,
    "1. Montagem dos times",
    "6 capitães escolhem os jogadores no PICK, como já fazemos no mix. O ELO ajuda a deixar os times equilibrados.",
  ],
  [
    CalendarDays,
    "2. Fase de pontos",
    "Todos contra todos na GC: cada time enfrenta os outros 5, uma partida MD3 (melhor de 3 mapas) por semana, durante 5 semanas.",
  ],
  [
    Swords,
    "3. Mata-mata",
    "Os 4 melhores da tabela vão para a semifinal: 1º contra 4º e 2º contra 3º. Depois, final e disputa de 3º lugar. Tudo em MD3.",
  ],
  [
    Trophy,
    "4. Troféus",
    "Os campeões, os vices e o 3º lugar recebem troféus virtuais que ficam para sempre no perfil.",
  ],
];

const GAINS: [LucideIcon, string, string][] = [
  [Users, "Todo mundo joga", "De 10 para 30 jogando toda semana. Ninguém fica de fora por ter chegado tarde."],
  [Clock, "Fim da corrida", "Não precisa ficar de olho na abertura da inscrição: o seu jogo já está marcado."],
  [Flame, "Jogo que vale algo", "Cada partida mexe na tabela. Perder na semana 2 pode custar a semifinal."],
  [Star, "Time e rivalidade", "5 semanas com o mesmo time criam entrosamento, piadas internas e revanches."],
  [Swords, "Mais competitivo", "Capitães montam estratégia no PICK, e os times treinam juntos para a próxima rodada."],
  [Trophy, "Algo para lembrar", "Troféus no perfil e uma história de campeonato que fica no MeuMix."],
];

const RULES: [string, string][] = [
  [
    "Formato MD3",
    "Melhor de 3 mapas, como os 3 mapas do mix. Quem vence 2 mapas leva a série: num 2 a 0, o 3º mapa não conta. A tabela dá pontos pela série vencida.",
  ],
  [
    "Faltas",
    "Se alguém do time não puder, quem cobre? Sugestão: uma lista de substitutos (quem entrou depois dos 30) e W.O. se o time não fechar 5.",
  ],
  [
    "Prazo e horário",
    "Cada time tem uma semana para jogar a partida da rodada. Prioridade: segunda e terça, no horário dos nossos mixes. Se não der, os capitães podem marcar outro dia, desde que os dois aceitem.",
  ],
  [
    "Jogos na GC",
    "Cada partida é uma sala na GC. Os jogos da mesma noite podem rolar ao mesmo tempo, em salas separadas, e o placar entra no MeuMix pela importação da GC, como hoje.",
  ],
  ["ELO", "O ELO continua valendo normalmente: cada jogo da Copa conta no ELO da liga, como um mix."],
  [
    "Desempate",
    "Os critérios da tabela que já existe no MeuMix: pontos, confronto direto, saldo de rounds e rounds vencidos.",
  ],
  ["Quem chega depois", "O 31º jogador em diante entra como substituto e ajuda a cobrir faltas."],
  ["Inscrição", "Gratuita. Não tem taxa nem prêmio em dinheiro: vale a honra, a glória e a zoeira."],
];

export default function CopaLanternaPage() {
  return (
    <main className="min-h-dvh bg-bg px-4 pt-6 pb-16 text-fg sm:px-6">
      <div className="mx-auto flex max-w-6xl flex-col gap-7">
        <Logo href="/" height={28} className="self-start" />

        <header className="flex flex-col gap-3">
          <span className="text-[11px] font-bold tracking-[0.1em] text-brand">MIX DA LANTERNA · JANEIRO</span>
          <h1 className="max-w-3xl font-display text-3xl leading-tight font-bold sm:text-5xl">
            Copa Lanterna: 6 times, todo mundo joga toda semana
          </h1>
          <p className="max-w-3xl text-base leading-relaxed text-muted">
            O mix cresceu: são 30 pessoas querendo jogar e só 10 vagas por noite. Em janeiro, em vez de sortear quem
            entra, montamos 6 times fixos de 5 e fazemos um campeonato nas segundas e terças, como já jogamos hoje.
          </p>
          <div className="mt-1 flex flex-wrap gap-2.5">
            {[
              ["30", "jogadores"],
              ["6", "times de 5"],
              ["15", "jogos na fase de pontos"],
              ["4", "jogos no mata-mata"],
              ["6", "semanas"],
            ].map(([v, l]) => (
              <div key={l} className={`${card} min-w-28 px-4 py-3`}>
                <div className="text-2xl font-extrabold">{v}</div>
                <div className="text-xs text-muted">{l}</div>
              </div>
            ))}
            <div className="min-w-28 rounded-2xl border border-brand/55 bg-surface px-4 py-3">
              <div className="text-2xl font-extrabold text-brand">MD3</div>
              <div className="text-xs text-muted">todas as partidas</div>
            </div>
          </div>
        </header>

        <section className="flex flex-col gap-1.5 rounded-2xl border border-brand/55 bg-brand/10 px-5 py-4 sm:flex-row sm:items-center sm:gap-4">
          <Trophy className="size-8 shrink-0 text-brand" aria-hidden />
          <div>
            <div className="font-display text-lg font-bold sm:text-xl">
              Sem inscrição, sem dinheiro: vale a honra, a glória e a zoeira
            </div>
            <p className="text-sm leading-relaxed text-muted">
              Ninguém paga nada para jogar. O prêmio é o troféu no perfil, o direito de tirar onda o ano inteiro e a
              resenha no grupo.
            </p>
          </div>
        </section>

        <section className="grid gap-4 md:grid-cols-2">
          <div className={`${card} flex flex-col gap-3.5 p-5`}>
            <span className="text-xs font-bold tracking-[0.08em] text-muted">COMO É HOJE</span>
            <div className="text-2xl font-extrabold">10 de 30 jogam</div>
            <Dots on={10} color="#6b6e76" />
            <p className="text-sm leading-relaxed text-muted">
              Inscrição vira corrida: quem chega primeiro joga, o resto fica de fora a semana inteira. Cada mix começa
              do zero, sem história entre uma semana e outra.
            </p>
          </div>
          <div className="flex flex-col gap-3.5 rounded-2xl border border-brand/55 bg-surface p-5">
            <span className="text-xs font-bold tracking-[0.08em] text-brand">COM A COPA</span>
            <div className="text-2xl font-extrabold">30 de 30 jogam</div>
            <Dots on={30} color="#ff7a1a" />
            <p className="text-sm leading-relaxed text-muted">
              Cada time joga 1 vez por semana. Todo mundo tem jogo marcado, com dia e adversário, e cada vitória conta
              na tabela até a final.
            </p>
          </div>
        </section>

        <section className="flex flex-col gap-3.5">
          <h2 className="font-display text-xl font-bold">Como funciona, em 4 passos</h2>
          <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
            {STEPS.map(([Icon, t, d]) => (
              <div key={t} className={`${card} flex flex-col gap-2.5 p-4`}>
                <Icon className="size-5 text-brand" aria-hidden />
                <div className="font-bold">{t}</div>
                <p className="text-[13px] leading-relaxed text-muted">{d}</p>
              </div>
            ))}
          </div>
        </section>

        <section className={`${card} flex flex-col gap-4 p-5`}>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="font-display text-xl font-bold">Calendário das partidas</h2>
            <span className="text-[13px] text-muted">
              Todas em MD3 · cada semana = 1 rodada · todos na GC · prioridade na segunda e terça, ou outro dia
              combinado entre os capitães
            </span>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            {ROUNDS.map((r, i) => (
              <div key={i} className="flex flex-col gap-2 rounded-xl border border-border bg-bg p-3">
                <div className="flex items-baseline justify-between">
                  <span className="text-sm font-extrabold">Semana {i + 1}</span>
                  <span className="text-[11px] text-muted">Rodada {i + 1}</span>
                </div>
                <span className="text-[11px] font-bold text-muted">SEGUNDA</span>
                <Match a={r[0]![0]} b={r[0]![1]} />
                <Match a={r[1]![0]} b={r[1]![1]} />
                <span className="mt-0.5 text-[11px] font-bold text-muted">TERÇA</span>
                <Match a={r[2]![0]} b={r[2]![1]} />
              </div>
            ))}
          </div>
          <div className="flex items-center gap-2.5 text-[13px] text-muted">
            <span className="h-px flex-1 bg-border" />
            <span>Os 4 primeiros da tabela avançam</span>
            <ArrowDown className="size-4 text-brand" aria-hidden />
            <span className="h-px flex-1 bg-border" />
          </div>
          <div className="grid gap-3.5 md:grid-cols-2">
            <div className="flex flex-col gap-2.5 rounded-xl border border-border bg-bg p-3.5">
              <div className="flex items-baseline justify-between">
                <span className="text-sm font-extrabold">Semana 6 · Segunda</span>
                <span className="text-[11px] text-muted">Semifinais · MD3</span>
              </div>
              {[
                ["1º colocado", "4º colocado"],
                ["2º colocado", "3º colocado"],
              ].map(([a, b]) => (
                <div
                  key={a}
                  className="flex items-center justify-between rounded-lg border border-border bg-surface-2 px-3 py-2 text-[13px] font-bold"
                >
                  <span>{a}</span>
                  <span className="text-[10px] text-muted">VS</span>
                  <span>{b}</span>
                </div>
              ))}
            </div>
            <div className="flex flex-col gap-2.5 rounded-xl border border-brand/55 bg-bg p-3.5">
              <div className="flex items-baseline justify-between">
                <span className="text-sm font-extrabold">Semana 6 · Terça</span>
                <span className="text-[11px] text-brand">Decisão · MD3</span>
              </div>
              <div className="flex items-center justify-between rounded-lg border border-brand/45 bg-brand/10 px-3 py-2 text-[13px] font-extrabold text-brand">
                <span>Final</span>
                <span>vencedores das semis</span>
              </div>
              <div className="flex items-center justify-between rounded-lg border border-border bg-surface-2 px-3 py-2 text-[13px] font-bold">
                <span>Disputa de 3º</span>
                <span className="text-muted">perdedores das semis</span>
              </div>
            </div>
          </div>
        </section>

        <section className="grid gap-4 lg:grid-cols-2">
          <div className={`${card} flex flex-col gap-3.5 p-5`}>
            <h2 className="font-display text-xl font-bold">Pódio: só honra, nada de dinheiro</h2>
            {[
              ["#f5c84c", "1º lugar", "Troféu de campeão da Copa Lanterna e a glória eterna"],
              ["#c9ced6", "2º lugar", "Troféu de vice (e a zoeira de quem bateu na trave)"],
              ["#cd8b5a", "3º lugar", "Troféu de bronze"],
            ].map(([c, pos, txt]) => (
              <div
                key={pos}
                className="flex items-center gap-3 rounded-xl border border-border bg-surface-2 px-3.5 py-3"
              >
                <Trophy className="size-7" style={{ color: c }} aria-hidden />
                <div>
                  <div className="font-extrabold" style={{ color: c }}>
                    {pos}
                  </div>
                  <div className="text-[13px] text-muted">{txt}</div>
                </div>
              </div>
            ))}
            <p className="text-xs text-muted">
              Ideia extra para a resenha: um troféu “Lanterninha” para o 6º colocado.
            </p>
          </div>
          <div className={`${card} flex flex-col gap-3.5 p-5`}>
            <h2 className="font-display text-xl font-bold">O que a galera ganha</h2>
            <div className="grid gap-3 sm:grid-cols-2">
              {GAINS.map(([Icon, t, d]) => (
                <div key={t} className="flex items-start gap-2.5">
                  <Icon className="mt-0.5 size-5 shrink-0 text-brand" aria-hidden />
                  <div>
                    <div className="text-sm font-extrabold">{t}</div>
                    <div className="text-[13px] leading-relaxed text-muted">{d}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className={`${card} flex flex-col gap-3.5 p-5`}>
          <h2 className="font-display text-xl font-bold">Regras e combinados</h2>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {RULES.map(([t, d]) => (
              <div
                key={t}
                className={`rounded-xl border bg-surface-2 p-3.5 ${t === "Formato MD3" ? "border-brand/45" : "border-border"}`}
              >
                <div className="mb-1 text-sm font-extrabold">{t}</div>
                <div className="text-[13px] leading-relaxed text-muted">{d}</div>
              </div>
            ))}
          </div>
        </section>
      </div>
    </main>
  );
}
