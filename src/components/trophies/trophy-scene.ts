/**
 * Troféu 3D (Three.js): taça girada no torno, alças, estrela, pedestal sextavado
 * com placa e os efeitos (brilho, anéis com cometa de luz, partículas e, no ouro,
 * raios). Só no navegador; o módulo three entra por import dinâmico.
 */
import type * as T from "three";
import type { AwardKind } from "@/lib/trophies";

type Three = typeof T;

export interface MetalLook {
  color: number;
  emblem: number;
  rough: number;
  spark: number;
  glow: string;
  plaque: string;
  rays: boolean;
}

export const LOOKS: Record<AwardKind, MetalLook> = {
  1: {
    color: 0xffc24a,
    emblem: 0xd99a1e,
    rough: 0.2,
    spark: 0xffd770,
    glow: "rgba(255,190,60,.45)",
    plaque: "1º · OURO",
    rays: true,
  },
  2: {
    color: 0xdfe5ee,
    emblem: 0xb8c2d0,
    rough: 0.16,
    spark: 0xbfd8ff,
    glow: "rgba(150,190,255,.35)",
    plaque: "2º · PRATA",
    rays: false,
  },
  3: {
    color: 0xd0804a,
    emblem: 0xa45a2a,
    rough: 0.26,
    spark: 0xffa86b,
    glow: "rgba(255,130,60,.35)",
    plaque: "3º · BRONZE",
    rays: false,
  },
  mvp: {
    color: 0xffc85a,
    emblem: 0xff7a1a,
    rough: 0.18,
    spark: 0xffa24a,
    glow: "rgba(255,122,26,.42)",
    plaque: "MVP",
    rays: true,
  },
};

export interface TrophyModel {
  root: T.Group;
  spin: T.Group;
  update: (dt: number, time: number, still: boolean, phase: number) => void;
}

export function newRenderer(THREE: Three, canvas: HTMLCanvasElement) {
  const r = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  r.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  r.outputColorSpace = THREE.SRGBColorSpace;
  r.toneMapping = THREE.ACESFilmicToneMapping;
  r.toneMappingExposure = 1.15;
  return r;
}

