import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { PartId } from "@/lib/bus";
import { makeCanvas, type Ctx } from "./canvas";
import { clamp, damp, lerp, rng, smooth } from "./math";
import { weather } from "./surface";
import { roundedShape } from "./console";

export const BOARD_W = 11.8;
export const BOARD_H = 5.4;
/** The plated hole the camera falls through at the end of the tour. */
export const VIA = { x: 5.15, y: -1.95, r: 0.36 };

type V2 = [number, number];
type MatName = "epoxy" | "metal" | "gold" | "copper" | "white" | "sleeve" | "tan" | "green" | "steel" | "soil" | "lid";

/** Where each part stands. The tour runs left to right. */
export const PARTS: Record<PartId, V2> = {
  deck: [-4.55, 0.35],
  fan: [-2.65, 0.3],
  plant: [-0.8, 0.35],
  bridge: [1.05, 0.35],
  coil: [2.85, 0.3],
  adder: [4.55, 0.35],
};

const KEEPOUT: [number, number, number, number][] = [
  [-4.55, 0.35, 1.35, 1.95],
  [-2.65, 0.3, 1.45, 1.3],
  [-0.8, 0.35, 1.0, 1.0],
  [1.05, 0.35, 1.5, 1.5],
  [2.85, 0.3, 1.0, 2.5],
  [4.55, 0.35, 1.5, 1.7],
  [VIA.x, VIA.y, 1.0, 1.0],
  [-5.2, 2.05, 0.8, 0.8],
  [5.2, 2.05, 0.8, 0.8],
  [-5.2, -2.0, 0.8, 0.8],
];

class Kit {
  private parts = new Map<MatName, THREE.BufferGeometry[]>();

  add(mat: MatName, geo: THREE.BufferGeometry, x = 0, y = 0, z = 0, rot?: [number, number, number]) {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    for (const name of Object.keys(g.attributes)) if (name !== "position" && name !== "normal") g.deleteAttribute(name);
    if (rot) g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...rot)));
    g.translate(x, y, z);
    if (!this.parts.has(mat)) this.parts.set(mat, []);
    this.parts.get(mat)!.push(g);
    return this;
  }

  build(materials: Record<MatName, THREE.Material>, into: THREE.Object3D) {
    this.parts.forEach((list, name) => {
      const mesh = new THREE.Mesh(mergeGeometries(list), materials[name]);
      mesh.castShadow = mesh.receiveShadow = true;
      into.add(mesh);
    });
  }
}

const box = (w: number, h: number, d: number, r = 0.02) => new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2.01, h / 2.01, d / 2.01));
const cyl = (r: number, h: number, seg = 28) => new THREE.CylinderGeometry(r, r, h, seg).rotateX(Math.PI / 2) as THREE.BufferGeometry;

/* ---------------------------------------------------------------- routing */

/** Offset a polyline sideways, mitring the corners, so a bus bends like a bus. */
function offset(path: V2[], d: number): V2[] {
  return path.map((p, i) => {
    const a = path[Math.max(0, i - 1)];
    const b = path[Math.min(path.length - 1, i + 1)];
    const inX = i ? p[0] - a[0] : b[0] - p[0];
    const inY = i ? p[1] - a[1] : b[1] - p[1];
    const outX = i < path.length - 1 ? b[0] - p[0] : inX;
    const outY = i < path.length - 1 ? b[1] - p[1] : inY;
    const l1 = Math.hypot(inX, inY) || 1;
    const l2 = Math.hypot(outX, outY) || 1;
    const n1: V2 = [-inY / l1, inX / l1];
    const n2: V2 = [-outY / l2, outX / l2];
    // Clamped, so a hairpin turn cannot throw a spike across the board
    const k = Math.max(0.55, 1 + n1[0] * n2[0] + n1[1] * n2[1]);
    return [p[0] + ((n1[0] + n2[0]) * d) / k, p[1] + ((n1[1] + n2[1]) * d) / k];
  });
}

function ribbon(path: V2[], width: number, z: number, seed: number, out: { pos: number[]; len: number[] }) {
  const l = offset(path, width / 2);
  const r = offset(path, -width / 2);
  let dist = 0;
  for (let i = 0; i < path.length - 1; i++) {
    const step = Math.hypot(path[i + 1][0] - path[i][0], path[i + 1][1] - path[i][1]);
    const quad = [r[i], r[i + 1], l[i + 1], r[i], l[i + 1], l[i]];
    const at = [dist, dist + step, dist + step, dist, dist + step, dist];
    quad.forEach((p, j) => {
      out.pos.push(p[0], p[1], z);
      out.len.push(at[j], seed);
    });
    dist += step;
  }
}

function ring(x: number, y: number, r0: number, r1: number, z: number, out: { pos: number[]; len: number[] }) {
  const n = r1 > 0.1 ? 96 : 18;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const b = ((i + 1) / n) * Math.PI * 2;
    const p = (t: number, r: number) => [x + Math.cos(t) * r, y + Math.sin(t) * r];
    for (const q of [p(a, r0), p(a, r1), p(b, r1), p(a, r0), p(b, r1), p(b, r0)]) {
      out.pos.push(q[0], q[1], z);
      out.len.push(0, -1);
    }
  }
}

