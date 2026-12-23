import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { makeCanvas, type Ctx } from "./canvas";
import { weather } from "./surface";

export type V3 = [number, number, number];
/** `paint` is moulded plastic and `gloss` is polished; both take a colour per piece, so one draw covers a whole toolbox. */
export type MatName = "epoxy" | "metal" | "gold" | "copper" | "white" | "sleeve" | "tan" | "green" | "steel" | "soil" | "lid" | "paint" | "gloss";
export type Mats = Record<MatName, THREE.Material>;

/** Collects pieces and welds them into one mesh per material. */
export class Kit {
  private parts = new Map<MatName, THREE.BufferGeometry[]>();
  private frame = new THREE.Matrix4();

  add(mat: MatName, geo: THREE.BufferGeometry, x = 0, y = 0, z = 0, rot?: V3, color = "#ffffff") {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    for (const name of Object.keys(g.attributes)) if (name !== "position" && name !== "normal") g.deleteAttribute(name);
    if (rot) g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...rot)));
    g.translate(x, y, z);
    g.applyMatrix4(this.frame);
    if (mat === "paint" || mat === "gloss") {
      const c = new THREE.Color(color);
      const n = g.attributes.position.count;
      const list = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) c.toArray(list, i * 3);
      g.setAttribute("aTint", new THREE.BufferAttribute(list, 3));
    }
    if (!this.parts.has(mat)) this.parts.set(mat, []);
    this.parts.get(mat)!.push(g);
    return this;
  }

  /** Everything added inside is placed as one piece. */
  within(at: V3, rot: V3, build: () => void) {
    const outer = this.frame.clone();
    this.frame.multiply(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...rot)).setPosition(...at));
    build();
    this.frame.copy(outer);
    return this;
  }

  build(mats: Mats, into: THREE.Object3D) {
    this.parts.forEach((list, name) => {
      const mesh = new THREE.Mesh(mergeGeometries(list), mats[name]);
      mesh.castShadow = mesh.receiveShadow = true;
      into.add(mesh);
    });
    this.parts.clear();
  }
}

/** Corners as round as anybody could see: a header pin does not need 300 triangles. */
export const box = (w: number, h: number, d: number, r = 0.02): THREE.BufferGeometry =>
  r < 0.0055 ? new THREE.BoxGeometry(w, h, d) : new RoundedBoxGeometry(w, h, d, r < 0.016 ? 1 : 2, Math.min(r, w / 2.01, h / 2.01, d / 2.01));
/** Standing up, on the board. */
export const cyl = (r: number, h: number, seg = 28, top = r) => new THREE.CylinderGeometry(top, r, h, seg).rotateX(Math.PI / 2) as THREE.BufferGeometry;
export const ring = (r: number, tube: number, seg = 48, sides = 10) => new THREE.TorusGeometry(r, tube, sides, seg) as THREE.BufferGeometry;
/** Turned on a lathe, standing up. */
export const turned = (profile: [number, number][], seg = 40) => new THREE.LatheGeometry(profile.map(([r, h]) => new THREE.Vector2(r, h)), seg).rotateX(Math.PI / 2) as THREE.BufferGeometry;

/** A path with its corners rounded off, walked at an even pace. */
class Path extends THREE.Curve<THREE.Vector3> {
  private far: number[] = [0];
  constructor(private p: THREE.Vector3[]) {
    super();
    for (let i = 1; i < p.length; i++) this.far.push(this.far[i - 1] + p[i].distanceTo(p[i - 1]));
  }
  getPoint(t: number, out = new THREE.Vector3()) {
    const d = t * this.far[this.far.length - 1];
    let i = 1;
    while (i < this.p.length - 1 && this.far[i] < d) i++;
    return out.lerpVectors(this.p[i - 1], this.p[i], (d - this.far[i - 1]) / (this.far[i] - this.far[i - 1] || 1));
  }
  getPointAt(t: number, out?: THREE.Vector3) {
    return this.getPoint(t, out);
  }
}

