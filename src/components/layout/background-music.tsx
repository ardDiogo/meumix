"use client";

import { Volume2, VolumeX } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { subscribeLive } from "@/lib/live-channel";

const MUTE_KEY = "mm-music-muted";

function readMuted() {
  try {
    return localStorage.getItem(MUTE_KEY) === "1";
  } catch {
    return false;
  }
}

/**
 * Música de fundo ligada no admin (seção 10). Toca em loop; se o navegador
 * bloquear o autoplay, começa no primeiro clique/toque. Silenciar fica salvo
 * neste navegador.
 */
export function BackgroundMusic({ url }: { url: string }) {
  const audio = useRef<HTMLAudioElement | null>(null);
  const [muted, setMuted] = useState(true);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const a = new Audio(url);
    a.loop = true;
    a.volume = 0.25;
    audio.current = a;
    const startMuted = readMuted();
    const timer = setTimeout(() => {
      setMuted(startMuted);
      setReady(true);
    });

    const unlock = () => {
      if (!readMuted()) void a.play().catch(() => {});
      cleanup();
    };
    const cleanup = () => {
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
    };
    if (!startMuted) {
      a.play().catch(() => {
        window.addEventListener("pointerdown", unlock, { once: true });
        window.addEventListener("keydown", unlock, { once: true });
      });
    }
    return () => {
      clearTimeout(timer);
      cleanup();
      a.pause();
      a.src = "";
    };
  }, [url]);

  const toggle = () => {
    const a = audio.current;
    const next = !muted;
    setMuted(next);
    try {
      localStorage.setItem(MUTE_KEY, next ? "1" : "0");
    } catch {}
    if (!a) return;
    if (next) a.pause();
    else void a.play().catch(() => {});
  };

  if (!ready) return null;
  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={muted ? "Ligar música de fundo" : "Silenciar música de fundo"}
      title={muted ? "Ligar música" : "Silenciar música"}
      className="fixed right-4 bottom-4 z-40 flex size-11 items-center justify-center rounded-full border border-border bg-surface/90 text-muted shadow-lg shadow-black/40 backdrop-blur transition-colors hover:text-brand"
    >
      {muted ? <VolumeX className="size-5" /> : <Volume2 className="size-5 text-brand" />}
    </button>
  );
}

/**
 * Atualiza a página quando o admin muda as chaves de funcionalidade ou a música
 * (até em abas já abertas): tempo real + consulta de segurança a cada 10 s.
 */
export function MusicSettingsWatcher({ snapshot }: { snapshot: string }) {
  const router = useRouter();
  const current = useRef(snapshot);
  useEffect(() => {
    current.current = snapshot;
  }, [snapshot]);

  useEffect(() => {
    // A cada 5 min e ao voltar para a aba (a cada 10s gastava CPU do servidor à toa).
    const check = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const res = await fetch("/api/flags", { cache: "no-store" });
        if (!res.ok) return;
        const next = JSON.stringify(await res.json());
        if (next !== current.current) {
          current.current = next;
          router.refresh();
        }
      } catch {
        // Sem rede: tenta na próxima.
      }
    };
    const id = setInterval(check, 5 * 60_000);
    document.addEventListener("visibilitychange", check);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", check);
    };
  }, [router]);

  useEffect(() => {
    // Avisos do banco (0071) quando liga/desliga ou configurações mudam. Sem fallback extra:
    // a checagem de /api/flags acima já cobre a falha do tempo real.
    return subscribeLive(["config"], () => router.refresh(), 0);
  }, [router]);
  return null;
}
