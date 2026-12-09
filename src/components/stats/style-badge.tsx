import { Bomb, Crosshair, Crown, Footprints, Repeat2, Scale, Skull, Zap, type LucideIcon } from "lucide-react";
import { AXIS_LABEL, profileLean, profileStyle, STYLE_LABEL, type GcProfile, type ProfileAxis } from "@/lib/gc-profile";
import { formatDecimal } from "@/lib/format";
import { cn } from "@/lib/utils";

/** Ícone de cada estilo (eixo que se destaca no radar da GC). */
export const STYLE_ICON: Record<ProfileAxis, LucideIcon> = {
  opening: Zap,
  trading: Repeat2,
  closing: Crown,
  sniping: Crosshair,
  utility: Bomb,
  fragging: Skull,
  lurking: Footprints,
};
/** Cor de cada estilo: fora do azul e do amarelo dos times A e B. */
export const STYLE_COLOR: Record<ProfileAxis, string> = {
  opening: "#fb7185",
  trading: "#38bdf8",
  closing: "#facc15",
  sniping: "#a78bfa",
  utility: "#34d399",
  fragging: "#f472b6",
  lurking: "#2dd4bf",
};
const BALANCED = "#a1a1aa";
const mix = (c: string, pct: number) => `color-mix(in srgb, ${c} ${pct}%, transparent)`;

/** Estilo pronto para mostrar: o eixo do estilo (ou null, Equilibrado) e para onde puxa. */
export function styleInfo(p: GcProfile) {
  const style = profileStyle(p);
  const lean = profileLean(p);
  const text = style.axis
    ? `${style.label} (${AXIS_LABEL[style.axis]} ${formatDecimal(p[style.axis], 2)})`
    : `Equilibrado · puxa para ${STYLE_LABEL[lean]} (${AXIS_LABEL[lean]} ${formatDecimal(p[lean], 2)})`;
  return { axis: style.axis, label: style.label, lean, text };
}

/**
 * Estilo do jogador pelo radar da GC, com ícone e cor.
 * - chip: ícone e nome (o Equilibrado mostra para onde puxa);
 * - icon: só o ícone (listas apertadas, como o PICK); o nome fica no título;
 * - tile: ícone grande (destaque da seção Perfil de jogo).
 * No Equilibrado, o ícone pequeno/grande é o da tendência, apagado.
 */
export function StyleBadge({
  profile,
  variant = "chip",
  lean: showLean = true,
  className,
  title,
}: {
  profile: GcProfile;
  variant?: "chip" | "icon" | "tile";
  /** Chip do Equilibrado com "puxa p/ ...". */
  lean?: boolean;
  className?: string;
  title?: string;
}) {
  const s = styleInfo(profile);
  const tip = title ? `${s.text}. ${title}` : s.text;
  if (variant === "chip") {
    const c = s.axis ? STYLE_COLOR[s.axis] : BALANCED;
    const Icon = s.axis ? STYLE_ICON[s.axis] : Scale;
    const Lean = STYLE_ICON[s.lean];
    return (
      <span
        title={tip}
        className={cn(
          "inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-px text-xs font-semibold whitespace-nowrap",
          className,
        )}
        style={{ color: c, borderColor: mix(c, 35), background: mix(c, 8) }}
      >
        <Icon className="size-3 shrink-0" aria-hidden />
        {s.label}
        {!s.axis && showLean && (
          <span
            className="inline-flex items-center gap-0.5 font-medium opacity-85"
            style={{ color: STYLE_COLOR[s.lean] }}
          >
            · puxa p/ <Lean className="size-2.5 shrink-0" aria-hidden /> {STYLE_LABEL[s.lean]}
          </span>
        )}
      </span>
    );
  }
  const ax = s.axis ?? s.lean;
  const c = STYLE_COLOR[ax];
  const Icon = STYLE_ICON[ax];
  const tile = variant === "tile";
  return (
    <span
      role="img"
      aria-label={s.text}
      title={tip}
      className={cn(
        "grid shrink-0 place-items-center border",
        tile ? "size-14 rounded-xl" : "size-5 rounded-md",
        !s.axis && "opacity-60",
        className,
      )}
      style={{ color: c, borderColor: mix(c, s.axis ? 40 : 25), background: mix(c, s.axis ? 10 : 5) }}
    >
      <Icon className={tile ? "size-8" : "size-3"} aria-hidden />
    </span>
  );
}
