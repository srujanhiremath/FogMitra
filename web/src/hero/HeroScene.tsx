// The landing hero: a Yamuna Expressway morning in white fog, in real 3D.
// Story (loops, see timeline.ts): a car drives into a stalled car in the fog →
// impact, debris, hazards → the warning races back down the road with the camera
// riding along → our car, still at speed, brakes early → the fog lifts on the
// wreck → we stop well short → fog rolls in. Scrolling clears the fog further.
// Pauses when off screen or when the visitor presses pause.
import { useEffect, useMemo, useRef } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { heroClock, LOOP_S, phaseAt, carS, CRASH_S, STALL_S, S_WARN, S_STOP, T_IMPACT, T_PULSE, T_WARN, T_STOP, wreckAt, ease, lerp } from "./timeline";

const FOG = new THREE.Color("#eef0f1");
const ROAD_W = 11; // three lanes
const LANE = ROAD_W / 3;
const ROAD_LEN = 900;
const OPP_X = -ROAD_W - 3.2; // centre of the opposite carriageway

/* ---------- geometry built once ---------- */

function carGeometries() {
  // Side profile (x = length, front at +x; y = height), extruded across the width.
  const body = new THREE.Shape();
  body.moveTo(-2.25, 0.32);
  body.lineTo(2.2, 0.32);
  body.quadraticCurveTo(2.42, 0.36, 2.4, 0.62);
  body.lineTo(2.32, 0.82);
  body.quadraticCurveTo(1.9, 0.9, 1.25, 0.95);
  body.lineTo(-1.9, 1.0);
  body.quadraticCurveTo(-2.3, 0.98, -2.32, 0.78);
  body.lineTo(-2.3, 0.45);
  body.quadraticCurveTo(-2.3, 0.32, -2.25, 0.32);
  const bodyG = new THREE.ExtrudeGeometry(body, { depth: 1.62, bevelEnabled: true, bevelThickness: 0.1, bevelSize: 0.08, bevelSegments: 4, curveSegments: 10 });

  const cabin = new THREE.Shape();
  cabin.moveTo(1.22, 0.95);
  cabin.quadraticCurveTo(0.75, 1.32, 0.45, 1.44);
  cabin.lineTo(-1.05, 1.46);
  cabin.quadraticCurveTo(-1.55, 1.38, -1.88, 1.0);
  cabin.lineTo(1.22, 0.95);
  const cabinG = new THREE.ExtrudeGeometry(cabin, { depth: 1.32, bevelEnabled: true, bevelThickness: 0.1, bevelSize: 0.06, bevelSegments: 4, curveSegments: 10 });

  for (const [g, d] of [[bodyG, 1.62], [cabinG, 1.32]] as const) {
    g.translate(0, 0, -d / 2);
    g.rotateY(Math.PI / 2); // front (+x) → -z
    g.computeVertexNormals();
  }
  const wheelG = new THREE.CylinderGeometry(0.36, 0.36, 0.26, 24);
  wheelG.rotateZ(Math.PI / 2);
  const lampG = new THREE.BoxGeometry(0.46, 0.12, 0.06);
  const stripG = new THREE.BoxGeometry(1.3, 0.05, 0.05);
  return { bodyG, cabinG, wheelG, lampG, stripG };
}

function glowTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d")!;
  const r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  r.addColorStop(0, "rgba(255,255,255,1)");
  r.addColorStop(0.25, "rgba(255,255,255,.55)");
  r.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = r;
  g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/* ---------- a car ---------- */

interface CarProps {
  paint: string;
  position: [number, number, number];
  rotationY?: number;
  /** 0..1 brightness of the brake lights; read every frame */
  brake?: { current: number };
  /** hazard lights; a ref switches them on and off during the story */
  hazards?: boolean | { current: boolean };
  headlights?: boolean;
}

function Car({ paint, position, rotationY = 0, brake, hazards, headlights }: CarProps) {
  const geo = useGeo();
  const tail = useRef<THREE.MeshStandardMaterial>(null);
  const glowL = useRef<THREE.Sprite>(null);
  const glowR = useRef<THREE.Sprite>(null);
  const amberL = useRef<THREE.Sprite>(null);
  const amberR = useRef<THREE.Sprite>(null);
  const paintMat = useMemo(() => new THREE.MeshStandardMaterial({ color: paint, metalness: 0.35, roughness: 0.38 }), [paint]);

  useFrame(({ clock }) => {
    const b = brake?.current ?? 0.25;
    if (tail.current) tail.current.emissiveIntensity = 0.8 + b * 3.2;
    for (const s of [glowL.current, glowR.current]) if (s) { s.material.opacity = 0.18 + b * 0.62; s.scale.setScalar(1.1 + b * 1.4); }
    if (hazards) {
      const live = typeof hazards === "object" ? hazards.current : true;
      const on = live && Math.floor(clock.elapsedTime * 1.6) % 2 === 0;
      for (const s of [amberL.current, amberR.current]) if (s) s.material.opacity = on ? 0.95 : 0.06;
    }
  });

  return (
    <group position={position} rotation={[0, rotationY, 0]}>
      <mesh geometry={geo.bodyG} material={paintMat} castShadow />
      <mesh geometry={geo.cabinG} material={geo.glass} />
      {[[-0.86, 1.45], [0.86, 1.45], [-0.86, -1.5], [0.86, -1.5]].map(([x, z], i) => (
        <mesh key={i} geometry={geo.wheelG} material={geo.tyre} position={[x!, 0.36, z!]} />
      ))}
      {/* rear: lamps at +z */}
      <mesh geometry={geo.lampG} position={[-0.6, 0.78, 2.37]}><meshStandardMaterial ref={tail} color="#5a0b0b" emissive="#ff2a1f" emissiveIntensity={1} /></mesh>
      <mesh geometry={geo.lampG} position={[0.6, 0.78, 2.37]}><meshStandardMaterial color="#5a0b0b" emissive="#ff2a1f" emissiveIntensity={1} /></mesh>
      <mesh geometry={geo.stripG} position={[0, 0.66, 2.39]}><meshStandardMaterial color="#1a1c1f" /></mesh>
      <sprite ref={glowL} position={[-0.6, 0.78, 2.6]}><spriteMaterial map={geo.glow} color="#ff3b2f" transparent opacity={0.3} depthWrite={false} fog={false} /></sprite>
      <sprite ref={glowR} position={[0.6, 0.78, 2.6]}><spriteMaterial map={geo.glow} color="#ff3b2f" transparent opacity={0.3} depthWrite={false} fog={false} /></sprite>
      {hazards && <>
        <sprite ref={amberL} position={[-0.86, 0.8, 2.5]} scale={2.2}><spriteMaterial map={geo.glow} color="#ffa31a" transparent opacity={0.9} depthWrite={false} fog={false} /></sprite>
        <sprite ref={amberR} position={[0.86, 0.8, 2.5]} scale={2.2}><spriteMaterial map={geo.glow} color="#ffa31a" transparent opacity={0.9} depthWrite={false} fog={false} /></sprite>
      </>}
      {headlights && <>
        <sprite position={[-0.62, 0.72, -2.55]} scale={2.6}><spriteMaterial map={geo.glow} color="#fff6d8" transparent opacity={0.9} depthWrite={false} fog={false} /></sprite>
        <sprite position={[0.62, 0.72, -2.55]} scale={2.6}><spriteMaterial map={geo.glow} color="#fff6d8" transparent opacity={0.9} depthWrite={false} fog={false} /></sprite>
      </>}
    </group>
  );
}

