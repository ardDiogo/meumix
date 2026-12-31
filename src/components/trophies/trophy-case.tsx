"use client";

import { ExternalLink, Maximize2, RotateCcw, Trophy as TrophyIcon, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { PLACE_LABEL, TROPHY_METAL, type AwardKind } from "@/lib/trophies";
import { cn } from "@/lib/utils";

export interface CaseItem {
  id: string;
  place: AwardKind;
  /** "Copa Lanterna 2027" */
  title: string;
  /** "Time beli" */
  subtitle: string;
  /** Linha curta no card (ex.: os jogadores do time). */
  detail?: string;
  /** Texto do Inspecionar. */
  description: string;
  href?: string;
}

const MONTHS = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];
const HAZE: Record<AwardKind, string> = {
  1: "rgba(255,180,60,.16)",
  2: "rgba(150,190,255,.12)",
  3: "rgba(255,130,60,.12)",
  mvp: "rgba(255,122,26,.16)",
};

/** "troféu de ouro", "medalha de MVP". */
const awardName = (k: AwardKind) => (k === "mvp" ? "Medalha de MVP" : `Troféu de ${TROPHY_METAL[k].label}`);

const reducedMotion = () =>
  typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Estante de troféus 3D: cada card gira o seu troféu; clicar abre o Inspecionar
 * (arrastar gira em qualquer direção, roda do mouse aproxima, duplo clique centraliza).
 * Com `season`, mostra os 12 meses do ano (vazio onde não há troféu).
 */