/** Solid-core wire, bent with pliers. */
export function bent(points: V3[], radius: number) {
  const p = points.map((q) => new THREE.Vector3(...q));
  const out = [p[0]];
  for (let i = 1; i < p.length - 1; i++) {
    const r = Math.min(radius, p[i].distanceTo(p[i - 1]) * 0.49, p[i].distanceTo(p[i + 1]) * 0.49);
    const a = p[i].clone().add(p[i - 1].clone().sub(p[i]).setLength(r));
    const b = p[i].clone().add(p[i + 1].clone().sub(p[i]).setLength(r));
    const c = new THREE.QuadraticBezierCurve3(a, p[i], b);
    for (let k = 0; k <= 5; k++) out.push(c.getPoint(k / 5));
  }
  out.push(p[p.length - 1]);
  return new Path(out) as THREE.Curve<THREE.Vector3>;
}
/** Soft wire, hanging however it likes. */
export const loose = (points: V3[]) => new THREE.CatmullRomCurve3(points.map((q) => new THREE.Vector3(...q)), false, "centripetal") as THREE.Curve<THREE.Vector3>;
export const hose = (curve: THREE.Curve<THREE.Vector3>, r: number, seg = 48, sides = 8) => new THREE.TubeGeometry(curve, seg, r, sides) as THREE.BufferGeometry;

/** Magnet wire, wound. Along +x from the middle. */
export function winding(r: number, length: number, turns: number, wire: number, seg = 26, sides = 6) {
  class Helix extends THREE.Curve<THREE.Vector3> {
    constructor() {
      super();
    }
    getPoint(t: number, o = new THREE.Vector3()) {
      const a = t * Math.PI * 2 * turns;
      return o.set((t - 0.5) * length, Math.cos(a) * r, Math.sin(a) * r);
    }
    getPointAt(t: number, o?: THREE.Vector3) {
      return this.getPoint(t, o);
    }
  }
  return new THREE.TubeGeometry(new Helix(), Math.round(turns * seg), wire, sides) as THREE.BufferGeometry;
}

/** The same skin, seen from within: a tunnel instead of a pipe. */
export function inside(geo: THREE.BufferGeometry) {
  const at = geo.index!.array;
  for (let i = 0; i < at.length; i += 3) [at[i], at[i + 1]] = [at[i + 1], at[i]];
  const n = geo.attributes.normal.array;
  for (let i = 0; i < n.length; i++) n[i] = -n[i];
  return geo;
}
/** Sheet metal, with a front and a back. */
export const sheet = (geo: THREE.BufferGeometry) => mergeGeometries([geo, inside(geo.clone())]);

/** A small lit screen that draws itself. Pixels are drawn big, so they stay square when it is far away. */
export class Little {
  readonly ctx: Ctx;
  readonly mesh: THREE.Mesh;
  readonly material: THREE.MeshPhysicalMaterial;
  private texture: THREE.Texture;

  constructor(readonly w: number, readonly h: number, width: number, readonly scale = 2) {
    const canvas = makeCanvas(w * scale, h * scale);
    this.ctx = canvas.getContext("2d")!;
    this.ctx.scale(scale, scale);
    this.ctx.imageSmoothingEnabled = false;
    this.texture = new THREE.CanvasTexture(canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 8;
    this.material = new THREE.MeshPhysicalMaterial({ color: "#050607", map: this.texture, roughness: 0.12, clearcoat: 1, clearcoatRoughness: 0.05, emissive: "#ffffff", emissiveMap: this.texture, emissiveIntensity: 1.6, side: THREE.DoubleSide });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, (width * h) / w), this.material);
  }

  draw(color: string, paint: (ctx: Ctx) => void) {
    const { ctx } = this;
    ctx.globalAlpha = 1;
    ctx.fillStyle = "#020304";
    ctx.fillRect(0, 0, this.w, this.h);
    ctx.fillStyle = ctx.strokeStyle = color;
    paint(ctx);
    this.texture.needsUpdate = true;
  }
}

const BLANK = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
BLANK.needsUpdate = true;
/**
 * Anything you can see through: a lid, lamp glass, water, ink. They all get a
 * picture and a coat of lacquer, needed or not, and so they all share a program.
 */
export const film = (o: THREE.MeshPhysicalMaterialParameters) => new THREE.MeshPhysicalMaterial({ map: BLANK, clearcoat: 1e-4, transparent: true, depthWrite: false, ...o });

/** Words or a mark, printed on something. Lies flat, facing up. */
export function print(width: number, w: number, h: number, paint: (ctx: Ctx) => void) {
  const c = makeCanvas(w, h);
  paint(c.getContext("2d")!);
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(width, (width * h) / w),
    film({ map, roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -2 })
  );
  mesh.receiveShadow = true;
  return mesh;
}