let GEO: (ReturnType<typeof carGeometries> & { glass: THREE.Material; tyre: THREE.Material; glow: THREE.Texture }) | null = null;
function useGeo() {
  if (!GEO) GEO = { ...carGeometries(), glass: new THREE.MeshStandardMaterial({ color: "#1b2026", metalness: 0.6, roughness: 0.15 }), tyre: new THREE.MeshStandardMaterial({ color: "#16181b", roughness: 0.9 }), glow: glowTexture() };
  return GEO;
}

/* ---------- the road ---------- */

function Road() {
  const dashes = useRef<THREE.InstancedMesh>(null);
  const poles = useRef<THREE.InstancedMesh>(null);
  const arms = useRef<THREE.InstancedMesh>(null);
  const shrubs = useRef<THREE.InstancedMesh>(null);
  const N_DASH = 4 * Math.floor(ROAD_LEN / 12);
  const N_POLE = Math.floor(ROAD_LEN / 36);
  const N_SHRUB = Math.floor(ROAD_LEN / 2.2);

  useEffect(() => {
    const m = new THREE.Matrix4();
    let i = 0;
    for (const x of [-LANE / 2, LANE / 2, OPP_X - LANE / 2, OPP_X + LANE / 2]) for (let z = 40; z > -ROAD_LEN + 40; z -= 12) dashes.current!.setMatrixAt(i++, m.makeTranslation(x, 0.012, z));
    dashes.current!.count = i;
    i = 0;
    for (let z = 30; z > -ROAD_LEN + 40; z -= 36) {
      poles.current!.setMatrixAt(i, m.makeTranslation(ROAD_W / 2 + 1.6, 4, z));
      arms.current!.setMatrixAt(i, m.makeTranslation(ROAD_W / 2 + 0.4, 7.9, z));
      i++;
    }
    poles.current!.count = arms.current!.count = i;
    i = 0;
    const rnd = mulberry(7);
    for (let z = 40; z > -ROAD_LEN + 40; z -= 2.2) {
      const s = 0.5 + rnd() * 0.35;
      m.compose(new THREE.Vector3(-ROAD_W / 2 - 1.1 + (rnd() - 0.5) * 0.3, 0.42 + s * 0.3, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, rnd() * 3, 0)), new THREE.Vector3(s * 1.1, s * 0.75, s));
      shrubs.current!.setMatrixAt(i++, m);
    }
    shrubs.current!.count = i;
    for (const r of [dashes, poles, arms, shrubs]) r.current!.instanceMatrix.needsUpdate = true;
  }, []);

  const zc = -ROAD_LEN / 2 + 40;
  return (
    <group>
      <mesh rotation-x={-Math.PI / 2} position={[0, -0.02, -600]} receiveShadow>
        <planeGeometry args={[4000, 3200]} />
        <meshStandardMaterial color="#c3cab4" roughness={1} />
      </mesh>
      {/* gravel verges */}
      {[ROAD_W / 2 + 2.6, OPP_X - ROAD_W / 2 - 2.6].map((x) => (
        <mesh key={x} rotation-x={-Math.PI / 2} position={[x, -0.005, zc]}>
          <planeGeometry args={[4, ROAD_LEN]} />
          <meshStandardMaterial color="#b4b2a4" roughness={1} />
        </mesh>
      ))}
      {/* our carriageway */}
      <mesh rotation-x={-Math.PI / 2} position={[0, 0, zc]}>
        <planeGeometry args={[ROAD_W + 1.2, ROAD_LEN]} />
        <meshStandardMaterial color="#4a4e54" roughness={0.92} />
      </mesh>
      {/* opposite carriageway, beyond the median */}
      <mesh rotation-x={-Math.PI / 2} position={[OPP_X, 0, zc]}>
        <planeGeometry args={[ROAD_W + 1.2, ROAD_LEN]} />
        <meshStandardMaterial color="#4a4e54" roughness={0.92} />
      </mesh>
      {/* edge lines */}
      {[-ROAD_W / 2, ROAD_W / 2, OPP_X - ROAD_W / 2, OPP_X + ROAD_W / 2].map((x) => (
        <mesh key={x} rotation-x={-Math.PI / 2} position={[x, 0.011, zc]}>
          <planeGeometry args={[0.16, ROAD_LEN]} />
          <meshBasicMaterial color="#f1f1ec" />
        </mesh>
      ))}
      <instancedMesh ref={dashes} args={[undefined, undefined, N_DASH]}>
        <boxGeometry args={[0.14, 0.01, 4]} />
        <meshBasicMaterial color="#f1f1ec" />
      </instancedMesh>
      {/* median: kerb + shrubs */}
      <mesh position={[-ROAD_W / 2 - 1.1, 0.22, zc]}>
        <boxGeometry args={[1.6, 0.44, ROAD_LEN]} />
        <meshStandardMaterial color="#c9cbc4" roughness={0.9} />
      </mesh>
      <instancedMesh ref={shrubs} args={[undefined, undefined, N_SHRUB]}>
        <icosahedronGeometry args={[0.7, 1]} />
        <meshStandardMaterial color="#4f6b45" roughness={1} />
      </instancedMesh>
      {/* crash barriers on both outer verges */}
      {[ROAD_W / 2 + 0.9, OPP_X - ROAD_W / 2 - 0.9].map((x) => (
        <mesh key={x} position={[x, 0.62, zc]}>
          <boxGeometry args={[0.08, 0.32, ROAD_LEN]} />
          <meshStandardMaterial color="#b9bdc0" metalness={0.6} roughness={0.4} />
        </mesh>
      ))}
      <instancedMesh ref={poles} args={[undefined, undefined, N_POLE]}>
        <cylinderGeometry args={[0.09, 0.13, 8, 8]} />
        <meshStandardMaterial color="#8e9397" metalness={0.5} roughness={0.5} />
      </instancedMesh>
      <instancedMesh ref={arms} args={[undefined, undefined, N_POLE]}>
        <boxGeometry args={[2.6, 0.1, 0.24]} />
        <meshStandardMaterial color="#8e9397" metalness={0.5} roughness={0.5} />
      </instancedMesh>
    </group>
  );
}

