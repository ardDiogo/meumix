"use client";

import { useTransition } from "react";
import { toast } from "sonner";
import { setFeature } from "@/app/(app)/admin/actions";
import { Switch } from "../ui/switch";

const FEATURES = [
  {
    key: "map_tiebreaker" as const,
    name: "Desempate de mapas",
    description: "Abre rounds de votação quando o 4º mapa empata (com sorteio no fim).",
    available: true,
  },
  {
    key: "team_suggestion" as const,
    name: "Sugestão de times balanceados",
    description:
      "Quando ativada, sugere times automaticamente quando 10 jogadores são classificados e os 10 votam se concordam ou não com a divisão (aceita com 80%). Para a decisão ficar com os capitães, use a Proposta de times para os capitães abaixo (ligar uma desliga a outra).",
    available: true,
  },
  {
    key: "captain_proposal" as const,
    name: "Proposta de times para os capitães",
    description:
      "A decisão é dos capitães: depois da votação de capitães, propõe a divisão mais perto de 50% × 50% e só os 2 capitães respondem. Se os dois aceitarem, os times estão fechados; se um recusar, segue para o pedra, papel ou tesoura. Ligar esta desliga a sugestão de times balanceados (e vice-versa).",
    available: true,
  },
];

export function FeatureToggles({ values }: { values: Record<string, boolean> }) {
  const [pending, start] = useTransition();
  return (
    <ul className="divide-y divide-border">
      {FEATURES.map((f) => (
        <li key={f.key} className="flex items-center justify-between gap-4 px-4 py-3">
          <div className="min-w-0">
            <div className="font-medium">{f.name}</div>
            <div className="text-sm text-muted">{f.description}</div>
          </div>
          {f.available ? (
            <Switch
              label={f.name}
              checked={!!values[f.key]}
              pending={pending}
              onChange={(next) =>
                start(async () => {
                  const r = await setFeature(f.key, next);
                  if (r.ok) toast.success(r.message);
                  else toast.error(r.message);
                })
              }
            />
          ) : (
            <span className="shrink-0 text-xs text-subtle">Em breve</span>
          )}
        </li>
      ))}
    </ul>
  );
}