/** Says how far along it each part of a tube is, for light to run through it. */
export function withRun(tube: THREE.BufferGeometry) {
  const uv = tube.attributes.uv;
  const run = new Float32Array(uv.count);
  for (let i = 0; i < run.length; i++) run[i] = uv.getX(i);
  tube.setAttribute("aRun", new THREE.BufferAttribute(run, 1));
  return tube;
}

/** Everything on the bench made of light or air instead of matter. */
const AIR = ["wave", "voice", "blades", "streak", "puff"] as const;
/**
 * One shader that can be any of them. Drivers charge by the program, and the
 * loading screen is where everybody pays.
 */
export function air(kind: (typeof AIR)[number]) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: kind === "blades" ? THREE.NormalBlending : THREE.AdditiveBlending,
    uniforms: { uKind: { value: AIR.indexOf(kind) }, uFade: { value: 0 }, uTurn: { value: 0 } },
    vertexShader: /* glsl */ `
      varying vec3 vN, vV, vAt;
      varying vec2 vUv;
      void main() {
        vec4 p = modelViewMatrix * vec4(position, 1.0);
        vN = normalMatrix * normal;
        vV = -p.xyz;
        vAt = position;
        vUv = uv;
        gl_Position = projectionMatrix * p;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vN, vV, vAt;
      varying vec2 vUv;
      uniform float uKind, uFade, uTurn;
      void main() {
        vec4 c = vec4(1.0);
        if (uKind < 0.5) {
          // Radio: a bubble, seen by its edge
          float rim = 1.0 - abs(dot(normalize(vN), normalize(vV)));
          c.rgb = vec3(0.5, 0.82, 1.0) * (pow(rim, 7.0) * 1.7 + pow(rim, 2.0) * 0.05) * uFade;
        } else if (uKind < 1.5) {
          // Sound: a bowl, seen by its lip
          float lip = acos(clamp(normalize(vAt).z, -1.0, 1.0));
          c.rgb = vec3(1.0, 0.72, 0.42) * (smoothstep(0.9, 0.99, lip) + 0.05) * uFade * 1.6;
        } else if (uKind < 2.5) {
          float r = length(vAt.xy) / 0.47;
          float streak = 0.62 + 0.38 * sin(atan(vAt.y, vAt.x) * 4.0 + uTurn + r * 1.7) + 0.1 * sin(r * 90.0);
          c = vec4(mix(vec3(0.34, 0.12, 0.035), vec3(0.95, 0.42, 0.14), streak * r), uFade * smoothstep(0.14, 0.3, r) * smoothstep(1.0, 0.93, r) * (0.26 + 0.24 * streak));
        } else if (uKind < 3.5) {
          float core = 1.0 - abs(vUv.y - 0.5) * 2.0;
          c.rgb = mix(vec3(1.0, 0.45, 0.15), vec3(0.8, 0.93, 1.0), vUv.x) * core * core * uFade * (0.25 + vUv.x) * 6.0;
        } else {
          c.rgb = vec3(1.0, 0.64, 0.38) * uFade;
        }
        gl_FragColor = c;
      }`,
  });
}

/* ------------------------------------------------- things every bench has */

/** An ESP32 board with its legs in. Long side along x, USB at the left. */
export function devkit(kit: Kit, w = 1.02, d = 0.5) {
  kit.add("paint", box(w, d, 0.035, 0.012), 0, 0, 0.018, undefined, "#101416");
  const n = Math.floor((w - 0.08) / 0.062);
  for (let i = 0; i < n; i++) for (const s of [-1, 1]) {
    kit.add("gold", cyl(0.02, 0.008, 10), (i - (n - 1) / 2) * 0.062, s * (d / 2 - 0.035), 0.038);
    kit.add("metal", box(0.016, 0.016, 0.05, 0.002), (i - (n - 1) / 2) * 0.062, s * (d / 2 - 0.035), 0.05);
  }
  kit.add("metal", box(0.36, 0.34, 0.07, 0.012), w / 2 - 0.36, 0, 0.075);
  kit.add("paint", box(0.13, 0.35, 0.016, 0.004), w / 2 - 0.09, 0, 0.046, undefined, "#17130f");
  for (let i = 0; i < 5; i++) kit.add("gold", box(0.012, 0.045, 0.004, 0.001), w / 2 - 0.13 + (i % 2) * 0.05, -0.12 + i * 0.06, 0.056, [0, 0, Math.PI / 2]);
  kit.add("steel", box(0.15, 0.16, 0.065, 0.025), -w / 2 + 0.05, 0, 0.068);
  for (const s of [-1, 1]) {
    kit.add("metal", box(0.07, 0.07, 0.03, 0.006), -w / 2 + 0.2, s * 0.13, 0.05);
    kit.add("paint", cyl(0.018, 0.012, 12), -w / 2 + 0.2, s * 0.13, 0.07, undefined, "#e9e4da");
  }
  kit.add("epoxy", box(0.08, 0.08, 0.025, 0.004), -w / 2 + 0.31, 0.02, 0.046);
}

