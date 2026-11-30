"use client";

import { Bell, BellRing, MoreHorizontal } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { currentSubscription, pushSupport } from "@/lib/push-client";
import { Button } from "../ui/button";

/**
 * "Me avise quando abrir": leva para ligar os avisos no celular. Com o aviso já
 * ligado neste aparelho, mostra "Aviso ligado". Sem suporte a avisos, some.
 */
export function NotifyButton() {
  const [state, setState] = useState<"loading" | "off" | "on" | "none">("loading");
  useEffect(() => {
    let alive = true;
    (async () => {
      const support = pushSupport();
      if (support === "unsupported") return alive && setState("none");
      const sub = support === "supported" ? await currentSubscription().catch(() => null) : null;
      if (alive) setState(sub ? "on" : "off");
    })();
    return () => {
      alive = false;
    };
  }, []);
  if (state === "none" || state === "loading") return null;
  if (state === "on")
    return (
      <Button variant="outline" size="sm" asChild>
        <Link prefetch={false} href="/conta?aba=avisos" title="Você recebe o aviso quando a lista abrir">
          <BellRing className="text-win" /> Aviso ligado
        </Link>
      </Button>
    );
  return (
    <Button variant="primary" size="sm" asChild>
      <Link prefetch={false} href="/conta?aba=avisos">
        <Bell /> Me avise quando abrir
      </Link>
    </Button>
  );
}

/** Ações de admin do mix (incluir jogador, capitães, reiniciar, novo mix) atrás do ⋯. */
export function AdminActions({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        variant="outline"
        size="sm"
        aria-expanded={open}
        aria-label="Ações de admin do mix"
        title="Ações de admin"
        onClick={() => setOpen((o) => !o)}
      >
        <MoreHorizontal />
      </Button>
      {open && <div className="flex w-full flex-wrap items-center gap-1 sm:justify-end">{children}</div>}
    </>
  );
}