/* ---------- the world around the road ---------- */

/** Distant things fade more slowly than the road (aerial perspective), so hills
 *  appear as the fog lifts. Scales the fog distance for one material. */
function farFog<M extends THREE.Material>(mat: M, k: number): M {
  mat.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace("#include <fog_fragment>", `#ifdef USE_FOG
      float fd = vFogDepth * ${k.toFixed(3)};
      float fogFactor = 1.0 - exp(- fogDensity * fogDensity * fd * fd);
      gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, fogFactor);
    #endif`);
  };
  mat.customProgramCacheKey = () => "far" + k;
  return mat;
}

function ridgeGeometry(width: number, depth: number, hMin: number, hMax: number, seed: number) {
  const g = new THREE.PlaneGeometry(width, depth, 220, 12);
  g.rotateX(-Math.PI / 2);
  const pos = g.attributes.position!;
  const rnd = mulberry(seed);
  const ph = [rnd() * 6, rnd() * 6, rnd() * 6, rnd() * 6];
  for (let i = 0; i < pos.count; i++) {
    const u = pos.getX(i) / width, v = pos.getZ(i) / depth;
    const n = Math.max(0.04, 0.5 + 0.3 * Math.sin(u * Math.PI * 3.2 + ph[0]!) + 0.17 * Math.sin(u * Math.PI * 7.7 + ph[1]!) + 0.09 * Math.sin(u * Math.PI * 19 + ph[2]!) + 0.04 * Math.sin(u * Math.PI * 41 + ph[3]!));
    const across = Math.pow(Math.max(0, Math.cos(v * Math.PI)), 0.7);
    pos.setY(i, (hMin + (hMax - hMin) * n) * across - 3);
  }
  g.computeVertexNormals();
  return g;
}

const RIDGES = [
  { z: -1080, w: 3400, d: 300, h: [95, 210], color: "#93a1ad", k: 0.16, seed: 3 },
  { z: -740, w: 2300, d: 220, h: [40, 105], color: "#7f9186", k: 0.23, seed: 5 },
  { z: -480, w: 1600, d: 150, h: [14, 48], color: "#6c8266", k: 0.33, seed: 9 },
];

function Hills() {
  const items = useMemo(() => RIDGES.map((r) => ({
    ...r,
    geo: ridgeGeometry(r.w, r.d, r.h[0]!, r.h[1]!, r.seed),
    mat: farFog(new THREE.MeshStandardMaterial({ color: r.color, roughness: 1, flatShading: true }), r.k),
  })), []);
  return <>{items.map((r) => <mesh key={r.z} geometry={r.geo} material={r.mat} position={[0, 0, r.z]} />)}</>;
}