/** Solderless breadboard. Holes are addressed by column and row, in pitches from the middle. */
export class Breadboard {
  readonly w: number;
  readonly h: number;
  /** Height of the face things are plugged into. */
  readonly top = 0.2;
  constructor(readonly cols: number, readonly pitch: number) {
    this.w = (cols + 1.6) * pitch;
    this.h = 19.4 * pitch;
  }
  hole(col: number, row: number): [number, number] {
    return [(col - (this.cols - 1) / 2) * this.pitch, row * this.pitch];
  }
  build(kit: Kit, into: THREE.Object3D) {
    const { w, h, pitch, top, cols } = this;
    kit.add("paint", box(w, h, top, 0.03), 0, 0, top / 2, undefined, "#d9d3c4");
    const px = 26;
    const k = px / pitch;
    const face = print(w - 0.02, Math.round(w * k), Math.round(h * k), (ctx) => {
      ctx.translate((w * k) / 2, (h * k) / 2);
      ctx.fillStyle = "#b9b2a2";
      ctx.fillRect((-w * k) / 2, -px * 0.62, w * k, px * 1.24);
      const hole = (x: number, y: number) => {
        ctx.fillStyle = "#f1ece0";
        ctx.fillRect(x - px * 0.3, y - px * 0.3, px * 0.6, px * 0.6);
        ctx.fillStyle = "#15130f";
        ctx.fillRect(x - px * 0.2, y - px * 0.2, px * 0.4, px * 0.4);
      };
      ctx.font = `600 ${px * 0.62}px "JetBrains Mono", monospace`;
      ctx.textAlign = "center";
      for (let c = 0; c < cols; c++) {
        const x = (c - (cols - 1) / 2) * px;
        for (let r = 1.5; r < 6; r++) for (const s of [-1, 1]) hole(x, s * r * px);
        if (c % 6 < 5 && c < cols - 1) for (const r of [7.5, 8.5]) for (const s of [-1, 1]) hole(x, s * r * px);
        ctx.fillStyle = "#7d766a";
        if (c % 5 === 0) for (const s of [-1, 1]) ctx.fillText(String(c + 1), x, s * 6.45 * px + px * 0.22);
      }
      for (const s of [-1, 1]) {
        ctx.fillStyle = "#c2412d";
        ctx.fillRect((-w * k) / 2 + px, s * 9.15 * px - 1.5, w * k - px * 2, 4);
        ctx.fillStyle = "#2f62a8";
        ctx.fillRect((-w * k) / 2 + px, s * 6.95 * px - 1.5, w * k - px * 2, 4);
      }
    });
    face.position.z = top + 0.002;
    into.add(face);
  }
}
/** Black, with legs. `cols` pins a side, straddling the ditch. */
export function dip(kit: Kit, bb: Breadboard, col: number, pins = 7) {
  const [x] = bb.hole(col + (pins - 1) / 2, 0);
  const p = bb.pitch;
  kit.add("epoxy", box((pins - 0.1) * p, 2.35 * p, 0.12, 0.012), x, 0, bb.top + 0.1);
  kit.add("paint", cyl(0.016, 0.006, 14), x - (pins / 2 - 0.55) * p, -0.6 * p, bb.top + 0.161, undefined, "#3a3f42");
  for (let i = 0; i < pins; i++) for (const s of [-1, 1]) {
    const [px] = bb.hole(col + i, 0);
    kit.add("metal", box(0.024, 0.02, 0.1, 0.004), px, s * 1.42 * p, bb.top + 0.05);
    kit.add("metal", box(0.024, 0.3 * p, 0.014, 0.004), px, s * 1.28 * p, bb.top + 0.098);
  }
}