/** Random-walk autorouter: 45 degree bends, real clearance, ends in vias. */
function routeBoard(density: number) {
  const random = rng(20);
  const cell = 0.05;
  const gw = Math.ceil(BOARD_W / cell);
  const gh = Math.ceil(BOARD_H / cell);
  const taken = new Uint8Array(gw * gh);
  const at = (x: number, y: number) => {
    const i = Math.floor((x + BOARD_W / 2) / cell);
    const j = Math.floor((y + BOARD_H / 2) / cell);
    return i < 3 || j < 3 || i >= gw - 3 || j >= gh - 3 ? -1 : j * gw + i;
  };
  for (const [x, y, w, h] of KEEPOUT) {
    for (let u = x - w / 2; u <= x + w / 2; u += cell) {
      for (let v = y - h / 2; v <= y + h / 2; v += cell) {
        const i = at(u, v);
        if (i >= 0) taken[i] = 1;
      }
    }
  }
  const free = (x: number, y: number, r: number, own: Set<number>) => {
    for (let u = -r; u <= r + 1e-6; u += cell) {
      for (let v = -r; v <= r + 1e-6; v += cell) {
        const i = at(x + u, y + v);
        if (i < 0 || (taken[i] && !own.has(i))) return false;
      }
    }
    return true;
  };

  const traces = { pos: [] as number[], len: [] as number[] };
  const buried: V2[][] = [];
  const bare: V2[][] = [];
  const spots: V2[] = [];
  const LANE = 0.072;
  for (let n = 0; n < density; n++) {
    const lanes = random() < 0.35 ? 1 : 2 + Math.floor(random() * 5);
    const reach = (lanes * LANE) / 2 + 0.045;
    let x = (random() - 0.5) * BOARD_W;
    let y = (random() - 0.5) * BOARD_H;
    // Most buses leave from a part
    if (random() < 0.6) {
      const k = KEEPOUT[Math.floor(random() * 6)];
      const side = random() < 0.5 ? -1 : 1;
      if (random() < 0.5) {
        x = k[0] + side * (k[2] / 2 + reach + 0.05);
        y = k[1] + (random() - 0.5) * k[3] * 0.7;
      } else {
        x = k[0] + (random() - 0.5) * k[2] * 0.7;
        y = k[1] + side * (k[3] / 2 + reach + 0.05);
      }
    }
    let dir = Math.floor(random() * 8);
    let heading = dir;
    const own = new Set<number>();
    if (!free(x, y, reach, own)) continue;
    const path: V2[] = [[x, y]];
    const cells: number[] = [];
    let total = 0;
    for (let seg = 0; seg < 9; seg++) {
      const want = 0.35 + random() * 1.9;
      const a = (dir * Math.PI) / 4;
      let went = 0;
      while (went < want) {
        const nx = x + Math.cos(a) * cell;
        const ny = y + Math.sin(a) * cell;
        if (!free(nx, ny, reach, own)) break;
        x = nx;
        y = ny;
        went += cell;
        for (let u = -reach; u <= reach; u += cell) {
          for (let v = -reach; v <= reach; v += cell) {
            const i = at(x + u, y + v);
            if (i >= 0) {
              own.add(i);
              cells.push(i);
            }
          }
        }
      }
      if (went > lanes * LANE * 0.6 + 0.08) {
        path.push([x, y]);
        total += went;
        heading = dir;
      } else if (seg > 0 && went > 0) {
        const last = path[path.length - 1];
        x = last[0];
        y = last[1];
      }
      // Only ever 45 degrees off the last real segment: hairpins do not exist on a board
      dir = (heading + (random() < 0.5 ? 1 : 7)) % 8;
    }
    if (path.length < 2 || total < 0.7) continue;
    for (const i of cells) taken[i] = 1;
    const seed = random();
    // Some copper is left bare; the rest runs under the mask
    const exposed = random() < 0.5;
    for (let l = 0; l < lanes; l++) {
      const lane = offset(path, (l - (lanes - 1) / 2) * LANE);
      (exposed ? bare : buried).push(lane);
      if (!exposed) {
        for (const end of [lane[0], lane[lane.length - 1]]) ring(end[0], end[1], 0.013, 0.03, 0.008, traces);
        continue;
      }
      ribbon(lane, 0.031, 0.006, seed + l * 0.037, traces);
      for (const end of [lane[0], lane[lane.length - 1]]) ring(end[0], end[1], 0.013, 0.033, 0.008, traces);
    }
  }
  // Leftover room is where the small parts go
  for (let n = 0; n < 900 && spots.length < 120; n++) {
    const x = (random() - 0.5) * (BOARD_W - 0.6);
    const y = (random() - 0.5) * (BOARD_H - 0.6);
    if (!free(x, y, 0.13, new Set())) continue;
    spots.push([x, y]);
    for (let u = -0.2; u <= 0.2; u += cell) {
      for (let v = -0.2; v <= 0.2; v += cell) {
        const i = at(x + u, y + v);
        if (i >= 0) taken[i] = 1;
      }
    }
  }
  return { traces, spots, buried, bare };
}

/* ------------------------------------------------------------------ mask */

/** Solder mask as it really looks: a copper pour under black lacquer, with moats cut around every trace. */
function paintMask(buried: V2[][], bare: V2[][], spots: V2[], width: number) {
  const k = width / BOARD_W;
  const c = makeCanvas(width, BOARD_H * k);
  const h = makeCanvas(width / 2, (BOARD_H * k) / 2);
  const random = rng(5);
  const lines = (ctx: Ctx, set: V2[][], w: number, style: string) => {
    ctx.strokeStyle = style;
    ctx.lineWidth = w;
    ctx.lineJoin = ctx.lineCap = "round";
    ctx.beginPath();
    for (const lane of set) lane.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.stroke();
  };
  const layer = (ctx: Ctx, scale: number, pour: string, moat: string, trace: string) => {
    ctx.setTransform(scale, 0, 0, -scale, (BOARD_W / 2) * scale, (BOARD_H / 2) * scale);
    ctx.fillStyle = pour;
    ctx.fillRect(-BOARD_W, -BOARD_H, BOARD_W * 2, BOARD_H * 2);
    lines(ctx, buried, 0.082, moat);
    lines(ctx, bare, 0.09, moat);
    ctx.fillStyle = moat;
    for (const [x, y, w, d] of KEEPOUT) {
      ctx.beginPath();
      ctx.roundRect(x - w / 2, y - d / 2, w, d, 0.06);
      ctx.fill();
    }
    lines(ctx, buried, 0.034, trace);
  };
  const ctx = c.getContext("2d")!;
  layer(ctx, k, "#15191b", "#090b0c", "#23282a");
  // Stitching vias through the pour
  for (let i = 0; i < 520; i++) {
    const x = (random() - 0.5) * BOARD_W;
    const y = (random() - 0.5) * BOARD_H;
    ctx.fillStyle = "#33302d";
    ctx.beginPath();
    ctx.arc(x, y, 0.02, 0, 7);
    ctx.fill();
    ctx.fillStyle = "#050607";
    ctx.beginPath();
    ctx.arc(x, y, 0.009, 0, 7);
    ctx.fill();
  }
  // Reference designators, the small print of any board
  ctx.setTransform(k, 0, 0, k, (BOARD_W / 2) * k, (BOARD_H / 2) * k);
  ctx.font = `600 ${0.075}px "JetBrains Mono", monospace`;
  ctx.fillStyle = "rgba(226, 230, 228, 0.72)";
  spots.forEach(([x, y], i) => ctx.fillText(`${"RCRCUQLD"[i % 8]}${i + 1}`, x + 0.13, -y - 0.09));
  ctx.strokeStyle = "rgba(226, 230, 228, 0.6)";
  ctx.lineWidth = 0.012;
  for (const [x, y, w, d] of KEEPOUT.slice(0, 6)) {
    const a = 0.16;
    for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      ctx.beginPath();
      ctx.moveTo(x + (sx * w) / 2, -y + (sy * d) / 2 - sy * a);
      ctx.lineTo(x + (sx * w) / 2, -y + (sy * d) / 2);
      ctx.lineTo(x + (sx * w) / 2 - sx * a, -y + (sy * d) / 2);
      ctx.stroke();
    }
  }
  layer(h.getContext("2d")!, k / 2, "#b0b0b0", "#3c3c3c", "#c4c4c4");
  const wrap = (canvas: OffscreenCanvas, color: boolean) => {
    const t = new THREE.CanvasTexture(canvas);
    if (color) t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    // Extruded faces carry their own x and y as UVs
    t.repeat.set(1 / BOARD_W, 1 / BOARD_H);
    t.offset.set(0.5, 0.5);
    return t;
  };
  return { map: wrap(c, true), height: wrap(h, false) };
}