/** A soft sky gradient behind everything: blue-grey overhead, fog at the horizon. */
function skyTexture() {
  const c = document.createElement("canvas");
  c.width = 4; c.height = 512;
  const g = c.getContext("2d")!;
  const l = g.createLinearGradient(0, 0, 0, 512);
  l.addColorStop(0, "#c9d7e3");
  l.addColorStop(0.35, "#dbe4eb");
  l.addColorStop(0.6, "#eef0f1");
  l.addColorStop(1, "#eef0f1");
  g.fillStyle = l; g.fillRect(0, 0, 4, 512);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** A soft, lumpy cloud for fog banks. */
function cloudTexture() {
  const c = document.createElement("canvas");
  c.width = 512; c.height = 192;
  const g = c.getContext("2d")!;
  const rnd = mulberry(21);
  for (let i = 0; i < 26; i++) {
    const x = 90 + rnd() * 332, y = 70 + rnd() * 60, r = 40 + rnd() * 60;
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, "rgba(255,255,255,.42)");
    gr.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = gr; g.fillRect(0, 0, 512, 192);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Fog banks drifting across the fields and the road; thicker while the fog is dense. */
function FogBanks({ scroll }: { scroll: { current: number } }) {
  const tex = useMemo(cloudTexture, []);
  const refs = useRef<Array<THREE.Sprite | null>>([]);
  const banks = useMemo(() => {
    const rnd = mulberry(33);
    return Array.from({ length: 30 }, (_, i) => {
      const d = 30 + Math.pow(rnd(), 0.8) * 420;
      const spread = 40 + d * 1.5;
      return { d, x0: (rnd() - 0.5) * spread, spread, y: 2 + rnd() * 5 + d * (i % 4 === 0 ? 0.09 : 0.025), w: 50 + d * 0.45 + rnd() * 40, v: (0.6 + rnd() * 1.4) * (rnd() < 0.5 ? -1 : 1), o: 0.45 + rnd() * 0.4 };
    });
  }, []);
  useFrame(({ camera, clock }) => {
    const dens = Math.min(1, Math.max(0, (phaseAt(heroClock.t).fog - 0.006) / 0.026));
    const vis = (0.32 + 0.68 * dens) * (1 - 0.55 * scroll.current);
    banks.forEach((b, i) => {
      const sp = refs.current[i];
      if (!sp) return;
      const half = b.spread / 2;
      const x = ((b.x0 + b.v * clock.elapsedTime + half) % b.spread + b.spread) % b.spread - half;
      sp.position.set(camera.position.x + x, b.y, camera.position.z - b.d);
      sp.material.opacity = b.o * vis;
    });
  });
  return (
    <>
      {banks.map((b, i) => (
        <sprite key={i} ref={(n) => { refs.current[i] = n; }} scale={[b.w, b.w * 0.3, 1]}>
          <spriteMaterial map={tex} color="#f6f7f7" transparent depthWrite={false} fog={false} />
        </sprite>
      ))}
    </>
  );
}

function Sun() {
  const geo = useGeo();
  const ref = useRef<THREE.Sprite>(null);
  useFrame(() => { ref.current!.material.opacity = 0.25 + 0.5 * Math.min(1, Math.max(0, 1 - (phaseAt(heroClock.t).fog - 0.008) / 0.025)); });
  return <sprite ref={ref} position={[-420, 210, -1500]} scale={620}><spriteMaterial map={geo.glow} color="#fff1d6" transparent depthWrite={false} fog={false} /></sprite>;
}

const FIELD_COLORS = ["#d6c35c", "#c9bb55", "#93a96b", "#a6b679", "#b9c48d", "#c4b38f", "#8ea064"];

/** Fields, tree lines and the far verge. */
function Countryside() {
  const fields = useRef<THREE.InstancedMesh>(null);
  const trunks = useRef<THREE.InstancedMesh>(null);
  const crowns = useRef<THREE.InstancedMesh>(null);
  const N_FIELD = 140, N_TREE = 520;
  useEffect(() => {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), sc = new THREE.Vector3(), col = new THREE.Color();
    const rnd = mulberry(17);
    let i = 0;
    for (const side of [1, -1]) {
      const x0 = side > 0 ? ROAD_W / 2 + 22 : OPP_X - ROAD_W / 2 - 22;
      for (let z = 30; z > -760 && i < N_FIELD; z -= 62) {
        for (let k = 0; k < 4 && i < N_FIELD; k++) {
          const w = 36 + rnd() * 26, l = 44 + rnd() * 22;
          p.set(x0 + side * (k * 58 + w / 2 + rnd() * 6), 0.06, z - rnd() * 8);
          q.setFromEuler(e.set(-Math.PI / 2, 0, (rnd() - 0.5) * 0.06));
          m.compose(p, q, sc.set(w, l, 1));
          fields.current!.setMatrixAt(i, m);
          fields.current!.setColorAt(i, col.set(FIELD_COLORS[Math.floor(rnd() * FIELD_COLORS.length)]!));
          i++;
        }
      }
    }
    fields.current!.count = i;
    i = 0;
    for (const [x, jitter] of [[ROAD_W / 2 + 12, 3], [ROAD_W / 2 + 19, 5], [OPP_X - ROAD_W / 2 - 6, 3], [OPP_X - ROAD_W / 2 - 13, 4]] as const) {
      for (let z = 36; z > -800 && i < N_TREE; z -= 5.5 + rnd() * 5) {
        const h = 3 + rnd() * 2.4, cw = 2 + rnd() * 1.6, ch = 3.4 + rnd() * 2.6;
        const tx = x + (rnd() - 0.5) * jitter;
        m.compose(p.set(tx, h / 2, z), q.identity(), sc.set(1, h, 1));
        trunks.current!.setMatrixAt(i, m);
        q.setFromEuler(e.set(0, rnd() * 3, 0));
        m.compose(p.set(tx, h + ch * 0.35, z), q, sc.set(cw, ch, cw));
        crowns.current!.setMatrixAt(i, m);
        crowns.current!.setColorAt(i, col.set(["#5f7a55", "#6d8660", "#56704e", "#7b8f63", "#647f5a"][Math.floor(rnd() * 5)]!));
        i++;
      }
    }
    trunks.current!.count = crowns.current!.count = i;
    for (const r of [fields, trunks, crowns]) { r.current!.instanceMatrix.needsUpdate = true; if (r.current!.instanceColor) r.current!.instanceColor.needsUpdate = true; }
  }, []);
  return (
    <>
      <instancedMesh ref={fields} args={[undefined, undefined, N_FIELD]}>
        <planeGeometry args={[1, 1]} />
        <meshStandardMaterial roughness={1} />
      </instancedMesh>
      <instancedMesh ref={trunks} args={[undefined, undefined, N_TREE]}>
        <cylinderGeometry args={[0.12, 0.2, 1, 6]} />
        <meshStandardMaterial color="#6b5d50" roughness={1} />
      </instancedMesh>
      <instancedMesh ref={crowns} args={[undefined, undefined, N_TREE]}>
        <icosahedronGeometry args={[0.5, 2]} />
        <meshStandardMaterial roughness={1} />
      </instancedMesh>
    </>
  );
}

/** An overhead expressway sign beyond the crash. */
function Gantry({ s }: { s: number }) {
  const tex = useMemo(() => {
    const c = document.createElement("canvas");
    c.width = 1024; c.height = 360;
    const g = c.getContext("2d")!;
    g.fillStyle = "#0e6b3b"; g.fillRect(0, 0, 1024, 360);
    g.strokeStyle = "#f4f4ee"; g.lineWidth = 10; g.strokeRect(14, 14, 996, 332);
    g.fillStyle = "#f4f4ee";
    g.font = "600 92px Inter, Arial, sans-serif";
    g.textBaseline = "middle";
    g.fillText("Agra", 70, 120); g.fillText("Mathura", 70, 250);
    g.textAlign = "right";
    g.fillText("120", 950, 120); g.fillText("58", 950, 250);
    g.font = "600 48px Inter, Arial, sans-serif";
    g.fillText("km", 950, 50);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
  }, []);
  const steel = "#8e9397";
  return (
    <group position={[0, 0, -s]}>
      {[-ROAD_W / 2 - 1.2, ROAD_W / 2 + 1.2].map((x) => (
        <mesh key={x} position={[x, 3.9, 0]}><boxGeometry args={[0.36, 7.8, 0.36]} /><meshStandardMaterial color={steel} metalness={0.5} roughness={0.5} /></mesh>
      ))}
      <mesh position={[0, 7.6, 0]}><boxGeometry args={[ROAD_W + 2.8, 0.34, 0.34]} /><meshStandardMaterial color={steel} metalness={0.5} roughness={0.5} /></mesh>
      <mesh position={[LANE * 0.55, 7.7, 0.24]}><planeGeometry args={[6.4, 2.25]} /><meshBasicMaterial map={tex} toneMapped={false} /></mesh>
    </group>
  );
}

/** Oncoming traffic on the far carriageway: headlights on, never warned. */
const ONCOMING = [
  { lane: 0, v: 31, off: 0, paint: "#9aa0a6" },
  { lane: 1, v: 26, off: 60, paint: "#e9ecee" },
  { lane: 2, v: 22, off: 140, paint: "#3d4f6b", truck: true },
  { lane: 0, v: 33, off: 200, paint: "#7b1e24" },
  { lane: 1, v: 28, off: 250, paint: "#2c2f34" },
  { lane: 2, v: 21, off: 300, paint: "#d9d4c7", truck: true },
  { lane: 0, v: 30, off: 110, paint: "#c4c8cc" },
  { lane: 1, v: 27, off: 175, paint: "#5d6b4a" },
];
const LOOP_M = 380;
const ONCOMING_POS = ONCOMING.map(() => new THREE.Vector3());

function Truck({ paint }: { paint: string }) {
  const geo = useGeo();
  return (
    <group>
      <mesh position={[0, 2.05, 1.6]}><boxGeometry args={[2.5, 3, 8.6]} /><meshStandardMaterial color={paint} roughness={0.6} /></mesh>
      <mesh position={[0, 1.55, -3.7]}><boxGeometry args={[2.4, 2.4, 1.9]} /><meshStandardMaterial color="#e8e6df" roughness={0.5} /></mesh>
      <mesh position={[0, 1.95, -4.66]}><boxGeometry args={[2.1, 0.9, 0.04]} /><meshStandardMaterial color="#1b2026" metalness={0.6} roughness={0.15} /></mesh>
      {[[-1.05, -3.6], [1.05, -3.6], [-1.05, 2.4], [1.05, 2.4], [-1.05, 4.6], [1.05, 4.6]].map(([x, z], i) => (
        <mesh key={i} geometry={geo.wheelG} material={geo.tyre} position={[x!, 0.5, z!]} scale={1.35} />
      ))}
      {[-0.8, 0.8].map((x) => (
        <sprite key={x} position={[x, 0.9, -4.85]} scale={3}><spriteMaterial map={geo.glow} color="#fff6d8" transparent opacity={0.9} depthWrite={false} fog={false} /></sprite>
      ))}
    </group>
  );
}

function Traffic() {
  const refs = useRef<Array<THREE.Group | null>>([]);
  useFrame(({ camera }) => {
    const t = heroClock.t;
    ONCOMING.forEach((c, i) => {
      const g = refs.current[i];
      if (!g) return;
      const z = camera.position.z - 330 + ((t * c.v + c.off) % LOOP_M);
      g.position.set(OPP_X + (c.lane - 1) * LANE, 0, z);
      ONCOMING_POS[i]!.copy(g.position);
    });
  });
  return (
    <>
      {ONCOMING.map((c, i) => (
        <group key={i} ref={(n) => { refs.current[i] = n; }} rotation-y={Math.PI}>
          {c.truck ? <Truck paint={c.paint} /> : <Car paint={c.paint} position={[0, 0, 0]} headlights />}
        </group>
      ))}
    </>
  );
}

/* ---------- road markings: where we braked, where we stopped ---------- */

function Marks() {
  const strip = useRef<THREE.Mesh>(null);
  const stripMat = useRef<THREE.MeshBasicMaterial>(null);
  const stop = useRef<THREE.Mesh>(null);
  const stopMat = useRef<THREE.MeshBasicMaterial>(null);
  useFrame(() => {
    const t = heroClock.t;
    const fade = t < T_WARN ? 0 : t > LOOP_S - 2.4 ? Math.max(0, (LOOP_S - t) / 2.4) : 1;
    const s = carS(t);
    const len = Math.max(0.01, s - S_WARN);
    strip.current!.visible = fade > 0;
    strip.current!.scale.set(1, len, 1);
    strip.current!.position.set(LANE, 0.025, -(S_WARN + len / 2));
    stripMat.current!.opacity = 0.42 * fade;
    const k = t < T_STOP ? 0 : Math.min(1, (t - T_STOP) / 0.6) * fade;
    stop.current!.visible = k > 0;
    stopMat.current!.opacity = k;
  });
  return (
    <>
      <mesh ref={strip} rotation-x={-Math.PI / 2} visible={false}>
        <planeGeometry args={[LANE - 0.5, 1]} />
        <meshBasicMaterial ref={stripMat} color="#ff7a2e" transparent depthWrite={false} />
      </mesh>
      <mesh ref={stop} rotation-x={-Math.PI / 2} position={[LANE, 0.03, -(S_STOP + 3)]} visible={false}>
        <planeGeometry args={[LANE - 0.3, 0.45]} />
        <meshBasicMaterial ref={stopMat} color="#ffffff" transparent depthWrite={false} />
      </mesh>
    </>
  );
}

/** Pins HTML callouts to points in the scene, each shown during its part of the story. */
function Tags({ tags }: { tags: { current: Array<HTMLDivElement | null> } }) {
  const { camera, size, gl } = useThree();
  const v = useMemo(() => new THREE.Vector3(), []);
  // the lowest point of the headline, text and buttons, in canvas pixels:
  // labels never sit above it, so they can't mix with the page's own text
  const floor = useRef({ y: 0, n: 0 });
  useFrame(() => {
    if (floor.current.n-- <= 0) {
      const copy = document.querySelector(".hero-copy .fine") ?? document.querySelector(".hero-copy");
      const top = gl.domElement.getBoundingClientRect().top;
      floor.current = { y: copy ? copy.getBoundingClientRect().bottom - top + 14 : 0, n: 30 };
    }
    const t = heroClock.t;
    const ph = phaseAt(t);
    const w = wreckAt(t);
    const s = carS(t);
    const on = (a: number, b: number) => t >= a && t < b;
    camera.updateMatrixWorld();
    // pick an oncoming car that is in view, ahead of the camera
    const cz = camera.position.z;
    const opp = ONCOMING_POS.find((p) => p.z < cz - 30 && p.z > cz - 110);
    const pz = ph.pulse == null ? -s : -(CRASH_S + (s - CRASH_S) * ph.pulse);
    const spots: Array<[boolean, number, number, number]> = [
      [on(T_IMPACT + 0.3, T_PULSE + 0.5), (w.a.x + w.b.x) / 2, 2.6, -(w.a.s + w.b.s) / 2],
      [on(T_PULSE + 0.15, T_WARN), LANE * 0.5, 2.4, pz],
      [!!opp && on(T_WARN + 0.4, LOOP_S - 2.6), opp?.x ?? 0, 3, opp?.z ?? 0],
      [on(T_STOP + 0.3, LOOP_S - 2.4), LANE, 2.5, -s],
    ];
    spots.forEach(([show, x, y, z], i) => {
      const el = tags.current[i];
      if (!el) return;
      v.set(x, y, z).project(camera);
      const vis = show && v.z < 1 && Math.abs(v.x) < 0.95 && v.y < 0.9 && v.y > -0.95;
      el.classList.toggle("is-on", vis);
      if (!vis) return;
      const ax = (v.x + 1) / 2 * size.width, ay = (1 - v.y) / 2 * size.height;
      // room above the object for the label? otherwise hang it below the page text, pointing up
      const below = ay - 56 < floor.current.y;
      el.classList.toggle("is-below", below);
      el.style.setProperty("--drop", `${Math.max(18, Math.min(150, floor.current.y - ay)).toFixed(0)}px`);
      el.style.transform = `translate3d(${ax.toFixed(1)}px, ${ay.toFixed(1)}px, 0)`;
    });
  });
  return null;
}

/* ---------- the warning pulse travelling back to us ---------- */

function Pulse() {
  const ring = useRef<THREE.Mesh>(null);
  const mat = useRef<THREE.MeshBasicMaterial>(null);
  const head = useRef<THREE.Sprite>(null);
  const trail = useRef<THREE.Mesh>(null);
  const trailMat = useRef<THREE.MeshBasicMaterial>(null);
  const geo = useGeo();
  useFrame(() => {
    const t = heroClock.t;
    const ph = phaseAt(t);
    const r = ring.current!, m = mat.current!, h = head.current!, tr = trail.current!;
    // the trail lingers a moment after the warning lands
    const fade = t >= T_PULSE && t < T_WARN + 1.2 ? (ph.pulse == null ? 1 - (t - T_WARN) / 1.2 : 1) : 0;
    if (fade <= 0) { r.visible = h.visible = tr.visible = false; return; }
    const p = ph.pulse ?? 1;
    const z = -(CRASH_S + (carS(t) - CRASH_S) * p);
    r.visible = h.visible = ph.pulse != null;
    tr.visible = true;
    r.position.set(LANE * 0.5, 0.06, z);
    const k = 1.4 + p * 0.5;
    r.scale.set(k, k, k);
    m.opacity = 0.9 * Math.sin(Math.PI * Math.min(1, p * 1.05));
    h.position.set(LANE * 0.5, 1.2, z);
    h.scale.setScalar(16);
    // a glowing ribbon on the road from the wreck back to the warning's head
    const len = Math.max(0.01, Math.abs(z + CRASH_S));
    tr.scale.set(1, len, 1);
    tr.position.set(LANE * 0.5, 0.03, -CRASH_S + len / 2);
    trailMat.current!.opacity = 0.42 * fade;
  });
  return (
    <>
      <mesh ref={ring} rotation-x={-Math.PI / 2} visible={false}>
        <ringGeometry args={[4.6, 5.8, 64, 1, Math.PI * 0.05, Math.PI * 0.9]} />
        <meshBasicMaterial ref={mat} color="#e8590c" transparent depthWrite={false} side={THREE.DoubleSide} fog={false} />
      </mesh>
      <sprite ref={head} visible={false}><spriteMaterial map={geo.glow} color="#ff6a1f" transparent opacity={0.95} depthWrite={false} depthTest={false} fog={false} /></sprite>
      <mesh ref={trail} rotation-x={-Math.PI / 2} visible={false}>
        <planeGeometry args={[ROAD_W - 1, 1]} />
        <meshBasicMaterial ref={trailMat} color="#ff7a2e" transparent depthWrite={false} fog={false} />
      </mesh>
    </>
  );
}

/* ---------- the impact: flash and debris ---------- */

const IMPACT_POS = new THREE.Vector3((11 / 3) * 0.78, 0.9, -(STALL_S - 2.3));
const N_DEBRIS = 28;

function Impact() {
  const flash = useRef<THREE.Sprite>(null);
  const flash2 = useRef<THREE.Sprite>(null);
  const debris = useRef<THREE.InstancedMesh>(null);
  const geo = useGeo();
  const parts = useMemo(() => {
    const rnd = mulberry(11);
    return Array.from({ length: N_DEBRIS }, () => ({
      v: new THREE.Vector3((rnd() - 0.3) * 9, 2 + rnd() * 5, -(2 + rnd() * 9)),
      spin: new THREE.Vector3(rnd() * 9, rnd() * 9, rnd() * 9),
      size: 0.14 + rnd() * 0.28,
    }));
  }, []);
  const m = useMemo(() => new THREE.Matrix4(), []);
  const q = useMemo(() => new THREE.Quaternion(), []);
  const e = useMemo(() => new THREE.Euler(), []);
  const p = useMemo(() => new THREE.Vector3(), []);
  const sc = useMemo(() => new THREE.Vector3(), []);

  useFrame(() => {
    const imp = heroClock.t - T_IMPACT;
    const f = flash.current!, f2 = flash2.current!;
    const on = imp >= 0 && imp < 0.55;
    f.visible = f2.visible = on;
    if (on) {
      const k = imp / 0.55;
      f.material.opacity = 1 - k; f.scale.setScalar(5 + k * 26);
      f2.material.opacity = 0.9 * (1 - k); f2.scale.setScalar(3 + k * 12);
    }
    parts.forEach((d, i) => {
      if (imp < 0) { m.makeScale(0, 0, 0); debris.current!.setMatrixAt(i, m); return; }
      const tt = Math.min(imp, 1.6);
      p.copy(IMPACT_POS).addScaledVector(d.v, tt);
      p.y = Math.max(0.04, IMPACT_POS.y + d.v.y * tt - 9.8 * tt * tt * 0.5);
      const roll = p.y <= 0.05 ? 0.2 : tt; // stop spinning once on the road
      e.set(d.spin.x * roll, d.spin.y * roll, d.spin.z * roll);
      q.setFromEuler(e);
      m.compose(p, q, sc.setScalar(d.size));
      debris.current!.setMatrixAt(i, m);
    });
    debris.current!.instanceMatrix.needsUpdate = true;
  });

  return (
    <>
      <sprite ref={flash} position={IMPACT_POS} visible={false}><spriteMaterial map={geo.glow} color="#fff4e2" transparent depthWrite={false} depthTest={false} fog={false} /></sprite>
      <sprite ref={flash2} position={IMPACT_POS} visible={false}><spriteMaterial map={geo.glow} color="#ff7a2e" transparent depthWrite={false} depthTest={false} fog={false} /></sprite>
      <instancedMesh ref={debris} args={[undefined, undefined, N_DEBRIS]}>
        <boxGeometry args={[1, 0.35, 0.7]} />
        <meshStandardMaterial color="#5b6168" metalness={0.4} roughness={0.4} />
      </instancedMesh>
    </>
  );
}

/* ---------- camera, fog and the cars ---------- */

const V = THREE.Vector3;

/** Act 1 camera: chasing the car that crashes, then holding on the wreck. */
function act1(t: number, pos: THREE.Vector3, look: THREE.Vector3) {
  const w = wreckAt(Math.min(t, T_IMPACT));
  const k = ease((t - T_IMPACT) / 1.6);
  pos.set(w.b.x + 2.2 - k * 4.2, 2.3 + k * 1.6, -w.b.s + 8.5 + k * 3);
  look.set(lerp(LANE * 0.75, LANE * 0.6, k), lerp(1.3, 0.7, k), lerp(-w.b.s - 30, -(CRASH_S + 7), k));
}

/** Act 3 camera: behind and above our car. */
function act3(s: number, settle: number, pos: THREE.Vector3, look: THREE.Vector3) {
  pos.set(LANE * 0.45, 3.7 - settle * 0.4, -s + (15 - settle * 3));
  look.set(LANE * 0.2, 8.6, -s - 75);
}

function Director({ scroll }: { scroll: { current: number } }) {
  const { camera, scene } = useThree();
  const us = useRef<THREE.Group>(null);
  const carA = useRef<THREE.Group>(null);
  const carB = useRef<THREE.Group>(null);
  const brake = useRef(0.25);
  const wreckHaz = useRef(false);
  const v = useMemo(() => ({ p1: new V(), l1: new V(), p3: new V(), l3: new V(), look: new V(), pulse: new V() }), []);
  const reduce = useMemo(() => matchMedia("(prefers-reduced-motion: reduce)").matches, []);
  // ?heroT=6 freezes the story at 6 s (for screenshots and checks)
  const frozen = useMemo(() => { const x = new URLSearchParams(location.search).get("heroT"); return x == null ? null : +x; }, []);

  const size = useThree((st) => st.size);
  const gl = useThree((st) => st.gl);
  useEffect(() => { scene.fog = new THREE.FogExp2(FOG, 0.03); scene.background = skyTexture(); }, [scene]);
  // The canvas fills the whole hero; keep the road framed in its lower 70% and show sky above.
  useEffect(() => {
    const cam = camera as THREE.PerspectiveCamera & { manual?: boolean };
    cam.manual = true;
    // On phones the text fills the top of the hero: frame the road below it.
    let lift = 0.3;
    if (size.width < 900) {
      const copy = document.querySelector(".hero-copy .fine") ?? document.querySelector(".hero-copy");
      const top = gl.domElement.getBoundingClientRect().top;
      if (copy) lift = Math.min(0.6, Math.max(0.3, (copy.getBoundingClientRect().bottom - top) / size.height - 0.1));
    }
    const fullH = size.height * (1 - lift);
    cam.aspect = size.width / fullH;
    cam.setViewOffset(size.width, fullH, 0, -size.height * lift, size.width, size.height);
    cam.updateProjectionMatrix();
  }, [camera, size, gl]);

  useFrame((_, dt) => {
    // real time, so the story keeps its pace even on a slow phone
    if (frozen != null) heroClock.t = frozen;
    else if (reduce) heroClock.t = T_STOP + 1;
    else if (!heroClock.paused) heroClock.t = (heroClock.t + Math.min(dt, 0.25)) % LOOP_S;
    const t = heroClock.t;
    const ph = phaseAt(t);
    const s = carS(t);

    // the crash cars
    const w = wreckAt(t);
    carA.current!.position.set(w.a.x, 0, -w.a.s); carA.current!.rotation.y = w.a.rot;
    carB.current!.position.set(w.b.x, 0, -w.b.s); carB.current!.rotation.y = w.b.rot;
    wreckHaz.current = w.impact != null && w.impact > 0.7;

    // our car
    us.current!.position.set(LANE, 0, -s);
    brake.current = ph.braking ? 1 : 0.25;

    // camera: act 1 → flight with the warning → act 3
    act3(s, ph.settle, v.p3, v.l3);
    const T_LAND = T_WARN + 0.6;
    if (t < T_PULSE) {
      act1(t, v.p1, v.l1);
      camera.position.copy(v.p1); v.look.copy(v.l1);
      if (w.impact != null && w.impact < 0.8) {        // impact shake
        const a = 0.32 * Math.exp(-w.impact * 5);
        camera.position.x += Math.sin(w.impact * 90) * a;
        camera.position.y += Math.cos(w.impact * 77) * a * 0.7;
      }
    } else if (t < T_LAND) {
      // ride ahead of the warning: it races toward us along a glowing road, the wreck behind it
      act1(T_PULSE, v.p1, v.l1);
      const u = (t - T_PULSE) / (T_LAND - T_PULSE);
      const pz = ph.pulse == null ? -s : -(CRASH_S + (s - CRASH_S) * ph.pulse);
      v.pulse.set(LANE * 0.4, 7.5, pz + 26);            // the ride position
      v.look.set(LANE * 0.4, 0, pz - 38);                // looking back at the head and the wreck
      const e1 = ease(u / 0.3), e2 = ease((u - 0.72) / 0.28);
      camera.position.lerpVectors(v.p1, v.pulse, e1).lerp(v.p3, e2);
      v.l1.lerp(v.look, e1).lerp(v.l3, e2);
      v.look.copy(v.l1);
    } else {
      camera.position.copy(v.p3); v.look.copy(v.l3);
    }
    camera.lookAt(v.look);

    // fog; scrolling clears it further
    (scene.fog as THREE.FogExp2).density = ph.fog * (1 - 0.72 * scroll.current);
  });

  return (
    <>
      <group ref={us}><Car paint="#2b3a55" position={[0, 0, 0]} brake={brake} /></group>
      {/* A: stalled in the lane, dark. B: drives into it. */}
      <group ref={carA}><Car paint="#cfd3d6" position={[0, 0, 0]} hazards={wreckHaz} brake={{ current: 0.15 }} /></group>
      <group ref={carB}><Car paint="#8a1f1f" position={[0, 0, 0]} hazards={wreckHaz} /></group>
      <Impact />
      <Pulse />
      <Traffic />
      <Marks />
      <FogBanks scroll={scroll} />
    </>
  );
}

export default function HeroScene({ scroll, active, tags, onReady }: { scroll: { current: number }; active: boolean; tags: { current: Array<HTMLDivElement | null> }; onReady: () => void }) {
  return (
    <Canvas
      className="hero-canvas"
      frameloop={active ? "always" : "never"}
      dpr={[1, 1.5]}
      gl={{ antialias: true, powerPreference: "high-performance" }}
      camera={{ fov: 38, near: 0.5, far: 2600, position: [2, 3.7, 15] }}
      onCreated={({ gl }) => { gl.toneMapping = THREE.ACESFilmicToneMapping; gl.toneMappingExposure = 1.05; requestAnimationFrame(() => requestAnimationFrame(onReady)); }}
      aria-hidden="true"
    >
      <hemisphereLight args={["#ffffff", "#b9bcb4", 1.5]} />
      <directionalLight position={[-30, 40, -20]} intensity={1.6} color="#fff7ea" />
      <directionalLight position={[20, 10, 30]} intensity={0.5} color="#dfe8ff" />
      <Sun />
      <Hills />
      <Road />
      <Countryside />
      <Gantry s={CRASH_S + 85} />
      <Director scroll={scroll} />
      <Tags tags={tags} />
    </Canvas>
  );
}

function mulberry(a: number) {
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
