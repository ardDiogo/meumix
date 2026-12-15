import { Crown } from "lucide-react";
import Image from "next/image";
import { Lantern } from "@/components/ui/lantern";
import { cn } from "@/lib/utils";

/** O que se palpita no bolão: cada um com o seu ícone (coroa e lanterna dos Destaques, chapéu do Coringa; bonecos para o resto). */
export type BetIconKind = "mvp" | "lanterna" | "coringa" | "draw" | "sweep" | "close";

const IMAGE: Partial<Record<BetIconKind, string>> = {
  coringa: "/brand/coringa-chapeu.png",
  draw: "/brand/empate.png",
  sweep: "/brand/vitoria-seca.png",
  close: "/brand/vitoria-deslize.png",
};

/** Ícone do palpite. O tamanho vem do className (ex.: "size-4"). */
export function BetIcon({ kind, className }: { kind: BetIconKind; className?: string }) {
  if (kind === "mvp")
    return (
      <Crown
        aria-hidden
        strokeWidth={1.75}
        className={cn("shrink-0 -rotate-12 fill-amber-400 text-amber-600", className)}
      />
    );
  if (kind === "lanterna") return <Lantern className={cn("shrink-0", className)} glow={false} />;
  return (
    <Image
      src={IMAGE[kind]!}
      alt=""
      aria-hidden
      width={64}
      height={64}
      unoptimized
      className={cn("inline-block shrink-0 object-contain", className)}
    />
  );
}

/** Caixinha colorida com o ícone (verde: vitória seca; amarelo: com deslize). */
export function BetIconBox({ kind, className }: { kind: "sweep" | "close"; className?: string }) {
  return (
    <span
      className={cn(
        "grid size-8 shrink-0 place-items-center rounded-lg border sm:size-10",
        kind === "sweep" ? "border-emerald-500/35 bg-emerald-500/12" : "border-yellow-500/35 bg-yellow-500/12",
        className,
      )}
    >
      <BetIcon kind={kind} className="size-6 sm:size-8" />
    </span>
  );
}
