"use client";

import { ExternalLink, Maximize2, RotateCcw, Trophy as TrophyIcon, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { PLACE_LABEL, TROPHY_METAL, type AwardKind, type TrophyModels } from "@/lib/trophies";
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
/** Fundo liso e neutro (estúdio): o dos cards e o do Inspecionar. */
const NEUTRAL = "#141518";
const STAGE = 0x0b0c0e;
/** Fundo do Inspecionar: print de um mapa, escurecido e desfocado. */
const BACKDROP = "/trofeus/fundo-inspecionar.webp";

/** "troféu de ouro", "medalha de MVP". */
const awardName = (k: AwardKind) => (k === "mvp" ? "Medalha de MVP" : `Troféu de ${TROPHY_METAL[k].label}`);

const reducedMotion = () =>
  typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Estante de troféus 3D: cada card gira o seu troféu; clicar abre o Inspecionar
 * (arrastar gira em qualquer direção, roda do mouse aproxima, duplo clique centraliza).
 * Com `season`, mostra os 12 meses do ano (vazio onde não há troféu).
 */
export function TrophyCase({
  items,
  season,
  models = {},
}: {
  items: CaseItem[];
  season?: { slots: (string | null)[] };
  /** Modelos .glb (public/trofeus), quando existem. */
  models?: TrophyModels;
}) {
  const [inspect, setInspect] = useState<CaseItem | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const thumbs = useRef(new Map<string, HTMLCanvasElement>());
  const paused = useRef(false);
  const uid = useId();
  useEffect(() => {
    paused.current = inspect != null;
  }, [inspect]);

  // Miniaturas: um renderizador fora da tela desenha cada troféu no seu card (com bloom).
  useEffect(() => {
    let stop = () => {};
    let cancelled = false;
    void import("three").then(async (THREE) => {
      if (cancelled) return;
      const { bloomComposer, newRenderer, trophyKit } = await import("./trophy-scene");
      const off = document.createElement("canvas");
      let renderer: import("three").WebGLRenderer;
      try {
        renderer = newRenderer(THREE, off);
      } catch {
        return;
      }
      renderer.setPixelRatio(1);
      renderer.setSize(440, 440, false);
      const kit = await trophyKit(THREE, renderer, models);
      if (cancelled) {
        kit.dispose();
        renderer.dispose();
        return;
      }
      const scene = new THREE.Scene();
      scene.background = new THREE.Color(NEUTRAL);
      // Mesmo fundo do Inspecionar, recortado no quadrado do card.
      const backdropTex = new THREE.CanvasTexture(document.createElement("canvas"));
      backdropTex.colorSpace = THREE.SRGBColorSpace;
      const img = new Image();
      img.onload = () => {
        if (cancelled) return;
        const c = backdropTex.image as HTMLCanvasElement;
        c.width = c.height = 440;
        const k = 440 / Math.min(img.width, img.height);
        c.getContext("2d")!.drawImage(
          img,
          (440 - img.width * k) / 2,
          (440 - img.height * k) / 2,
          img.width * k,
          img.height * k,
        );
        backdropTex.needsUpdate = true;
        scene.background = backdropTex;
        first = true;
      };
      const cam = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
      cam.position.set(0, 1.9, 9);
      cam.lookAt(0, 1.25, 0);
      kit.light(scene, cam);
      const composer = await bloomComposer(THREE, renderer, scene, cam, 0.16);
      const models3d = new Map(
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
      img.src = BACKDROP;
      const frame = (now: number) => {
        raf = requestAnimationFrame(frame);
        const dt = Math.min(0.05, (now - prev) / 1000);
        prev = now;
        const still = reducedMotion();
        if (!first && (!visible || paused.current || still)) return;
        first = false;
        time += dt;
        let i = 0;
        for (const [id, m] of models3d) {
          const c = thumbs.current.get(id);
          if (m.flat) m.spin.rotation.y = Math.sin(time * 0.7 + i) * 0.55;
          else m.spin.rotation.y += dt * 0.45;
          m.update(dt, time, still, i++);
          if (!c) continue;
          for (const other of models3d.values()) other.root.visible = other === m;
          if (composer) composer.render(dt);
          else renderer.render(scene, cam);
          const g = c.getContext("2d");
          if (!g) continue;
          g.drawImage(off, 0, 0, c.width, c.height);
        }
      };
      raf = requestAnimationFrame(frame);
      stop = () => {
        cancelAnimationFrame(raf);
        io.disconnect();
        backdropTex.dispose();
        composer?.dispose();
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
  }, [items.map((i) => `${i.id}:${i.place}`).join(","), models.trophy, models.medal]);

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
          style={{ background: NEUTRAL }}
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
      {inspect && <Inspect item={inspect} models={models} onClose={() => setInspect(null)} />}
    </div>
  );
}

function Inspect({ item, models, onClose }: { item: CaseItem; models: TrophyModels; onClose: () => void }) {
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
      const [{ bloomComposer, newRenderer, trophyKit }, { OrbitControls }] = await Promise.all([
        import("./trophy-scene"),
        import("three/addons/controls/OrbitControls.js"),
      ]);
      let renderer: import("three").WebGLRenderer;
      try {
        renderer = newRenderer(THREE, canvas);
      } catch {
        setFailed(true);
        return;
      }
      const kit = await trophyKit(THREE, renderer, models);
      if (cancelled) {
        kit.dispose();
        renderer.dispose();
        return;
      }
      const scene = new THREE.Scene();
      scene.background = new THREE.Color(STAGE);
      // Fundo do mapa (escurecido e desfocado), recortado para cobrir a tela a cada resize.
      const backdrop = document.createElement("canvas");
      const backdropTex = new THREE.CanvasTexture(backdrop);
      backdropTex.colorSpace = THREE.SRGBColorSpace;
      let backdropImg: HTMLImageElement | null = null;
      const drawBackdrop = () => {
        if (!backdropImg) return;
        const w = canvas.clientWidth || 800;
        const h = canvas.clientHeight || 600;
        backdrop.width = Math.min(w, 2048);
        backdrop.height = Math.round((backdrop.width * h) / w);
        const g = backdrop.getContext("2d")!;
        const k = Math.max(backdrop.width / backdropImg.width, backdrop.height / backdropImg.height);
        const iw = backdropImg.width * k;
        const ih = backdropImg.height * k;
        g.drawImage(backdropImg, (backdrop.width - iw) / 2, (backdrop.height - ih) / 2, iw, ih);
        backdropTex.dispose();
        backdropTex.needsUpdate = true;
        scene.background = backdropTex;
      };
      const img = new Image();
      img.onload = () => {
        if (cancelled) return;
        backdropImg = img;
        drawBackdrop();
      };
      img.src = BACKDROP;
      const cam = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
      const follow = kit.light(scene, cam);
      const model = kit.make(item.place);
      scene.add(model.root);
      const still = reducedMotion();
      // Câmera orbitando o troféu: arrastar gira, roda aproxima, com amortecimento.
      const controls = new OrbitControls(cam, canvas);
      controls.target.set(0, 1.3, 0);
      cam.position.set(Math.sin(-0.6) * 10, 1.75, Math.cos(-0.6) * 10);
      controls.enableDamping = true;
      controls.dampingFactor = 0.06;
      controls.enablePan = false;
      controls.rotateSpeed = 0.8;
      controls.zoomSpeed = 0.7;
      controls.minDistance = 5.5;
      controls.maxDistance = 14;
      controls.minPolarAngle = 0.45;
      controls.maxPolarAngle = 1.85;
      controls.autoRotate = !still;
      controls.autoRotateSpeed = 1.1;
      controls.update();
      controls.saveState();
      const composer = await bloomComposer(THREE, renderer, scene, cam);
      const fit = () => {
        const w = canvas.clientWidth || 800;
        const h = canvas.clientHeight || 600;
        renderer.setSize(w, h, false);
        composer?.setSize(w, h);
        cam.aspect = w / h;
        cam.updateProjectionMatrix();
        drawBackdrop();
      };
      const ro = new ResizeObserver(fit);
      ro.observe(canvas);
      fit();
      const reset = () => controls.reset();
      resetRef.current = reset;
      canvas.addEventListener("dblclick", reset);
      let raf = 0;
      let prev = performance.now();
      let time = 0;
      const frame = (now: number) => {
        const dt = Math.min(0.05, (now - prev) / 1000);
        prev = now;
        if (!still) time += dt;
        controls.update(dt);
        follow();
        model.update(still ? 0 : dt, time, still, 0);
        if (composer) composer.render(dt);
        else renderer.render(scene, cam);
        raf = requestAnimationFrame(frame);
      };
      raf = requestAnimationFrame(frame);
      stop = () => {
        cancelAnimationFrame(raf);
        ro.disconnect();
        canvas.removeEventListener("dblclick", reset);
        controls.dispose();
        backdropTex.dispose();
        composer?.dispose();
        kit.dispose();
        renderer.dispose();
      };
    });
    return () => {
      cancelled = true;
      stop();
    };
  }, [item.place, models]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Inspecionar ${item.title}`}
      className="fixed inset-0 z-50"
      style={{ background: "#0b0c0e" }}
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