/** Peças compartilhadas por todos os troféus de um renderizador (ambiente, texturas, geometrias). */
export function trophyKit(THREE: Three, renderer: T.WebGLRenderer) {
  const disposables: { dispose(): void }[] = [];
  const keep = <D extends { dispose(): void }>(d: D) => (disposables.push(d), d);

  // Estúdio com painéis de luz, só para os reflexos do metal.
  const env = new THREE.Scene();
  env.background = new THREE.Color(0x0b0c0f);
  const panel = (w: number, h: number, x: number, y: number, z: number, c: number, i: number) => {
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(i), side: THREE.DoubleSide }),
    );
    m.position.set(x, y, z);
    m.lookAt(0, 0, 0);
    env.add(m);
  };
  panel(8, 3, 0, 6, 4, 0xffffff, 4);
  panel(3, 8, -7, 1, 2, 0xfff1dc, 2.5);
  panel(3, 8, 7, 1, 2, 0xdce8ff, 2.2);
  panel(10, 2, 0, -4, -6, 0xff8a3a, 1.2);
  panel(4, 4, 0, 2, -8, 0xffffff, 1.5);
  const pmrem = keep(new THREE.PMREMGenerator(renderer));
  const envMap = keep(pmrem.fromScene(env, 0.03).texture);
  env.traverse((o) => {
    const m = o as T.Mesh;
    if (m.isMesh) {
      m.geometry.dispose();
      (m.material as T.Material).dispose();
    }
  });

  const tex = (w: number, h: number, draw: (g: CanvasRenderingContext2D) => void) => {
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    draw(c.getContext("2d")!);
    const t = keep(new THREE.CanvasTexture(c));
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  const radial = (stops: [number, string][]) =>
    tex(256, 256, (g) => {
      const r = g.createRadialGradient(128, 128, 0, 128, 128, 128);
      stops.forEach(([o, c]) => r.addColorStop(o, c));
      g.fillStyle = r;
      g.fillRect(0, 0, 256, 256);
    });
  const dot = radial([
    [0, "rgba(255,255,255,1)"],
    [0.25, "rgba(255,255,255,.8)"],
    [1, "rgba(255,255,255,0)"],
  ]);
  const shadowTex = radial([
    [0, "rgba(0,0,0,.75)"],
    [1, "rgba(0,0,0,0)"],
  ]);
  const rays = tex(512, 512, (g) => {
    g.translate(256, 256);
    for (let i = 0; i < 18; i++) {
      g.rotate((Math.PI * 2) / 18);
      const gr = g.createLinearGradient(0, 0, 256, 0);
      gr.addColorStop(0, "rgba(255,220,130,.55)");
      gr.addColorStop(1, "rgba(255,220,130,0)");
      g.fillStyle = gr;
      g.beginPath();
      g.moveTo(0, 0);
      g.lineTo(256, -14);
      g.lineTo(256, 14);
      g.fill();
    }
  });
  const comet = () => {
    const t = tex(512, 8, (g) => {
      const gr = g.createLinearGradient(0, 0, 512, 0);
      gr.addColorStop(0, "rgba(255,255,255,0)");
      gr.addColorStop(0.75, "rgba(255,255,255,.15)");
      gr.addColorStop(0.97, "rgba(255,255,255,1)");
      gr.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = gr;
      g.fillRect(0, 0, 512, 8);
    });
    t.wrapS = THREE.RepeatWrapping;
    return t;
  };
  const plaqueTex = (text: string) =>
    tex(512, 170, (g) => {
      g.font = '700 64px "Chakra Petch", Inter, sans-serif';
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillStyle = "rgba(20,14,6,.92)";
      g.fillText(text, 256, 88);
    });

  const profile = [
    [0, 0],
    [0.62, 0],
    [0.62, 0.1],
    [0.5, 0.14],
    [0.36, 0.2],
    [0.22, 0.3],
    [0.15, 0.46],
    [0.24, 0.56],
    [0.25, 0.62],
    [0.14, 0.7],
    [0.11, 0.92],
    [0.18, 1.02],
    [0.36, 1.12],
    [0.6, 1.32],
    [0.78, 1.66],
    [0.87, 2.06],
    [0.9, 2.46],
    [0.97, 2.6],
    [0.93, 2.64],
    [0.84, 2.56],
    [0.8, 2.2],
    [0.66, 1.72],
    [0.3, 1.44],
    [0, 1.4],
  ].map(([x, y]) => new THREE.Vector2(x, y));
  const lathe = keep(new THREE.LatheGeometry(profile, 120));
  const handle = keep(new THREE.TorusGeometry(0.5, 0.075, 20, 64, Math.PI));
  const starShape = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 ? 0.11 : 0.26;
    const a = Math.PI / 2 + (i * Math.PI) / 5;
    if (i) starShape.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    else starShape.moveTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  const star = keep(
    new THREE.ExtrudeGeometry(starShape, {
      depth: 0.05,
      bevelEnabled: true,
      bevelThickness: 0.02,
      bevelSize: 0.015,
      bevelSegments: 2,
    }),
  );
  const pedestal = keep(new THREE.CylinderGeometry(0.86, 1.02, 0.55, 6));
  const trimGeo = keep(new THREE.CylinderGeometry(0.87, 0.87, 0.04, 6));
  const plate = keep(new THREE.PlaneGeometry(0.72, 0.24));
  const ringGeo = keep(new THREE.TorusGeometry(1.3, 0.018, 8, 200));
  const ring2Geo = keep(new THREE.TorusGeometry(1.42, 0.01, 8, 200));
  const shadowGeo = keep(new THREE.PlaneGeometry(3, 3));
  const darkMat = keep(
    new THREE.MeshStandardMaterial({ color: 0x0d0e11, metalness: 0.2, roughness: 0.75, envMap, envMapIntensity: 0.35 }),
  );

  const make = (kind: AwardKind): TrophyModel => {
    const o = LOOKS[kind];
    const root = new THREE.Group();
    const spin = new THREE.Group();
    root.add(spin);
    const metal = keep(
      new THREE.MeshStandardMaterial({
        color: o.color,
        metalness: 1,
        roughness: o.rough,
        envMap,
        envMapIntensity: 1.3,
      }),
    );
    if (kind === "mvp") buildMedal(spin, metal, o);
    else buildTrophy(spin, metal, o);
    return withEffects(root, spin, o);
  };

  // Medalha de MVP: disco com aro, estrela e "MVP" nas duas faces, argola e fita laranja.
  const disc = keep(new THREE.CylinderGeometry(0.92, 0.92, 0.14, 96));
  const rim = keep(new THREE.TorusGeometry(0.92, 0.07, 16, 96));
  const inner = keep(new THREE.TorusGeometry(0.66, 0.035, 12, 96));
  const loop = keep(new THREE.TorusGeometry(0.16, 0.04, 12, 32));
  const strap = keep(new THREE.BoxGeometry(0.3, 1.2, 0.03));
  const word = keep(new THREE.PlaneGeometry(0.9, 0.3));
  const buildMedal = (spin: T.Group, metal: T.MeshStandardMaterial, o: MetalLook) => {
    const y = 1.05;
    const d = new THREE.Mesh(disc, metal);
    d.rotation.x = Math.PI / 2;
    d.position.y = y;
    spin.add(d);
    const r = new THREE.Mesh(rim, metal);
    r.position.y = y;
    spin.add(r);
    const enamel = keep(
      new THREE.MeshStandardMaterial({ color: o.emblem, metalness: 0.6, roughness: 0.3, envMap, envMapIntensity: 1 }),
    );
    const wordTex = plaqueTex("MVP");
    for (const side of [1, -1]) {
      const ring = new THREE.Mesh(inner, enamel);
      ring.position.set(0, y, side * 0.075);
      spin.add(ring);
      const st = new THREE.Mesh(star, enamel);
      st.scale.setScalar(1.25);
      st.position.set(0, y + 0.14, side * 0.07);
      if (side < 0) st.rotation.y = Math.PI;
      spin.add(st);
      const w = new THREE.Mesh(
        word,
        keep(new THREE.MeshBasicMaterial({ map: wordTex, transparent: true, depthWrite: false })),
      );
      w.position.set(0, y - 0.36, side * 0.076);
      if (side < 0) w.rotation.y = Math.PI;
      spin.add(w);
    }
    const lp = new THREE.Mesh(loop, metal);
    lp.position.y = y + 1.02;
    spin.add(lp);
    const ribbon = keep(
      new THREE.MeshStandardMaterial({ color: 0xff7a1a, metalness: 0.1, roughness: 0.55, side: THREE.DoubleSide }),
    );
    for (const side of [1, -1]) {
      const sp = new THREE.Mesh(strap, ribbon);
      // Fita em V: as duas pontas se abrem para cima a partir da argola.
      sp.position.set(side * 0.22, y + 1.6, -0.03);
      sp.rotation.z = -side * 0.36;
      spin.add(sp);
    }
  };

  const buildTrophy = (spin: T.Group, metal: T.MeshStandardMaterial, o: MetalLook) => {
    spin.add(new THREE.Mesh(lathe, metal));
    for (const side of [1, -1]) {
      const h = new THREE.Mesh(handle, metal);
      h.position.set(side * 0.82, 2.0, 0);
      h.rotation.z = (-side * Math.PI) / 2;
      spin.add(h);
    }
    const emblemMat = keep(
      new THREE.MeshStandardMaterial({ color: o.emblem, metalness: 1, roughness: 0.35, envMap, envMapIntensity: 1.1 }),
    );
    const front = new THREE.Mesh(star, emblemMat);
    front.position.set(0, 2.08, 0.84);
    front.rotation.x = -0.12;
    spin.add(front);
    const back = new THREE.Mesh(star, emblemMat);
    back.position.set(0, 2.08, -0.84);
    back.rotation.set(0.12, Math.PI, 0);
    spin.add(back);
    const ped = new THREE.Mesh(pedestal, darkMat);
    ped.position.y = -0.275;
    ped.rotation.y = Math.PI / 6;
    spin.add(ped);
    const trim = new THREE.Mesh(trimGeo, metal);
    trim.position.y = 0.01;
    trim.rotation.y = Math.PI / 6;
    spin.add(trim);
    const pl = new THREE.Mesh(
      plate,
      keep(new THREE.MeshStandardMaterial({ color: o.color, metalness: 1, roughness: 0.3, envMap })),
    );
    pl.position.set(0, -0.28, 0.82);
    pl.rotation.x = 0.27;
    spin.add(pl);
    const plt = new THREE.Mesh(
      plate,
      keep(new THREE.MeshBasicMaterial({ map: plaqueTex(o.plaque), transparent: true, depthWrite: false })),
    );
    plt.position.set(0, -0.28, 0.825);
    plt.rotation.x = 0.27;
    spin.add(plt);
  };

  const withEffects = (root: T.Group, spin: T.Group, o: MetalLook): TrophyModel => {
    const add = { blending: THREE.AdditiveBlending, depthWrite: false, transparent: true } as const;
    const glow = new THREE.Sprite(
      keep(
        new THREE.SpriteMaterial({
          map: radial([
            [0, o.glow],
            [1, "rgba(0,0,0,0)"],
          ]),
          ...add,
        }),
      ),
    );
    glow.position.set(0, 1.6, -1);
    glow.scale.set(5, 5, 1);
    root.add(glow);
    let ray: T.Sprite | null = null;
    if (o.rays) {
      ray = new THREE.Sprite(keep(new THREE.SpriteMaterial({ map: rays, ...add, opacity: 0.45 })));
      ray.position.set(0, 1.7, -1.4);
      ray.scale.set(8, 8, 1);
      root.add(ray);
    }
    const ringMap = comet();
    const ring = new THREE.Mesh(
      ringGeo,
      keep(new THREE.MeshBasicMaterial({ map: ringMap, color: o.spark, ...add, side: THREE.DoubleSide })),
    );
    ring.position.y = 1.7;
    ring.rotation.set(Math.PI / 2 - 0.32, 0.18, 0);
    spin.add(ring);
    const ring2Map = comet();
    const ring2 = new THREE.Mesh(
      ring2Geo,
      keep(
        new THREE.MeshBasicMaterial({ map: ring2Map, color: o.spark, ...add, opacity: 0.6, side: THREE.DoubleSide }),
      ),
    );
    ring2.position.y = 1.9;
    ring2.rotation.set(Math.PI / 2 + 0.28, -0.2, 0);
    spin.add(ring2);

    const n = o.rays ? 90 : 55;
    const pos = new Float32Array(n * 3);
    const speed: number[] = [];
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = 0.3 + Math.random() * 1.3;
      pos.set([Math.cos(a) * r, Math.random() * 3.4, Math.sin(a) * r], i * 3);
      speed.push(0.25 + Math.random() * 0.5);
    }
    const pg = keep(new THREE.BufferGeometry());
    pg.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    root.add(
      new THREE.Points(
        pg,
        keep(new THREE.PointsMaterial({ map: dot, color: o.spark, size: o.rays ? 0.09 : 0.07, ...add })),
      ),
    );
    const shadow = new THREE.Mesh(
      shadowGeo,
      keep(new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false })),
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = -0.549;
    root.add(shadow);

    const update = (dt: number, time: number, still: boolean, phase: number) => {
      spin.position.y = still ? 0 : Math.sin(time * 1.3 + phase) * 0.05;
      ringMap.offset.x = -time * 0.35;
      ring2Map.offset.x = time * 0.25;
      glow.material.opacity = 0.75 + Math.sin(time * 2 + phase) * 0.25;
      if (ray) ray.material.rotation = time * 0.15;
      if (!dt) return;
      const p = pg.attributes.position as T.BufferAttribute;
      for (let k = 0; k < p.count; k++) {
        let y = p.getY(k) + speed[k]! * dt;
        if (y > 3.6) y = 0;
        p.setY(k, y);
      }
      p.needsUpdate = true;
    };
    return { root, spin, update };
  };

  const light = (scene: T.Scene) => {
    const key = new THREE.DirectionalLight(0xffffff, 1.6);
    key.position.set(3, 6, 6);
    scene.add(key, new THREE.AmbientLight(0xffffff, 0.15));
  };

  return { make, light, dispose: () => disposables.forEach((d) => d.dispose()) };
}