/** What the phone shows: a gamepad it has just been told it is holding. */
function phoneFace() {
  const c = makeCanvas(190, 390);
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#07090b";
  ctx.fillRect(0, 0, 190, 390);
  ctx.fillStyle = ctx.strokeStyle = "#ffb27a";
  ctx.lineWidth = 5;
  ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.roundRect(28, 128, 134, 84, 38);
  ctx.stroke();
  ctx.fillRect(56, 164, 30, 9);
  ctx.fillRect(66.5, 153.5, 9, 30);
  for (const [x, y] of [[124, 157], [138, 171], [110, 171], [124, 185]]) {
    ctx.beginPath();
    ctx.arc(x, y, 5.5, 0, 7);
    ctx.fill();
  }
  ctx.textAlign = "center";
  ctx.font = "600 17px Archivo, sans-serif";
  ctx.fillText("Pad connected", 95, 250);
  ctx.globalAlpha = 0.55;
  ctx.font = "500 14px Archivo, sans-serif";
  ctx.fillText("Bluetooth", 95, 272);
  ctx.font = "600 13px Archivo, sans-serif";
  ctx.fillText("20:26", 95, 30);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/* -------------------------------------------------------------- contacts */

/** Where a part meets the board, light does not get in. Soft pools, drawn once. */
function contacts(list: [number, number, number, number, number][]) {
  const pos: number[] = [];
  const loc: number[] = [];
  const dim: number[] = [];
  for (const [x, y, w, d, s] of list) {
    const m = 0.1 + s * 0.22;
    const hw = w / 2 + m;
    const hd = d / 2 + m;
    for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]]) {
      pos.push(x + a * hw, y + b * hd, 0.0095);
      loc.push(a * hw, b * hd);
      dim.push(w / 2, d / 2, m);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("aAt", new THREE.Float32BufferAttribute(loc, 2));
  g.setAttribute("aBox", new THREE.Float32BufferAttribute(dim, 3));
  const mesh = new THREE.Mesh(
    g,
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      vertexShader: "attribute vec2 aAt; attribute vec3 aBox; varying vec2 vAt; varying vec3 vBox; void main() { vAt = aAt; vBox = aBox; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
      fragmentShader: "varying vec2 vAt; varying vec3 vBox; void main() { vec2 q = max(abs(vAt) - vBox.xy + 0.02, 0.0); float a = 1.0 - clamp(length(q) / vBox.z, 0.0, 1.0); gl_FragColor = vec4(0.0, 0.0, 0.0, a * a * 0.82); }",
    })
  );
  mesh.renderOrder = 1;
  return mesh;
}

/* ------------------------------------------------------------ silkscreen */

function silkscreen(labels: { text: string; x: number; y: number; size: number; color?: string; z?: number }[]) {
  const group = new THREE.Group();
  for (const l of labels) {
    const c = makeCanvas(8, 8);
    const px = 96;
    const ctx = c.getContext("2d")!;
    const font = `700 ${px}px "JetBrains Mono", monospace`;
    ctx.font = font;
    c.width = Math.ceil(ctx.measureText(l.text).width) + 8;
    c.height = px * 1.2;
    ctx.font = font;
    ctx.fillStyle = l.color ?? "#f3f7ee";
    ctx.textBaseline = "middle";
    ctx.fillText(l.text, 4, c.height / 2);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    const h = l.size;
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry((h * c.width) / c.height, h),
      new THREE.MeshStandardMaterial({ map: tex, transparent: true, roughness: 0.8, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 })
    );
    mesh.position.set(l.x, l.y, l.z ?? 0.012);
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  return group;
}

/* ----------------------------------------------------------------- board */

