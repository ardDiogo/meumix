/**
 * Troféu e medalha de MVP em 3D (Three.js), no visual de campeonato de esports.
 *
 * - Modelo: os arquivos .glb de public/trofeus (GLTFLoader), quando existem; as partes de
 *   metal recebem o material PBR de cada lugar (ouro, prata, bronze, MVP). Sem arquivo,
 *   usa o modelo angular gerado aqui (taça facetada, base de fibra de carbono).
 * - Luz: reflexos de um RoomEnvironment (PMREM) e três luzes que acompanham a câmera
 *   (principal quente, contraluz fria nas bordas, preenchimento suave).
 * - Efeitos: glow radial discreto atrás, partículas na cor do metal e levitação sutil.
 *   O bloom fica em bloomComposer.
 *
 * Só no navegador; three e os addons entram por import dinâmico.
 */
import type * as T from "three";
import type { AwardKind, TrophyModels } from "@/lib/trophies";

type Three = typeof T;

export interface MetalLook {
  color: number;
  /** Cor dos detalhes polidos/escuros. */
  accent: number;
  /** Rugosidade do metal (0,15–0,28). */
  rough: number;
  plaque: string;
  /** Cor das partículas. */
  spark: number;
  glow: string;
}

export const LOOKS: Record<AwardKind, MetalLook> = {
  1: {
    color: 0xf5c451,
    accent: 0xa8781a,
    rough: 0.18,
    plaque: "1º LUGAR",
    spark: 0xffd27a,
    glow: "rgba(255,190,80,.30)",
  },
  2: {
    color: 0xdfe4ec,
    accent: 0x7f8999,
    rough: 0.15,
    plaque: "2º LUGAR",
    spark: 0xd6e4ff,
    glow: "rgba(160,195,255,.24)",
  },
  3: {
    color: 0xcd8452,
    accent: 0x7a4220,
    rough: 0.26,
    plaque: "3º LUGAR",
    spark: 0xffa766,
    glow: "rgba(255,140,70,.26)",
  },
  mvp: {
    color: 0xf5c451,
    accent: 0xff7a1a,
    rough: 0.2,
    plaque: "MVP",
    spark: 0xffa24a,
    glow: "rgba(255,122,26,.30)",
  },
};

export interface TrophyModel {
  root: T.Group;
  spin: T.Group;
  /** Peça achatada (medalha da arte): nos cards balança em vez de girar inteira. */
  flat: boolean;
  update: (dt: number, time: number, still: boolean, phase: number) => void;
}

export function newRenderer(THREE: Three, canvas: HTMLCanvasElement) {
  const r = new THREE.WebGLRenderer({ canvas, antialias: true });
  r.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  r.outputColorSpace = THREE.SRGBColorSpace;
  r.toneMapping = THREE.ACESFilmicToneMapping;
  r.toneMappingExposure = 1;
  return r;
}

/**
 * Bloom sutil: limiar alto, então só os reflexos especulares brilham, sem estourar o branco. Sem os addons, devolve null e quem chama usa render().
 */
export async function bloomComposer(
  THREE: Three,
  renderer: T.WebGLRenderer,
  scene: T.Scene,
  cam: T.Camera,
  strength = 0.26,
) {
  try {
    const [{ EffectComposer }, { RenderPass }, { UnrealBloomPass }, { OutputPass }] = await Promise.all([
      import("three/addons/postprocessing/EffectComposer.js"),
      import("three/addons/postprocessing/RenderPass.js"),
      import("three/addons/postprocessing/UnrealBloomPass.js"),
      import("three/addons/postprocessing/OutputPass.js"),
    ]);
    const size = renderer.getSize(new THREE.Vector2());
    const composer = new EffectComposer(renderer);
    composer.addPass(new RenderPass(scene, cam));
    composer.addPass(new UnrealBloomPass(size, strength, 0.3, 0.95));
    composer.addPass(new OutputPass());
    return composer;
  } catch {
    return null;
  }
}