export function TrophyCase({ items, season }: { items: CaseItem[]; season?: { slots: (string | null)[] } }) {
  const [inspect, setInspect] = useState<CaseItem | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const thumbs = useRef(new Map<string, HTMLCanvasElement>());
  const paused = useRef(false);
  const uid = useId();
  useEffect(() => {
    paused.current = inspect != null;
  }, [inspect]);

  // Miniaturas: um renderizador fora da tela desenha cada troféu no seu card.
  useEffect(() => {
    let stop = () => {};
    let cancelled = false;
    void import("three").then(async (THREE) => {
      if (cancelled) return;
      const { newRenderer, trophyKit } = await import("./trophy-scene");
      const off = document.createElement("canvas");
      let renderer: import("three").WebGLRenderer;
      try {
        renderer = newRenderer(THREE, off);
      } catch {
        return;
      }
      renderer.setPixelRatio(1);
      renderer.setSize(440, 440, false);
      const kit = trophyKit(THREE, renderer);
      const scene = new THREE.Scene();
      kit.light(scene);
      const cam = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
      cam.position.set(0, 1.9, 9);
      cam.lookAt(0, 1.2, 0);
      const models = new Map(
        items.map((it, i) => {
          const m = kit.make(it.place);
          m.spin.rotation.y = 0.5 * i;
          m.root.visible = false;
          scene.add(m.root);
          return [it.id, m] as const;
        }),
      );
      let visible = true;
      const io = new IntersectionObserver(([e]) => (visible = !!e?.isIntersecting));
      if (boxRef.current) io.observe(boxRef.current);
      let raf = 0;
      let prev = performance.now();
      let time = 0;
      let first = true;
      const frame = (now: number) => {
        raf = requestAnimationFrame(frame);
        const dt = Math.min(0.05, (now - prev) / 1000);
        prev = now;
        const still = reducedMotion();
        if (!first && (!visible || paused.current || still)) return;
        first = false;
        time += dt;
        let i = 0;
        for (const [id, m] of models) {
          const c = thumbs.current.get(id);
          m.spin.rotation.y += dt * 0.5;
          m.update(dt, time, still, i++);
          if (!c) continue;
          for (const other of models.values()) other.root.visible = other === m;
          renderer.render(scene, cam);
          const g = c.getContext("2d");
          if (!g) continue;
          g.clearRect(0, 0, c.width, c.height);
          g.drawImage(off, 0, 0, c.width, c.height);
        }
      };
      raf = requestAnimationFrame(frame);
      stop = () => {
        cancelAnimationFrame(raf);
        io.disconnect();
        kit.dispose();
        renderer.dispose();
      };
    });
    return () => {
      cancelled = true;
      stop();
    };
    // A lista vem do servidor; muda só quando a página recarrega.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items.map((i) => `${i.id}:${i.place}`).join(",")]);

  const byId = new Map(items.map((i) => [i.id, i]));
  const card = (it: CaseItem, compact: boolean, month?: string) => {
    const metal = TROPHY_METAL[it.place];
    return (
      <button
        key={it.id}
        type="button"
        onClick={() => setInspect(it)}
        aria-label={`Inspecionar ${awardName(it.place).toLowerCase()}: ${it.title}, ${it.subtitle}`}
        className="group relative flex flex-col overflow-hidden rounded-lg border border-border bg-gradient-to-b from-surface-2 to-surface text-left transition-[border-color,transform] hover:-translate-y-0.5 hover:border-brand/70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand motion-reduce:transition-none motion-reduce:hover:translate-y-0"
      >
        <canvas
          ref={(el) => {
            if (el) thumbs.current.set(it.id, el);
            else thumbs.current.delete(it.id);
          }}
          width={compact ? 260 : 440}
          height={compact ? 260 : 440}
          aria-hidden
          className="block aspect-square w-full"
          style={{ background: `radial-gradient(circle at 50% 45%, ${HAZE[it.place]}, transparent 65%)` }}
        />
        <span className="absolute top-2 right-2 rounded bg-brand px-2 py-0.5 text-[11px] font-bold text-black opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">
          Inspecionar
        </span>
        <span className="flex flex-col gap-0.5 border-t-2 px-3 py-2.5" style={{ borderTopColor: metal.color }}>
          <span className="font-display text-xs font-bold tracking-wide uppercase" style={{ color: metal.color }}>
            {month ? `${month} · ` : ""}
            {PLACE_LABEL[it.place]}
          </span>
          <span className="truncate text-sm font-semibold">{compact ? it.title : it.subtitle}</span>
          {!compact && it.detail && <span className="truncate text-xs text-muted">{it.detail}</span>}
        </span>
      </button>
    );
  };

  return (
    <div ref={boxRef} id={uid}>
      {season ? (
        <ul className="grid grid-cols-3 gap-2.5 sm:grid-cols-4 lg:grid-cols-6">
          {MONTHS.map((m, i) => {
            const it = season.slots[i] ? byId.get(season.slots[i]!) : null;
            return (
              <li key={m}>
                {it ? (
                  card(it, true, m)
                ) : (
                  <div className="flex aspect-[1/1.32] flex-col items-center justify-center gap-1.5 rounded-lg border border-dashed border-border text-subtle">
                    <TrophyIcon className="size-5 opacity-40" aria-hidden />
                    <span className="text-[11px] font-semibold tracking-wider uppercase">{m}</span>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <ul className={cn("grid grid-cols-2 gap-3", items.length > 3 ? "md:grid-cols-4" : "md:grid-cols-3")}>
          {items.map((it) => (
            <li key={it.id}>{card(it, false)}</li>
          ))}
        </ul>
      )}
      {inspect && <Inspect item={inspect} onClose={() => setInspect(null)} />}
    </div>
  );
}

function Inspect({ item, onClose }: { item: CaseItem; onClose: () => void }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const resetRef = useRef<() => void>(() => {});
  const [failed, setFailed] = useState(false);
  const metal = TROPHY_METAL[item.place];

  useEffect(() => {
    closeRef.current?.focus();
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", key);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", key);
      document.body.style.overflow = overflow;
    };
  }, [onClose]);

  useEffect(() => {
    let stop = () => {};
    let cancelled = false;
    void import("three").then(async (THREE) => {
      const canvas = canvasRef.current;
      if (cancelled || !canvas) return;
      const { newRenderer, trophyKit } = await import("./trophy-scene");
      let renderer: import("three").WebGLRenderer;
      try {
        renderer = newRenderer(THREE, canvas);
      } catch {
        setFailed(true);
        return;
      }
      const kit = trophyKit(THREE, renderer);
      const scene = new THREE.Scene();
      kit.light(scene);
      const cam = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
      const pivot = new THREE.Group();
      pivot.position.y = 1.15;
      scene.add(pivot);
      const model = kit.make(item.place);
      model.root.position.y = -1.15;
      pivot.add(model.root);
      const BASE = { dist: 10, yaw: -0.6, pitch: 0.05 };
      let dist = BASE.dist;
      let yaw = BASE.yaw;
      let pitch = BASE.pitch;
      let vy = 0;
      let vp = 0;
      let drag = false;
      let lx = 0;
      let ly = 0;
      let lt = 0;
      const clampPitch = (p: number) => Math.max(-1.1, Math.min(1.1, p));
      const fit = () => {
        const w = canvas.clientWidth || 800;
        const h = canvas.clientHeight || 600;
        renderer.setSize(w, h, false);
        cam.aspect = w / h;
        cam.updateProjectionMatrix();
      };
      const ro = new ResizeObserver(fit);
      ro.observe(canvas);
      fit();
      const down = (e: PointerEvent) => {
        drag = true;
        lx = e.clientX;
        ly = e.clientY;
        lt = performance.now();
        vy = vp = 0;
        canvas.setPointerCapture(e.pointerId);
      };
      const move = (e: PointerEvent) => {
        if (!drag) return;
        const now = performance.now();
        const dt = Math.max(1, now - lt) / 1000;
        const dx = (e.clientX - lx) * 0.01;
        const dy = (e.clientY - ly) * 0.01;
        yaw += dx;
        pitch = clampPitch(pitch + dy);
        vy = dx / dt;
        vp = dy / dt;
        lx = e.clientX;
        ly = e.clientY;
        lt = now;
      };
      const up = () => (drag = false);
      const wheel = (e: WheelEvent) => {
        e.preventDefault();
        dist = Math.max(5.5, Math.min(14, dist * (1 + Math.sign(e.deltaY) * 0.08)));
      };
      const reset = () => {
        ({ dist, yaw, pitch } = BASE);
        vy = vp = 0;
      };
      resetRef.current = reset;
      canvas.addEventListener("pointerdown", down);
      canvas.addEventListener("pointermove", move);
      canvas.addEventListener("pointerup", up);
      canvas.addEventListener("pointercancel", up);
      canvas.addEventListener("wheel", wheel, { passive: false });
      canvas.addEventListener("dblclick", reset);
      let raf = 0;
      let prev = performance.now();
      let time = 0;
      let d = dist;
      const frame = (now: number) => {
        const dt = Math.min(0.05, (now - prev) / 1000);
        prev = now;
        const still = reducedMotion();
        if (!still) time += dt;
        if (!drag) {
          vy += ((still ? 0 : 0.25) - vy) * Math.min(1, dt * 1.4);
          yaw += vy * dt;
          vp *= Math.pow(0.04, dt);
          pitch = clampPitch(pitch + vp * dt);
          pitch += (BASE.pitch - pitch) * Math.min(1, dt * 0.8);
        }
        pivot.rotation.set(pitch, yaw, 0, "YXZ");
        d += (dist - d) * Math.min(1, dt * 8);
        cam.position.set(0, 1.25, d);
        cam.lookAt(0, 1.15, 0);
        model.update(still ? 0 : dt, time, still, 0);
        renderer.render(scene, cam);
        raf = requestAnimationFrame(frame);
      };
      raf = requestAnimationFrame(frame);
      stop = () => {
        cancelAnimationFrame(raf);
        ro.disconnect();
        canvas.removeEventListener("pointerdown", down);
        canvas.removeEventListener("pointermove", move);
        canvas.removeEventListener("pointerup", up);
        canvas.removeEventListener("pointercancel", up);
        canvas.removeEventListener("wheel", wheel);
        canvas.removeEventListener("dblclick", reset);
        kit.dispose();
        renderer.dispose();
      };
    });
    return () => {
      cancelled = true;
      stop();
    };
  }, [item.place]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Inspecionar ${item.title}`}
      className="fixed inset-0 z-50"
      style={{
        background: `radial-gradient(ellipse 60% 60% at 50% 55%, ${HAZE[item.place]}, transparent 75%), #060709`,
      }}
    >
      <canvas
        ref={canvasRef}
        role="img"
        aria-label={`${awardName(item.place)} em 3D. Arraste para girar.`}
        className="absolute inset-0 block size-full cursor-grab touch-none active:cursor-grabbing"
      />
      {failed && (
        <div className="absolute inset-0 grid place-items-center text-sm text-muted">
          Seu navegador não abriu o 3D (WebGL).
        </div>
      )}
      <div className="pointer-events-none absolute inset-x-4 top-4 flex flex-col gap-1.5 sm:inset-x-6 sm:top-6">
        <div className="text-xs font-semibold tracking-[0.16em] text-brand uppercase">Inspecionar</div>
        <h2 className="max-w-3xl border-b-2 border-brand pb-2 font-display text-2xl leading-tight font-bold sm:text-3xl">
          {awardName(item.place)} · {item.title}
        </h2>
        <div className="text-sm font-semibold" style={{ color: metal.color }}>
          {PLACE_LABEL[item.place]} · {item.subtitle}
        </div>
      </div>
      <div className="absolute inset-x-4 bottom-4 flex flex-wrap items-end justify-between gap-4 sm:inset-x-6 sm:bottom-6">
        <p className="pointer-events-none max-w-xl text-sm leading-relaxed text-fg/80">{item.description}</p>
        <div className="flex flex-wrap gap-2">
          {item.href && (
            <Link
              href={item.href}
              className="inline-flex h-11 items-center gap-1.5 rounded-md border border-border bg-surface px-4 text-sm font-semibold hover:border-brand/60"
            >
              <ExternalLink className="size-4" /> Campeonato
            </Link>
          )}
          <button
            type="button"
            onClick={() => resetRef.current()}
            className="inline-flex h-11 items-center gap-1.5 rounded-md border border-border bg-surface px-4 text-sm font-semibold hover:border-brand/60"
          >
            <RotateCcw className="size-4" /> Centralizar
          </button>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            className="inline-flex h-11 items-center gap-1.5 rounded-md bg-brand px-5 text-sm font-bold text-black hover:brightness-110"
          >
            <X className="size-4" /> Fechar
          </button>
        </div>
      </div>
      <div className="pointer-events-none absolute top-[7.5rem] right-6 hidden items-center gap-1.5 text-xs whitespace-nowrap text-muted sm:flex">
        <Maximize2 className="size-3.5" aria-hidden /> Arraste para girar · role para aproximar · duplo clique
        centraliza
      </div>
    </div>
  );
}