export class Board {
  readonly group = new THREE.Group();
  readonly targets: THREE.Mesh[] = [];
  private traceUniforms = { uTime: { value: 0 }, uPower: { value: 0.25 } };
  /** Tall parts ride their own lifts: up when the camera is there, down inside the board when it is not. */
  private lifts = {} as Record<PartId, THREE.Group>;
  private raised = {} as Record<PartId, number>;
  private grown = 0;
  private fan = new THREE.Group();
  private fanSpeed = 0;
  private fanOn = false;
  private stem: THREE.Group[] = [];
  private leaves: { node: THREE.Group; rest: number; side: number }[] = [];
  private thirst = 0.75;
  private thirstTarget = 0.75;
  private leafMaterial = weather(new THREE.MeshPhysicalMaterial({ color: "#6bbf4a", roughness: 0.5, side: THREE.DoubleSide, clearcoat: 0.25, sheen: 0.4 }), {
    bump: 0.5,
    bumpScale: 26,
    smudge: 0.2,
    extra: (s) => {
      // Midrib and side veins, straight from the leaf's own shape
      s.fragmentShader = s.fragmentShader.replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        float rib = smoothstep(0.014, 0.004, abs(vWear.x));
        float side = smoothstep(0.16, 0.02, abs(fract((vWear.y - abs(vWear.x) * 0.9) * 11.0) - 0.5) * 2.0) * smoothstep(0.004, 0.03, abs(vWear.x));
        diffuseColor.rgb *= 0.82 + 0.3 * wFbm(vWear * 14.0);
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 1.7 + 0.02, max(rib, side * 0.45));`
      );
    },
  });
  private rings: THREE.Mesh[] = [];
  private ringAt = -10;

  private slug!: THREE.Mesh;
  private slugAt = -10;
  private coilGlow = new THREE.MeshStandardMaterial({ color: "#d9773a", metalness: 1, roughness: 0.3, emissive: "#ff7a2a", emissiveIntensity: 0 });
  private leds: Record<"sum" | "carry" | "power", THREE.MeshStandardMaterial>;
  private dome = new THREE.MeshPhysicalMaterial({ color: "#ffb48a", transparent: true, opacity: 0.32, roughness: 0.06, envMapIntensity: 2, depthWrite: false });
  private phoneScreen = new THREE.MeshPhysicalMaterial({ color: "#050607", roughness: 0.08, clearcoat: 1, clearcoatRoughness: 0.04, emissive: "#ffffff", emissiveMap: phoneFace(), emissiveIntensity: 0.5 });
  private levers: THREE.Mesh[] = [];
  private bits = [true, false, true];
  private time = 0;
  moving = false;

  constructor(quality: "high" | "low") {
    const std = (o: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial(o);
    const mats: Record<MatName, THREE.Material> = {
      epoxy: weather(std({ color: "#0c0d0f", roughness: 0.5 }), { bump: 0.24, bumpScale: 170, smudge: 0.12 }),
      metal: weather(std({ color: "#a3a9ac", metalness: 1, roughness: 0.45, envMapIntensity: 0.62 }), { smudge: 0.1, smudgeScale: 1.1, scratch: 0.32, bump: 0.04, bumpScale: 120 }),
      steel: weather(std({ color: "#aab2b6", metalness: 1, roughness: 0.16 }), { smudge: 0.18, scratch: 0.2 }),
      gold: weather(std({ color: "#efae62", metalness: 1, roughness: 0.28 }), { smudge: 0.2 }),
      copper: weather(std({ color: "#e07a3c", metalness: 1, roughness: 0.26 }), { smudge: 0.25, scratch: 0.3 }),
      white: weather(std({ color: "#8f9597", roughness: 0.5 }), { bump: 0.2, bumpScale: 130, smudge: 0.2 }),
      sleeve: weather(std({ color: "#191d21", roughness: 0.36 }), { smudge: 0.24, scratch: 0.15 }),
      tan: weather(std({ color: "#7d6048", roughness: 0.5 }), { bump: 0.2, bumpScale: 150 }),
      green: std({}),
      // Brushed aluminium, not mirror: these sit right under the key light
      lid: weather(std({ color: "#565b5e", metalness: 0.85, roughness: 0.58, envMapIntensity: 0.5 }), { scratch: 0.2, bump: 0.05, bumpScale: 90 }),
      soil: weather(std({ color: "#1d1411", roughness: 1 }), { bump: 2.6, bumpScale: 34 }),
    };
    const led = (color: string) => new THREE.MeshStandardMaterial({ color: "#2a1a14", roughness: 0.3, emissive: color, emissiveIntensity: 0 });
    this.leds = { sum: led("#ff7a35"), carry: led("#ff7a35"), power: led("#ff8a3d") };

    /* Laminate */
    const outline = roundedShape(BOARD_W, BOARD_H, 1.1) as THREE.Shape;
    outline.holes.push(new THREE.Path().absarc(VIA.x, VIA.y, VIA.r, 0, Math.PI * 2, true));
    for (const [x, y] of [[-5.2, 2.05], [5.2, 2.05], [-5.2, -2.0]]) {
      outline.holes.push(new THREE.Path().absarc(x, y, 0.17, 0, Math.PI * 2, true));
    }
    const slab = new THREE.ExtrudeGeometry(outline, { depth: 0.16, bevelEnabled: false, curveSegments: 40 });
    slab.translate(0, 0, -0.16);
    const { traces, spots, buried, bare } = routeBoard(quality === "high" ? 520 : 340);
    const mask = paintMask(buried, bare, spots, quality === "high" ? 4096 : 2048);
    mats.green = weather(
      new THREE.MeshPhysicalMaterial({ map: mask.map, bumpMap: mask.height, bumpScale: 0.6, roughness: 0.58, specularIntensity: 0.4, clearcoat: 0.3, clearcoatRoughness: 0.3 }),
      { smudge: 0.2, smudgeScale: 1.4 }
    );
    const edge = weather(std({ color: "#1a1613", roughness: 0.85 }), { bump: 0.8, bumpScale: 50 });
    const pcb = new THREE.Mesh(slab, [mats.green, edge]);
    pcb.receiveShadow = true;
    this.group.add(pcb);

    /* Copper */
    for (const [x, y] of [[-5.2, 2.05], [5.2, 2.05], [-5.2, -2.0]]) ring(x, y, 0.17, 0.3, 0.006, traces);
    ring(VIA.x, VIA.y, VIA.r, VIA.r + 0.17, 0.007, traces);
    const tg = new THREE.BufferGeometry();
    tg.setAttribute("position", new THREE.Float32BufferAttribute(traces.pos, 3));
    tg.setAttribute("aLen", new THREE.Float32BufferAttribute(traces.len, 2));
    const up = new Float32Array(traces.pos.length);
    for (let i = 2; i < up.length; i += 3) up[i] = 1;
    tg.setAttribute("normal", new THREE.BufferAttribute(up, 3));
    const heat = (s: THREE.WebGLProgramParametersWithUniforms) => {
      Object.assign(s.uniforms, this.traceUniforms);
      s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nattribute vec2 aLen; varying vec2 vLen;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvLen = aLen;");
      s.fragmentShader = s.fragmentShader
        .replace("#include <common>", "#include <common>\nvarying vec2 vLen; uniform float uTime; uniform float uPower;")
        .replace(
          "#include <emissivemap_fragment>",
          `#include <emissivemap_fragment>
          if (vLen.y >= 0.0) {
            float p = fract(vLen.x * 0.16 - uTime * (0.16 + fract(vLen.y * 7.3) * 0.16) + vLen.y * 9.0);
            float head = smoothstep(0.86, 0.995, p) * smoothstep(1.0, 0.995, p);
            float tail = smoothstep(0.35, 0.99, p) * step(p, 0.99);
            totalEmissiveRadiance += vec3(1.0, 0.34, 0.09) * (head * 9.0 + tail * tail * 0.9 + 0.05) * uPower;
          }`
        );
    };
    const copper = weather(std({ color: "#e88245", metalness: 1, roughness: 0.3 }), { smudge: 0.3, extra: heat });
    const traceMesh = new THREE.Mesh(tg, copper);
    traceMesh.receiveShadow = true;
    this.group.add(traceMesh);

    /* The plated hole: a copper tunnel */
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(VIA.r - 0.004, VIA.r - 0.004, 0.17, 96, 1, true).rotateX(Math.PI / 2), mats.copper);
    (barrel.material as THREE.Material).side = THREE.DoubleSide;
    barrel.position.set(VIA.x, VIA.y, -0.078);
    this.group.add(barrel);

    const kit = new Kit();
    for (const id of Object.keys(PARTS) as PartId[]) {
      this.lifts[id] = new THREE.Group();
      this.raised[id] = 1;
      this.group.add(this.lifts[id]);
    }
    this.buildParts(kit, mats);
    this.buildFiller(kit, spots);
    kit.build(mats, this.group);
    this.group.add(contacts([
      ...spots.map(([x, y]) => [x, y, 0.18, 0.13, 0.25] as [number, number, number, number, number]),
      [PARTS.deck[0], PARTS.deck[1], 1.16, 1.66, 0.7],
      [PARTS.adder[0] - 0.12, PARTS.adder[1] + 0.18, 0.95, 1.25, 0.7],
      [PARTS.adder[0] - 0.16, PARTS.adder[1] - 0.66, 0.85, 0.34, 0.5],
    ]));

    this.group.add(
      silkscreen([
        { text: "U1 ESP32-S3", x: -4.55, y: -0.86, size: 0.15 },
        { text: "U2 TINY ML", x: -2.65, y: -0.66, size: 0.15 },
        { text: "U3 PLANT LINK", x: -0.8, y: -0.5, size: 0.15 },
        { text: "U4 PAD BRIDGE", x: 1.05, y: -0.72, size: 0.15 },
        { text: "U5 COIL GUN", x: 2.85, y: -1.16, size: 0.15 },
        { text: "U6 1-BIT CPU", x: 4.55, y: -0.72, size: 0.15 },
        { text: "AYANE-01", x: -3.4, y: -2.25, size: 0.3 },
        { text: "FELIX DAWODU  LAGOS", x: 0.2, y: -2.27, size: 0.15 },
        { text: "GND", x: 4.35, y: -2.1, size: 0.15 },
      ])
    );

    const ghost = new THREE.MeshBasicMaterial({ visible: false });
    for (const [id, at] of Object.entries(PARTS) as [PartId, V2][]) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.6, 1.3), ghost);
      m.position.set(at[0], at[1], 0.6);
      m.userData.part = id;
      this.group.add(m);
      this.targets.push(m);
    }
    this.updateAdder();
  }

  private buildParts(low: Kit, mats: Record<MatName, THREE.Material>) {
    /* U1: the ESP32 module that runs the console you are inside */
    {
      const kit = low;
      const [x, y] = PARTS.deck;
      kit.add("epoxy", box(1.12, 1.62, 0.06), x, y, 0.04);
      kit.add("metal", box(0.98, 1.08, 0.17, 0.03), x, y - 0.18, 0.15);
      for (let i = 0; i < 14; i++) for (const s of [-1, 1]) kit.add("gold", box(0.09, 0.062, 0.075, 0.01), x + s * 0.55, y + 0.3 - i * 0.082, 0.04);
      // Meander antenna
      let px = -0.42;
      for (let i = 0; i < 6; i++) {
        kit.add("gold", box(0.026, 0.24, 0.012, 0.004), x + px, y + 0.6, 0.075);
        if (i < 5) kit.add("gold", box(0.15, 0.026, 0.012, 0.004), x + px + 0.07, y + (i % 2 ? 0.48 : 0.72), 0.075);
        px += 0.14;
      }
      this.group.add(silkscreen([
        { text: "ESP32-S3", x, y: y - 0.06, size: 0.17, color: "#1a1d1f", z: 0.238 },
        { text: "240MHz  8MB", x, y: y - 0.3, size: 0.09, color: "#2a2e30", z: 0.238 },
      ]));
      const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.03, 16, 12), this.leds.power);
      lamp.position.set(x + 0.78, y - 0.6, 0.06);
      this.leds.power.emissiveIntensity = 6;
      this.group.add(lamp);
    }

    /* U2: microphone, and the fan it commands */
    {
      const kit = new Kit();
      const lift = this.lifts.fan;
      const [x, y] = PARTS.fan;
      kit.add("metal", cyl(0.13, 0.1), x - 0.55, y - 0.42, 0.06);
      kit.add("epoxy", cyl(0.03, 0.02, 16), x - 0.55, y - 0.42, 0.115);
      const frame = roundedShape(1.16, 1.16, 0.12) as THREE.Shape;
      frame.holes.push(new THREE.Path().absarc(0, 0, 0.52, 0, Math.PI * 2, true));
      const housing = new THREE.ExtrudeGeometry(frame, { depth: 0.24, bevelEnabled: true, bevelSize: 0.015, bevelThickness: 0.015, bevelSegments: 2, curveSegments: 36 });
      kit.add("white", housing, x, y + 0.22, 0.66, [Math.PI / 2, 0, 0]);
      kit.add("epoxy", box(1.26, 0.36, 0.08), x, y + 0.1, 0.04);
      for (const a of [0, 1, 2]) {
        const t = (a / 3) * Math.PI * 2 + 0.5;
        kit.add("white", box(0.06, 0.03, 0.5, 0.01), x + Math.sin(t) * 0.27, y + 0.2, 0.66 + Math.cos(t) * 0.27, [0, t, 0]);
      }
      const hub = new THREE.Mesh(cyl(0.17, 0.18).rotateX(Math.PI / 2) as THREE.BufferGeometry, mats.epoxy);
      hub.castShadow = true;
      this.fan.add(hub);
      const bladeShape = new THREE.Shape();
      bladeShape.moveTo(-0.05, 0.12);
      bladeShape.bezierCurveTo(-0.2, 0.28, -0.16, 0.44, 0.02, 0.49);
      bladeShape.bezierCurveTo(0.14, 0.48, 0.16, 0.42, 0.13, 0.36);
      bladeShape.bezierCurveTo(0.08, 0.28, 0.06, 0.2, 0.07, 0.12);
      const bladeMat = weather(new THREE.MeshStandardMaterial({ color: "#d8743a", metalness: 1, roughness: 0.3, side: THREE.DoubleSide }), { smudge: 0.25, scratch: 0.2 });
      const bladeGeo = new THREE.ExtrudeGeometry(bladeShape, { depth: 0.012, bevelEnabled: false, curveSegments: 10 });
      for (let i = 0; i < 7; i++) {
        const pivot = new THREE.Group();
        const blade = new THREE.Mesh(bladeGeo, bladeMat);
        blade.rotation.x = Math.PI / 2;
        blade.rotation.y = 0;
        blade.castShadow = true;
        pivot.add(blade);
        pivot.rotation.y = (i / 7) * Math.PI * 2;
        this.fan.add(pivot);
      }
      this.fan.position.set(x, y + 0.02, 0.66);
      lift.add(this.fan);
      kit.build(mats, lift);
    }

    /* U3: a seedling, and the probe that speaks for it */
    {
      const kit = new Kit();
      const lift = this.lifts.plant;
      const [x, y] = PARTS.plant;
      kit.add("white", new THREE.LatheGeometry([[0.24, 0], [0.33, 0.34], [0.36, 0.36], [0.36, 0.42], [0.3, 0.42]].map(([r, h]) => new THREE.Vector2(r, h)), 40).rotateX(Math.PI / 2), x, y, 0.01);
      kit.add("soil", cyl(0.31, 0.06), x, y, 0.36);
      const fork = new THREE.Shape();
      fork.moveTo(-0.09, 0.62); fork.lineTo(0.09, 0.62); fork.lineTo(0.09, 0.06); fork.lineTo(0.06, 0); fork.lineTo(0.03, 0.06); fork.lineTo(0.03, 0.4);
      fork.lineTo(-0.03, 0.4); fork.lineTo(-0.03, 0.06); fork.lineTo(-0.06, 0); fork.lineTo(-0.09, 0.06);
      kit.add("gold", new THREE.ExtrudeGeometry(fork, { depth: 0.025, bevelEnabled: false }), x + 0.17, y - 0.06, 0.3, [Math.PI / 2, 0.12, 0]);
      kit.add("epoxy", box(0.2, 0.05, 0.16), x + 0.25, y - 0.075, 0.94, [0, 0.12, 0]);

      const stemMat = new THREE.MeshPhysicalMaterial({ color: "#7cc356", roughness: 0.5 });
      let parent: THREE.Object3D = lift;
      const leafShape = new THREE.Shape();
      leafShape.moveTo(0, 0);
      leafShape.bezierCurveTo(0.17, 0.08, 0.2, 0.3, 0, 0.5);
      leafShape.bezierCurveTo(-0.2, 0.3, -0.17, 0.08, 0, 0);
      const leafGeo = new THREE.ShapeGeometry(leafShape, 14);
      const p = leafGeo.attributes.position;
      for (let i = 0; i < p.count; i++) p.setZ(i, Math.abs(p.getX(i)) * 0.45 - Math.pow(p.getY(i), 2) * 0.28);
      leafGeo.computeVertexNormals();
      for (let i = 0; i < 5; i++) {
        const seg = new THREE.Group();
        if (i === 0) seg.position.set(x - 0.03, y, 0.36);
        else seg.position.z = 0.17;
        const tube = new THREE.Mesh(cyl(0.028 - i * 0.003, 0.19, 12), stemMat);
        tube.position.z = 0.09;
        tube.castShadow = true;
        seg.add(tube);
        parent.add(seg);
        parent = seg;
        this.stem.push(seg);
        if (i > 0) {
          for (const side of i === 4 ? [0, 1, 2] : [0, 1]) {
            const turn = new THREE.Group();
            turn.position.z = 0.16;
            turn.rotation.z = i * 1.7 + side * (i === 4 ? 2.09 : Math.PI);
            const node = new THREE.Group();
            const leaf = new THREE.Mesh(leafGeo, this.leafMaterial);
            leaf.scale.setScalar(0.72 + (4 - i) * 0.12);
            leaf.castShadow = leaf.receiveShadow = true;
            node.add(leaf);
            turn.add(node);
            seg.add(turn);
            this.leaves.push({ node, rest: i === 4 ? 0.95 : 0.5, side });
          }
        }
      }
      kit.build(mats, lift);
    }

    /* U4: USB in, Bluetooth out */
    {
      const kit = new Kit();
      const lift = this.lifts.bridge;
      const [x, y] = PARTS.bridge;
      const s = roundedShape(0.72, 0.36, 0.03) as THREE.Shape;
      s.holes.push(roundedShape(0.66, 0.3, 0.02, new THREE.Path()) as THREE.Path);
      kit.add("metal", new THREE.ExtrudeGeometry(s, { depth: 0.86, bevelEnabled: false }), x - 0.32, y + 0.36, 0.24, [Math.PI / 2, 0, 0]);
      kit.add("epoxy", box(0.58, 0.6, 0.1), x - 0.32, y + 0.04, 0.3);
      for (let i = 0; i < 4; i++) kit.add("gold", box(0.06, 0.44, 0.012, 0.004), x - 0.53 + i * 0.14, y - 0.04, 0.243);
      kit.add("epoxy", box(0.42, 0.42, 0.09), x + 0.36, y - 0.3, 0.05);
      for (let i = 0; i < 6; i++) for (const k of [-1, 1]) {
        kit.add("metal", box(0.07, 0.032, 0.03, 0.006), x + 0.36 + k * 0.23, y - 0.46 + i * 0.064, 0.02);
      }
      // The phone that never had a USB-A port
      kit.add("epoxy", box(0.44, 0.06, 0.86, 0.028), x + 0.42, y + 0.44, 0.5, [-0.16, 0, 0]);
      kit.add("steel", box(0.5, 0.26, 0.06), x + 0.42, y + 0.42, 0.04);
      const glass = new THREE.Mesh(new THREE.PlaneGeometry(0.38, 0.78), this.phoneScreen);
      glass.rotation.x = Math.PI / 2 - 0.16;
      glass.position.set(x + 0.42, y + 0.405, 0.503);
      lift.add(glass);
      for (let i = 0; i < 3; i++) {
        const wave = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.01, 8, 56), new THREE.MeshBasicMaterial({ color: "#9fe0ff", transparent: true, opacity: 0, depthWrite: false }));
        wave.position.set(x + 0.36, y - 0.3, 0.16);
        this.rings.push(wave);
        this.group.add(wave);
      }
      kit.build(mats, lift);
    }

    /* U5: four coils and a steel slug, aimed at the horizon */
    {
      const kit = new Kit();
      const lift = this.lifts.coil;
      const [x, y] = PARTS.coil;
      class Helix extends THREE.Curve<THREE.Vector3> {
        constructor() {
          super();
        }
        getPoint(t: number, o = new THREE.Vector3()) {
          const a = t * Math.PI * 2 * 9;
          return o.set(Math.cos(a) * 0.23, (t - 0.5) * 0.4, Math.sin(a) * 0.23);
        }
      }
      const wire = new THREE.TubeGeometry(new Helix(), 260, 0.0225, 8);
      const coils: THREE.BufferGeometry[] = [];
      for (let i = 0; i < 4; i++) coils.push(wire.clone().translate(x, y - 0.84 + i * 0.56, 0.36));
      const mesh = new THREE.Mesh(mergeGeometries(coils), this.coilGlow);
      mesh.castShadow = mesh.receiveShadow = true;
      lift.add(mesh);
      for (let i = 0; i < 5; i++) kit.add("white", box(0.6, 0.07, 0.5, 0.03), x, y - 1.12 + i * 0.56, 0.27);
      const barrel = new THREE.Mesh(
        new THREE.CylinderGeometry(0.15, 0.15, 2.5, 32, 1, true),
        new THREE.MeshPhysicalMaterial({ color: "#dff6ff", transparent: true, opacity: 0.22, roughness: 0.05, clearcoat: 1, side: THREE.DoubleSide, depthWrite: false })
      );
      barrel.position.set(x, y, 0.36);
      lift.add(barrel);
      this.slug = new THREE.Mesh(new THREE.CapsuleGeometry(0.095, 0.2, 8, 20), mats.steel);
      this.slug.castShadow = true;
      this.slug.position.set(x, y - 1.05, 0.36);
      lift.add(this.slug);
      for (let i = 0; i < 3; i++) {
        kit.add("sleeve", cyl(0.2, 0.62, 36), x + 0.62, y - 0.7 + i * 0.46, 0.33);
        kit.add("lid", cyl(0.185, 0.02, 36), x + 0.62, y - 0.7 + i * 0.46, 0.648);
      }
      kit.build(mats, lift);
    }

    /* U6: a full adder out of bare gates */
    {
      const kit = low;
      const [x, y] = PARTS.adder;
      for (let i = 0; i < 3; i++) {
        const cy = y + 0.62 - i * 0.44;
        kit.add("epoxy", box(0.92, 0.28, 0.17, 0.02), x - 0.12, cy, 0.17);
        kit.add("steel", cyl(0.018, 0.004, 20), x - 0.52, cy - 0.08, 0.256);
        kit.add("sleeve", cyl(0.04, 0.006, 24), x - 0.57, cy, 0.254);
        for (let p = 0; p < 7; p++) for (const s of [-1, 1]) {
          kit.add("metal", box(0.035, 0.03, 0.17, 0.004), x - 0.48 + p * 0.12, cy + s * 0.165, 0.085);
        }
      }
      this.group.add(silkscreen([
        { text: "74HC86  XOR", x: x - 0.12, y: y + 0.62, size: 0.1, color: "#d6dbd8", z: 0.258 },
        { text: "74HC08  AND", x: x - 0.12, y: y + 0.18, size: 0.1, color: "#d6dbd8", z: 0.258 },
        { text: "74HC32  OR", x: x - 0.12, y: y - 0.26, size: 0.1, color: "#d6dbd8", z: 0.258 },
      ]));
      const leverMat = new THREE.MeshPhysicalMaterial({ color: "#f5f2ea", roughness: 0.4, clearcoat: 0.4 });
      for (let i = 0; i < 3; i++) {
        kit.add("sleeve", box(0.2, 0.3, 0.2, 0.02), x - 0.46 + i * 0.3, y - 0.66, 0.11);
        const lever = new THREE.Mesh(box(0.09, 0.1, 0.12, 0.02), leverMat);
        lever.position.set(x - 0.46 + i * 0.3, y - 0.66, 0.26);
        lever.castShadow = true;
        this.group.add(lever);
        this.levers.push(lever);
      }
      (["sum", "carry"] as const).forEach((id, i) => {
        // A clear dome, and the die burning inside it
        const dome = new THREE.Mesh(new THREE.CapsuleGeometry(0.095, 0.13, 12, 32).rotateX(Math.PI / 2) as THREE.BufferGeometry, this.dome);
        dome.position.set(x + 0.58, y + 0.5 - i * 0.42, 0.2);
        dome.castShadow = true;
        const die = new THREE.Mesh(new THREE.CapsuleGeometry(0.036, 0.06, 6, 16).rotateX(Math.PI / 2) as THREE.BufferGeometry, this.leds[id]);
        die.position.copy(dome.position);
        for (const s of [-1, 1]) kit.add("metal", box(0.018, 0.018, 0.2, 0.003), x + 0.58 + s * 0.035, y + 0.5 - i * 0.42, 0.1);
        this.group.add(die, dome);
      });
    }
  }

  /** The rest of the city: passives, cans, crystals and headers. */
  private buildFiller(kit: Kit, spots: V2[]) {
    const random = rng(77);
    for (const [x, y] of spots) {
      const k = random();
      const turn = random() < 0.5 ? 0 : Math.PI / 2;
      const r: [number, number, number] = [0, 0, turn];
      const across = (d: number): V2 => (turn ? [0, d] : [d, 0]);
      if (k < 0.42) {
        kit.add(random() < 0.6 ? "tan" : "epoxy", box(0.11, 0.08, 0.06, 0.008), x, y, 0.035, r);
        for (const s of [-1, 1]) kit.add("metal", box(0.035, 0.084, 0.064, 0.008), x + across(s * 0.07)[0], y + across(s * 0.07)[1], 0.035, r);
      } else if (k < 0.62) {
        kit.add("epoxy", box(0.2, 0.13, 0.08, 0.01), x, y, 0.05, r);
        for (const s of [-1, 1]) for (const o of [-0.05, 0.05]) {
          kit.add("metal", box(0.03, 0.05, 0.03, 0.004), x + (turn ? s * 0.08 : o), y + (turn ? o : s * 0.08), 0.02);
        }
        // Nothing tall in the way of the USB port
      } else if (k < 0.8 && !(Math.abs(x - PARTS.bridge[0]) < 1.3 && y < 0)) {
        const h = 0.18 + random() * 0.34;
        const rad = 0.085 + random() * 0.05;
        kit.add(random() < 0.7 ? "sleeve" : "epoxy", cyl(rad, h, 24), x, y, h / 2);
        kit.add("lid", cyl(rad * 0.93, 0.012, 24), x, y, h + 0.004);
      } else if (k < 0.92) {
        kit.add("metal", box(0.24, 0.1, 0.08, 0.035), x, y, 0.045, r);
      } else {
        for (let i = -1; i <= 1; i++) {
          kit.add("epoxy", box(0.09, 0.09, 0.09, 0.006), x + across(i * 0.095)[0], y + across(i * 0.095)[1], 0.05);
          kit.add("gold", box(0.024, 0.024, 0.3, 0.003), x + across(i * 0.095)[0], y + across(i * 0.095)[1], 0.17);
        }
      }
    }
  }

  /* --------------------------------------------------------- interaction */

  trigger(id: PartId, value?: number | boolean) {
    switch (id) {
      case "fan":
        this.fanOn = typeof value === "boolean" ? value : !this.fanOn;
        break;
      case "plant":
        this.thirstTarget = typeof value === "number" ? 1 - value : this.thirstTarget > 0.4 ? 0 : 0.95;
        break;
      case "bridge":
        this.ringAt = this.time;
        break;
      case "coil":
        if (this.time - this.slugAt > 2.4) this.slugAt = this.time;
        break;
      case "adder":
        if (typeof value === "number") {
          this.bits = [Boolean(value & 1), Boolean(value & 2), Boolean(value & 4)];
          this.updateAdder();
        }
        break;
      case "deck":
        this.traceUniforms.uPower.value = 2.6;
        break;
    }
  }

  private updateAdder() {
    const n = this.bits.filter(Boolean).length;
    this.leds.sum.emissiveIntensity = n % 2 ? 9 : 0;
    this.leds.carry.emissiveIntensity = n >= 2 ? 9 : 0;
    this.moving = true;
  }

  update(dt: number, awake: boolean, room: number, focus: (id: PartId) => number) {
    this.time += dt;
    const grown = 0.32 + 0.68 * room;
    if (Math.abs(grown - this.grown) > 1e-4) this.moving = true;
    this.grown = grown;
    for (const id of Object.keys(this.lifts) as PartId[]) {
      const up = focus(id);
      if (Math.abs(up - this.raised[id]) > 1e-4) this.moving = true;
      this.raised[id] = up;
      this.lifts[id].scale.z = grown;
      this.lifts[id].position.z = (1 - up) * -1.45;
      this.lifts[id].visible = up > 0.01;
    }
    this.traceUniforms.uTime.value += dt;
    const base = awake ? 0.85 : 1.15;
    this.traceUniforms.uPower.value = damp(this.traceUniforms.uPower.value, base, 1.6, dt);
    if (!awake) return;

    this.fanSpeed = damp(this.fanSpeed, this.fanOn ? 19 : 0, this.fanOn ? 1.3 : 0.7, dt);
    this.fan.rotation.y += this.fanSpeed * dt;

    const before = this.thirst;
    this.thirst = damp(this.thirst, this.thirstTarget, 1.5, dt);
    const breeze = Math.sin(this.time * 1.3) * 0.012 + this.fanSpeed * 0.0016 * (1 + Math.sin(this.time * 17) * 0.4);
    this.stem.forEach((s, i) => {
      s.rotation.y = breeze + this.thirst * (0.09 + i * 0.11);
      s.rotation.x = Math.sin(i * 2.1) * 0.05 + this.thirst * 0.05;
    });
    for (const l of this.leaves) {
      l.node.rotation.x = l.rest * (1 - this.thirst) - this.thirst * 1.15 + Math.sin(this.time * 1.7 + l.side * 2) * 0.025;
    }
    this.leafMaterial.color.setRGB(lerp(0.045, 0.26, this.thirst), lerp(0.24, 0.22, this.thirst), lerp(0.05, 0.05, this.thirst));

    const ringAge = this.time - this.ringAt;
    this.rings.forEach((r, i) => {
      const t = clamp((ringAge - i * 0.22) / 1.3);
      r.scale.setScalar(0.4 + t * 3.4);
      r.position.z = 0.16 + t * 0.5;
      (r.material as THREE.MeshBasicMaterial).opacity = t > 0 && t < 1 ? (1 - t) * 0.9 : 0;
    });
    const got = clamp((ringAge - 0.35) * 6) * (1 - clamp((ringAge - 1.4) * 2));
    this.phoneScreen.emissiveIntensity = 0.55 + got * 3.2;

    const s = this.time - this.slugAt;
    const [, y] = PARTS.coil;
    if (s < 2.4) {
      // Each coil adds the same push, so speed climbs with the square root of distance
      const charge = clamp(s / 0.45);
      const run = Math.max(0, s - 0.45);
      this.slug.position.y = y - 1.05 + run * run * 26;
      this.slug.position.z = 0.36 + Math.max(0, run - 0.3) * 1.6;
      this.slug.visible = this.slug.position.y < 40;
      this.coilGlow.emissiveIntensity = run > 0 ? Math.max(0, 0.95 - run * 2.4) : smooth(charge) * 0.45;
    } else {
      this.slug.visible = true;
      this.slug.position.z = 0.36;
      this.slug.position.y = damp(this.slug.position.y > y ? y - 1.6 : this.slug.position.y, y - 1.05, 6, dt);
      this.coilGlow.emissiveIntensity = 0;
    }
    this.levers.forEach((l, i) => {
      l.position.y = damp(l.position.y, PARTS.adder[1] - 0.66 + (this.bits[i] ? 0.07 : -0.07), 18, dt);
    });
    this.moving = this.fanSpeed > 0.05 || Math.abs(before - this.thirst) > 1e-4 || s < 3.4 || this.moving;
  }

  get fanRate() {
    return this.fanSpeed;
  }

  /** How hard the camera should shake right now. */
  get recoil() {
    const run = this.time - this.slugAt - 0.45;
    return run > 0 && run < 0.7 ? Math.exp(-run * 7) : 0;
  }
}