/** Peças compartilhadas por todos os modelos de um renderizador (ambiente, texturas, geometrias, .glb). */
export async function trophyKit(THREE: Three, renderer: T.WebGLRenderer, models: TrophyModels = {}) {
  const disposables: { dispose(): void }[] = [];
  const keep = <D extends { dispose(): void }>(d: D) => (disposables.push(d), d);

  const [{ RoomEnvironment }, { GLTFLoader }] = await Promise.all([
    import("three/addons/environments/RoomEnvironment.js"),
    import("three/addons/loaders/GLTFLoader.js"),
  ]);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  const envMap = keep(pmrem.fromScene(room, 0.07).texture);
  room.dispose();
  pmrem.dispose();

  // Modelos .glb (opcionais). Falhou ou não existe: fica o modelo gerado.
  const loader = new GLTFLoader();
  const load = (url?: string) =>
    url
      ? loader
          .loadAsync(url)
          .then((g) => {
            g.scene.traverse((n) => {
              const m = n as T.Mesh;
              if (!m.isMesh) return;
              keep(m.geometry);
              for (const mat of [m.material].flat()) {
                keep(mat);
                for (const v of Object.values(mat)) if ((v as T.Texture)?.isTexture) keep(v as T.Texture);
              }
            });
            return g.scene;
          })
          .catch(() => null)
      : Promise.resolve(null);
  const [trophyGlb, medalGlb] = await Promise.all([load(models.trophy), load(models.medal)]);

  // Arte da medalha de MVP (face, relevo, metal/rugosidade e verso).
  const texLoader = new THREE.TextureLoader();
  const tex = (url: string, color: boolean) =>
    texLoader
      .loadAsync(url)
      .then((t) => {
        if (color) t.colorSpace = THREE.SRGBColorSpace;
        t.anisotropy = renderer.capabilities.getMaxAnisotropy();
        return keep(t);
      })
      .catch(() => null);
  const loadArt = (art?: string) =>
    art
      ? Promise.all([
          tex(art, true),
          tex(art.replace(/\.(\w+)$/, "-normal.$1"), false),
          tex(art.replace(/\.\w+$/, "-orm.png"), false),
        ]).then(([face, normal, orm]) => (face ? { face, normal, orm } : null))
      : Promise.resolve(null);
  // Troféus feitos da arte: face, perfil do corpo (meia-largura por linha) e alças separadas.
  const placeArt = async (url?: string) => {
    if (!url) return null;
    const [art, profile, handles] = await Promise.all([
      loadArt(url),
      fetch(url.replace(/\.\w+$/, "-perfil.json"))
        .then((r) => (r.ok ? (r.json() as Promise<{ width: number; height: number; half: number[] }>) : null))
        .catch(() => null),
      tex(url.replace(/\.(\w+)$/, "-alcas.$1"), true),
    ]);
    return art ? { art, profile, handles } : null;
  };
  const [medalArt, ...placeArts] = await Promise.all([
    loadArt(models.medalImage),
    placeArt(models.goldImage),
    placeArt(models.silverImage),
    placeArt(models.bronzeImage),
  ]);

  const canvasTex = (w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, color = true) => {
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    draw(c.getContext("2d")!);
    const t = keep(new THREE.CanvasTexture(c));
    if (color) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  // Metal escovado: riscos horizontais finos (relevo e rugosidade).
  const brushed = canvasTex(
    512,
    512,
    (g) => {
      g.fillStyle = "#808080";
      g.fillRect(0, 0, 512, 512);
      for (let i = 0; i < 2600; i++) {
        const y = Math.random() * 512;
        const v = 110 + Math.random() * 40;
        g.strokeStyle = `rgba(${v},${v},${v},${0.25 + Math.random() * 0.35})`;
        g.lineWidth = Math.random() < 0.9 ? 1 : 2;
        g.beginPath();
        const x = Math.random() * 512;
        g.moveTo(x, y);
        g.lineTo(x + 60 + Math.random() * 260, y);
        g.stroke();
      }
    },
    false,
  );
  brushed.wrapS = brushed.wrapT = THREE.RepeatWrapping;
  brushed.repeat.set(3, 3);
  // Fibra de carbono: trama em sarja.
  const carbon = canvasTex(128, 128, (g) => {
    g.fillStyle = "#0d0e10";
    g.fillRect(0, 0, 128, 128);
    const cell = 16;
    for (let y = 0; y < 128; y += cell)
      for (let x = 0; x < 128; x += cell) {
        const horizontal = ((x + y) / cell) % 4 < 2;
        const gr = horizontal ? g.createLinearGradient(x, y, x, y + cell) : g.createLinearGradient(x, y, x + cell, y);
        gr.addColorStop(0, "#1b1d21");
        gr.addColorStop(0.5, "#34373d");
        gr.addColorStop(1, "#16181b");
        g.fillStyle = gr;
        g.fillRect(x + 1, y + 1, cell - 2, cell - 2);
      }
  });
  carbon.wrapS = carbon.wrapT = THREE.RepeatWrapping;
  carbon.repeat.set(6, 2);
  const radial = (inner: string) =>
    canvasTex(256, 256, (g) => {
      const r = g.createRadialGradient(128, 128, 0, 128, 128, 128);
      r.addColorStop(0, inner);
      r.addColorStop(1, "rgba(0,0,0,0)");
      g.fillStyle = r;
      g.fillRect(0, 0, 256, 256);
    });
  const shadowTex = radial("rgba(0,0,0,.75)");
  const dotTex = radial("rgba(255,255,255,1)");
  const glowTex = new Map<string, T.Texture>();
  const glowOf = (c: string) => glowTex.get(c) ?? glowTex.set(c, radial(c)).get(c)!;
  const engraving = (text: string, ink: string) =>
    canvasTex(512, 160, (g) => {
      g.font = '700 74px "Chakra Petch", Inter, sans-serif';
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillStyle = ink;
      g.fillText(text, 256, 84);
    });

  const carbonMat = keep(
    new THREE.MeshPhysicalMaterial({
      color: 0x8a8c90,
      map: carbon,
      metalness: 0,
      roughness: 0.5,
      clearcoat: 0.6,
      clearcoatRoughness: 0.18,
      envMap,
      envMapIntensity: 0.25,
    }),
  );
  const metalOf = (o: MetalLook) =>
    keep(
      new THREE.MeshPhysicalMaterial({
        color: o.color,
        metalness: 1,
        roughness: o.rough,
        bumpMap: brushed,
        bumpScale: 0.05,
        clearcoat: 0.25,
        clearcoatRoughness: 0.2,
        envMap,
        envMapIntensity: 0.7,
        flatShading: true,
      }),
    );
  const polishedOf = (color: number) =>
    keep(
      new THREE.MeshPhysicalMaterial({
        color,
        metalness: 1,
        roughness: 0.15,
        envMap,
        envMapIntensity: 1,
        flatShading: true,
      }),
    );

  /** Copia o .glb, troca o material das partes de metal pelo do lugar e ajusta tamanho e posição. */
  const METAL_NAME = /metal|gold|ouro|silver|prata|bronze|troph|trofeu|cup|taca|medal/i;
  const fromGlb = (src: T.Object3D, o: MetalLook, height: number, bottom: number) => {
    const obj = src.clone(true);
    obj.traverse((n) => {
      const m = n as T.Mesh;
      if (!m.isMesh) return;
      const swap = (mat: T.Material) => {
        const std = mat as T.MeshStandardMaterial;
        if (!((std.metalness ?? 0) >= 0.5 || METAL_NAME.test(`${mat.name} ${m.name}`))) return mat;
        return keep(
          new THREE.MeshPhysicalMaterial({
            color: o.color,
            metalness: 0.97,
            roughness: o.rough,
            normalMap: std.normalMap ?? null,
            normalScale: std.normalScale?.clone(),
            aoMap: std.aoMap ?? null,
            roughnessMap: std.roughnessMap ?? null,
            clearcoat: 0.25,
            clearcoatRoughness: 0.15,
            envMap,
            envMapIntensity: 0.7,
          }),
        );
      };
      m.material = Array.isArray(m.material) ? m.material.map(swap) : swap(m.material);
    });
    const box = new THREE.Box3().setFromObject(obj);
    obj.scale.multiplyScalar(height / Math.max(1e-6, box.max.y - box.min.y));
    box.setFromObject(obj);
    const c = box.getCenter(new THREE.Vector3());
    obj.position.x -= c.x;
    obj.position.z -= c.z;
    obj.position.y += bottom - box.min.y;
    return obj;
  };

  const v2 = (pts: number[][]) => pts.map(([x, y]) => new THREE.Vector2(x, y));
  // Taça octogonal facetada (o lado de frente é uma face, não uma aresta).
  const cup = keep(
    new THREE.LatheGeometry(
      v2([
        [0.12, 1.02],
        [0.32, 1.14],
        [0.62, 1.36],
        [0.8, 1.76],
        [0.88, 2.3],
        [0.99, 2.62],
        [0.93, 2.67],
        [0.83, 2.52],
        [0.76, 2.02],
        [0, 1.5],
      ]),
      8,
      Math.PI / 8,
    ),
  );
  const stem = keep(
    new THREE.LatheGeometry(
      v2([
        [0, 0.28],
        [0.44, 0.28],
        [0.44, 0.34],
        [0.24, 0.42],
        [0.13, 0.62],
        [0.24, 0.72],
        [0.24, 0.8],
        [0.11, 0.88],
        [0.1, 1.04],
        [0, 1.04],
      ]),
      8,
      Math.PI / 8,
    ),
  );
  const groove = (r: number) => keep(new THREE.TorusGeometry(r, 0.018, 4, 8));
  const grooveLow = groove(0.82);
  const grooveHigh = groove(0.92);
  // Alça angular (lâmina) extrudada.
  const bladeShape = new THREE.Shape();
  [
    [0, 0],
    [0.5, 0.28],
    [0.62, 1.02],
    [0.2, 1.12],
    [0.12, 0.92],
    [0.4, 0.86],
    [0.34, 0.42],
    [0, 0.26],
  ].forEach(([x, y], i) => (i ? bladeShape.lineTo(x!, y!) : bladeShape.moveTo(x!, y!)));
  const blade = keep(
    new THREE.ExtrudeGeometry(bladeShape, {
      depth: 0.12,
      bevelEnabled: true,
      bevelThickness: 0.02,
      bevelSize: 0.02,
      bevelSegments: 1,
    }),
  );
  blade.translate(0, 0, -0.06);
  const starShape = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 ? 0.1 : 0.24;
    const a = Math.PI / 2 + (i * Math.PI) / 5;
    if (i) starShape.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    else starShape.moveTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  const star = keep(
    new THREE.ExtrudeGeometry(starShape, {
      depth: 0.04,
      bevelEnabled: true,
      bevelThickness: 0.03,
      bevelSize: 0.02,
      bevelSegments: 1,
    }),
  );
  const badge = keep(new THREE.CylinderGeometry(0.36, 0.36, 0.05, 6));
  const base = keep(new THREE.CylinderGeometry(0.98, 1.08, 0.44, 6));
  const baseTop = keep(new THREE.CylinderGeometry(0.62, 0.8, 0.16, 6));
  const trim = keep(new THREE.CylinderGeometry(0.99, 0.99, 0.03, 6));
  const plate = keep(new THREE.PlaneGeometry(0.8, 0.22));
  const shadowGeo = keep(new THREE.PlaneGeometry(3.2, 3.2));
  // Medalha.
  const medalOuter = keep(new THREE.CylinderGeometry(0.95, 0.95, 0.14, 8));
  const medalBevel = keep(new THREE.CylinderGeometry(0.8, 0.8, 0.17, 8));
  const medalFace = keep(new THREE.CylinderGeometry(0.66, 0.66, 0.19, 8));
  const loop = keep(new THREE.TorusGeometry(0.15, 0.045, 4, 6));
  const strap = keep(new THREE.BoxGeometry(0.3, 1.2, 0.03));
  const word = keep(new THREE.PlaneGeometry(0.7, 0.22));
  const ribbonTex = canvasTex(64, 256, (g) => {
    g.fillStyle = "#ff7a1a";
    g.fillRect(0, 0, 64, 256);
    g.fillStyle = "#15161a";
    g.fillRect(24, 0, 16, 256);
  });

  const buildTrophy = (spin: T.Group, o: MetalLook) => {
    const metal = metalOf(o);
    const polished = polishedOf(o.color);
    const dark = polishedOf(o.accent);
    spin.add(new THREE.Mesh(cup, metal), new THREE.Mesh(stem, metal));
    for (const [g, y] of [
      [grooveLow, 1.98],
      [grooveHigh, 2.47],
    ] as const) {
      const ring = new THREE.Mesh(g, dark);
      ring.rotation.set(Math.PI / 2, 0, Math.PI / 8);
      ring.position.y = y;
      spin.add(ring);
    }
    for (const side of [1, -1]) {
      const b = new THREE.Mesh(blade, polished);
      b.position.set(side * 0.66, 1.52, 0);
      if (side < 0) b.rotation.y = Math.PI;
      spin.add(b);
    }
    // Emblema: placa sextavada polida com estrela facetada, na frente e atrás.
    for (const side of [1, -1]) {
      const plateHex = new THREE.Mesh(badge, dark);
      plateHex.rotation.set(Math.PI / 2 - 0.12 * side, 0, Math.PI / 6);
      plateHex.position.set(0, 2.08, side * 0.8);
      spin.add(plateHex);
      const st = new THREE.Mesh(star, polished);
      st.position.set(0, 2.08, side * 0.83);
      st.rotation.set(-0.12 * side, side < 0 ? Math.PI : 0, 0);
      spin.add(st);
    }
    // Base de fibra de carbono com friso de metal e placa gravada.
    const b = new THREE.Mesh(base, carbonMat);
    b.position.y = -0.22;
    b.rotation.y = Math.PI / 6;
    const t = new THREE.Mesh(baseTop, carbonMat);
    t.position.y = 0.08;
    t.rotation.y = Math.PI / 6;
    const tr = new THREE.Mesh(trim, polished);
    tr.position.y = 0.0;
    tr.rotation.y = Math.PI / 6;
    spin.add(b, t, tr);
    const pl = new THREE.Mesh(plate, polished);
    pl.position.set(0, -0.24, 0.91);
    pl.rotation.x = 0.22;
    const txt = new THREE.Mesh(
      plate,
      keep(
        new THREE.MeshBasicMaterial({
          map: engraving(o.plaque, "rgba(18,14,8,.9)"),
          transparent: true,
          depthWrite: false,
        }),
      ),
    );
    txt.position.set(0, -0.24, 0.912);
    txt.rotation.x = 0.22;
    spin.add(pl, txt);
  };

  const buildMedal = (spin: T.Group, o: MetalLook) => {
    const metal = metalOf(o);
    const polished = polishedOf(o.color);
    const y = 1.05;
    const outer = new THREE.Mesh(medalOuter, metal);
    outer.rotation.set(Math.PI / 2, Math.PI / 8, 0);
    const bevel = new THREE.Mesh(medalBevel, polished);
    bevel.rotation.set(Math.PI / 2, 0, 0);
    const face = new THREE.Mesh(medalFace, carbonMat);
    face.rotation.set(Math.PI / 2, Math.PI / 8, 0);
    for (const m of [outer, bevel, face]) {
      m.position.y = y;
      spin.add(m);
    }
    const inkMat = keep(
      new THREE.MeshBasicMaterial({ map: engraving("MVP", "#ffb05a"), transparent: true, depthWrite: false }),
    );
    for (const side of [1, -1]) {
      const st = new THREE.Mesh(star, polished);
      st.scale.setScalar(1.15);
      st.position.set(0, y + 0.12, side * 0.1);
      if (side < 0) st.rotation.y = Math.PI;
      spin.add(st);
      const w = new THREE.Mesh(word, inkMat);
      w.position.set(0, y - 0.34, side * 0.097);
      if (side < 0) w.rotation.y = Math.PI;
      spin.add(w);
    }
    const lp = new THREE.Mesh(loop, polished);
    lp.position.y = y + 1.08;
    spin.add(lp);
    const ribbon = keep(
      new THREE.MeshStandardMaterial({ map: ribbonTex, metalness: 0.05, roughness: 0.6, side: THREE.DoubleSide }),
    );
    for (const side of [1, -1]) {
      // Fita em V: as duas pontas se abrem para cima a partir da argola.
      const sp = new THREE.Mesh(strap, ribbon);
      sp.position.set(side * 0.22, y + 1.66, -0.03);
      sp.rotation.z = -side * 0.36;
      spin.add(sp);
    }
  };

  /**
   * Medalha feita da arte: a mesma face em relevo dos dois lados (o verso desespelhado, para o
   * texto ler certo) e uma borda com espessura.
   */
  type Art = NonNullable<typeof medalArt>;
  /** Brilho da arte: a medalha fica bem fosca; o troféu, um pouco mais metálico. */
  const SHINE = {
    medal: { metalness: 0.7, rough: 2.1, env: 0.32 },
    trophy: { metalness: 0.8, rough: 1.8, env: 0.42 },
  };
  const buildArt = (
    spin: T.Group,
    a: Art,
    h: number,
    bottom: number,
    depth: number,
    shine: (typeof SHINE)["medal"],
  ) => {
    const img = a.face.image as { width: number; height: number };
    const w = (h * img.width) / img.height;
    const cy = bottom + h / 2;
    const plane = keep(new THREE.PlaneGeometry(w, h));
    const faceMat = (flip: boolean) => {
      const t = <X extends T.Texture | null>(x: X) => {
        if (!x || !flip) return x;
        const c = keep(x.clone());
        c.wrapS = THREE.RepeatWrapping;
        c.repeat.x = -1;
        c.offset.x = 1;
        c.needsUpdate = true;
        return c as X;
      };
      return keep(
        new THREE.MeshPhysicalMaterial({
          map: t(a.face),
          normalMap: t(a.normal),
          normalScale: new THREE.Vector2(flip ? -1.2 : 1.2, 1.2),
          roughnessMap: t(a.orm),
          metalnessMap: t(a.orm),
          metalness: shine.metalness,
          // Multiplica a rugosidade da arte (0,2–0,32): reflexo mais suave.
          roughness: a.orm ? shine.rough : 0.3 * shine.rough,
          alphaTest: 0.5,
          envMap,
          envMapIntensity: shine.env,
        }),
      );
    };
    const front = new THREE.Mesh(plane, faceMat(false));
    front.position.set(0, cy, depth / 2);
    const back = new THREE.Mesh(plane, faceMat(true));
    back.position.set(0, cy, -depth / 2);
    back.rotation.y = Math.PI;
    spin.add(front, back);
    // Borda: camadas recortadas pela mesma silhueta entre a frente e o verso.
    const edge = keep(
      new THREE.MeshStandardMaterial({
        map: a.face,
        color: 0x6e5c3e,
        metalness: 1,
        roughness: 0.35,
        alphaTest: 0.5,
        side: THREE.DoubleSide,
        envMap,
        envMapIntensity: 0.6,
      }),
    );
    const LAYERS = Math.round(depth * 90);
    for (let i = 1; i < LAYERS; i++) {
      const m = new THREE.Mesh(plane, edge);
      m.position.set(0, cy, -depth / 2 + (depth * i) / LAYERS);
      spin.add(m);
    }
  };

  /**
   * Troféu com volume a partir da arte: o corpo (taça, haste, base) é um sólido de 8 faces
   * cuja largura em cada altura vem da silhueta, com a arte projetada de frente (e espelhada
   * atrás, para o verso ler certo). As alças continuam recortadas, com espessura.
   */
  const buildVolume = (
    spin: T.Group,
    a: Art,
    prof: { width: number; height: number; half: number[] },
    handles: T.Texture | null,
    h: number,
    bottom: number,
    shine: (typeof SHINE)["trophy"],
    inside: number,
  ) => {
    const { width: W, height: H } = prof;
    // Perfil suavizado (a silhueta vem serrilhada pixel a pixel): a forma usa uma média curta;
    // a inclinação das normais, uma mais longa.
    const smooth = (v: number[], k: number) =>
      v.map((x, i) => {
        if (x <= 1) return x;
        let sum = 0;
        let n = 0;
        for (let j = Math.max(0, i - k); j <= Math.min(v.length - 1, i + k); j++)
          if ((v[j] ?? 0) > 1) {
            sum += v[j]!;
            n++;
          }
        return n ? sum / n : x;
      });
    const half = smooth(prof.half, 2);
    const slopeHalf = smooth(prof.half, 6);
    const px = h / H;
    const cx = W / 2;
    const SEG = 8;
    const DEPTH = 0.92;
    const ang = (k: number) => Math.PI / 8 + (k * Math.PI) / 4;
    const rows: number[] = [];
    for (let r = 0; r < H; r += 3) if ((half[r] ?? 0) > 1) rows.push(r);
    const last = H - 1;
    if ((half[last] ?? 0) > 1 && rows[rows.length - 1] !== last) rows.push(last);
    const R = (r: number) => ((half[r] ?? 0) * px) / Math.sin((3 * Math.PI) / 8);
    const Y = (r: number) => bottom + (H - r) * px;
    // Grupo 0: frente, trás e diagonais. Grupo 1: as duas faces exatamente de lado, onde a
    // projeção de frente vira uma coluna só de pixels (listras); ali vai a arte desfocada.
    const pos: number[][] = [[], []];
    const uv: number[][] = [[], []];
    const nor: number[][] = [[], []];
    type V = [number, number, number];
    const tri = (p: V[], uvs: [number, number][], out: V, g = 0, ns: V[] = [out, out, out]) => {
      const [a0, b0, c0] = p as [V, V, V];
      const n = [
        (b0[1] - a0[1]) * (c0[2] - a0[2]) - (b0[2] - a0[2]) * (c0[1] - a0[1]),
        (b0[2] - a0[2]) * (c0[0] - a0[0]) - (b0[0] - a0[0]) * (c0[2] - a0[2]),
        (b0[0] - a0[0]) * (c0[1] - a0[1]) - (b0[1] - a0[1]) * (c0[0] - a0[0]),
      ];
      const order = n[0]! * out[0] + n[1]! * out[1] + n[2]! * out[2] < 0 ? [0, 2, 1] : [0, 1, 2];
      for (const i of order) {
        pos[g]!.push(...p[i]!);
        uv[g]!.push(...uvs[i]!);
        nor[g]!.push(...ns[i]!);
      }
    };
    const point = (r: number, k: number): V => {
      const t = ang(k);
      return [R(r) * Math.sin(t), Y(r), R(r) * Math.cos(t) * DEPTH];
    };
    for (let i = 0; i + 1 < rows.length; i++) {
      const r0 = rows[i]!;
      const r1 = rows[i + 1]!;
      for (let k = 0; k < SEG; k++) {
        const mid = (ang(k) + ang(k + 1)) / 2;
        const out: V = [Math.sin(mid), 0, Math.cos(mid)];
        // Face da frente (ou de lado) projeta direto; as de trás, espelhado.
        const sign = Math.cos(mid) > -1e-6 ? 1 : -1;
        const q = [point(r0, k), point(r0, k + 1), point(r1, k + 1), point(r1, k)];
        // Projeção limitada ao miolo da arte (3 px da borda), sem pegar o contorno nas laterais.
        const t = q.map((p, j) => {
          const r = j < 2 ? r0 : r1;
          const lim = Math.max(0, (half[r] ?? 0) - 3);
          const x = Math.max(-lim, Math.min(lim, (sign * p[0]) / px));
          return [(cx + x) / W, 1 - r / H] as [number, number];
        });
        const g = Math.abs(Math.cos(mid)) < 0.2 ? 1 : 0;
        // Normal da face: plana na horizontal (quina nítida entre faces) e inclinada pela
        // derivada do perfil suavizado na vertical (sem faixas).
        const nAt = (r: number): V => {
          const dy = Y(Math.max(0, r - 6)) - Y(Math.min(H - 1, r + 6));
          const dr =
            (((slopeHalf[Math.max(0, r - 6)] ?? 0) - (slopeHalf[Math.min(H - 1, r + 6)] ?? 0)) * px) /
            Math.sin((3 * Math.PI) / 8);
          const k2 = dy > 0 ? dr / dy : 0;
          const n: V = [out[0], -k2, out[2] / DEPTH];
          const l = Math.hypot(...n) || 1;
          return [n[0] / l, n[1] / l, n[2] / l];
        };
        const n0 = nAt(r0);
        const n1 = nAt(r1);
        tri([q[0]!, q[1]!, q[2]!], [t[0]!, t[1]!, t[2]!], out, g, [n0, n0, n1]);
        tri([q[0]!, q[2]!, q[3]!], [t[0]!, t[2]!, t[3]!], out, g, [n0, n1, n1]);
      }
    }
    // Fundo: fecha a base.
    const lastRow = rows[rows.length - 1]!;
    const c0: V = [0, Y(lastRow), 0];
    for (let k = 0; k < SEG; k++) {
      const p1 = point(lastRow, k);
      const p2 = point(lastRow, k + 1);
      tri(
        [c0, p1, p2],
        [
          [0.5, 0],
          [0.5, 0],
          [0.5, 0],
        ],
        [0, -1, 0],
      );
    }
    // Arte desfocada só na vertical (reduz a altura e amplia de volta).
    const img = a.face.image as CanvasImageSource & { width: number; height: number };
    const small = document.createElement("canvas");
    small.width = img.width;
    small.height = Math.max(1, Math.round(img.height / 24));
    small.getContext("2d")!.drawImage(img, 0, 0, small.width, small.height);
    const blurred = canvasTex(img.width, img.height, (g) => {
      g.imageSmoothingQuality = "high";
      g.drawImage(small, 0, 0, img.width, img.height);
    });
    const bodyMat = (map: T.Texture, normal: T.Texture | null) =>
      keep(
        new THREE.MeshPhysicalMaterial({
          map,
          normalMap: normal,
          normalScale: new THREE.Vector2(0.8, 0.8),
          roughnessMap: a.orm,
          metalnessMap: a.orm,
          metalness: shine.metalness,
          roughness: a.orm ? shine.rough : 0.3 * shine.rough,
          envMap,
          envMapIntensity: shine.env,
        }),
      );
    for (const [g, mat] of [
      [0, bodyMat(a.face, a.normal)],
      [1, bodyMat(blurred, null)],
    ] as const) {
      if (!pos[g]!.length) continue;
      const geo = keep(new THREE.BufferGeometry());
      geo.setAttribute("position", new THREE.Float32BufferAttribute(pos[g]!, 3));
      geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv[g]!, 2));
      geo.setAttribute("normal", new THREE.Float32BufferAttribute(nor[g]!, 3));
      spin.add(new THREE.Mesh(geo, mat));
    }
    // Boca da taça: interior escuro um pouco abaixo da borda.
    const top = rows[0]!;
    const lip = new THREE.Mesh(
      keep(new THREE.CircleGeometry(R(top) * 0.9, SEG, Math.PI / 8)),
      keep(new THREE.MeshStandardMaterial({ color: inside, metalness: 0.8, roughness: 0.45, envMap })),
    );
    lip.rotation.x = -Math.PI / 2;
    lip.scale.set(1, DEPTH, 1);
    lip.position.y = Y(top) - 0.04;
    spin.add(lip);
    if (handles) buildArt(spin, { ...a, face: handles as Art["face"] }, h, bottom, 0.16, shine);
  };

  // Efeitos.
  const PARTICLES = 56;
  const add = { blending: THREE.AdditiveBlending, depthWrite: false, transparent: true } as const;

  // Fundo escuro da boca da taça, no tom de cada metal.
  const INSIDE = { 1: 0x2a1d08, 2: 0x1c1e22, 3: 0x2a1508 } as const;
  const make = (kind: AwardKind): TrophyModel => {
    const o = LOOKS[kind];
    const medal = kind === "mvp";
    const root = new THREE.Group();
    const spin = new THREE.Group();
    root.add(spin);
    const glb = medal ? medalGlb : trophyGlb;
    const place = medal ? null : placeArts[kind - 1];
    if (glb) spin.add(medal ? fromGlb(glb, o, 3.2, 0.1) : fromGlb(glb, o, 3.1, -0.44));
    else if (medal && medalArt) buildArt(spin, medalArt, 3.2, 0.1, 0.14, SHINE.medal);
    else if (place?.profile)
      buildVolume(spin, place.art, place.profile, place.handles, 3.1, -0.44, SHINE.trophy, INSIDE[kind as 1 | 2 | 3]);
    else if (place) buildArt(spin, place.art, 3.1, -0.44, 0.22, SHINE.trophy);
    else if (medal) buildMedal(spin, o);
    else buildTrophy(spin, o);
    const center = medal ? 1.6 : 1.35;

    // Glow radial discreto, sempre atrás da peça: a cada quadro ele vai para trás do centro,
    // na direção oposta à câmera (com teste de profundidade, a peça fica na frente).
    const glow = new THREE.Sprite(
      keep(new THREE.SpriteMaterial({ map: glowOf(o.glow), depthWrite: false, transparent: true })),
    );
    glow.scale.set(8.5, 8.5, 1);
    const mid = new THREE.Vector3();
    const eye = new THREE.Vector3();
    glow.onBeforeRender = (_r, _s, cam) => {
      root.localToWorld(mid.set(0, center, 0));
      cam.getWorldPosition(eye);
      mid.add(mid.clone().sub(eye).normalize().multiplyScalar(3));
      glow.position.copy(root.worldToLocal(mid));
      glow.updateMatrixWorld();
    };
    root.add(glow);

    // Partículas: faíscas/poeira subindo devagar, na cor do metal.
    const pos = new Float32Array(PARTICLES * 3);
    const seed = new Float32Array(PARTICLES);
    const reset = (i: number, y: number) => {
      const a = Math.random() * Math.PI * 2;
      const r = 0.5 + Math.random() * 1.7;
      pos[i * 3] = Math.cos(a) * r;
      pos[i * 3 + 1] = y;
      pos[i * 3 + 2] = Math.sin(a) * r;
      seed[i] = Math.random();
    };
    for (let i = 0; i < PARTICLES; i++) reset(i, -0.3 + Math.random() * 3.9);
    const pgeo = keep(new THREE.BufferGeometry());
    pgeo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    const points = new THREE.Points(
      pgeo,
      keep(new THREE.PointsMaterial({ color: o.spark, map: dotTex, size: 0.07, opacity: 0.85, ...add })),
    );
    root.add(points);

    const shadowMat = keep(new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false }));
    const shadow = new THREE.Mesh(shadowGeo, shadowMat);
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = medal ? -0.2 : -0.46;
    root.add(shadow);

    const update = (dt: number, time: number, still: boolean, phase: number) => {
      const lift = still ? 0 : Math.sin(time * 1.15 + phase) * 0.07;
      spin.position.y = lift + (still ? 0 : 0.05);
      shadow.scale.setScalar(1 - lift * 0.8);
      shadowMat.opacity = 0.85 - lift * 1.5;
      if (still) return;
      for (let i = 0; i < PARTICLES; i++) {
        const k = i * 3;
        pos[k + 1]! += dt * (0.16 + seed[i]! * 0.26);
        pos[k]! += Math.sin(time * 0.9 + seed[i]! * 12) * dt * 0.06;
        if (pos[k + 1]! > 3.7) reset(i, -0.3);
      }
      pgeo.attributes.position!.needsUpdate = true;
    };
    return { root, spin, flat: !glb && !!(medal ? medalArt : place && !place.profile), update };
  };

  /**
   * Três luzes que acompanham a câmera (o estúdio fica sempre igual de onde se olha):
   * principal quente, contraluz fria nas bordas e preenchimento suave. Chame follow() a
   * cada quadro quando a câmera se mexe.
   */
  const light = (scene: T.Scene, cam: T.Camera) => {
    scene.environment = envMap;
    // Só para as peças do .glb que mantêm o material original (as de metal têm o próprio envMap).
    scene.environmentIntensity = 0.4;
    const rig = new THREE.Group();
    const key = new THREE.DirectionalLight(0xffdcae, 2.1);
    key.position.set(4, 6, 7);
    const rim = new THREE.DirectionalLight(0x9cc2ff, 3.4);
    rim.position.set(-6, 3.5, -6);
    const fill = new THREE.DirectionalLight(0xffffff, 0.45);
    fill.position.set(-5, 1, 5);
    rig.add(key, rim, fill);
    scene.add(rig);
    const follow = () => rig.quaternion.copy(cam.quaternion);
    follow();
    return follow;
  };

  return { make, light, dispose: () => disposables.forEach((d) => d.dispose()) };
}
