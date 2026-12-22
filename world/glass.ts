import * as THREE from "three";
import { rng } from "./math";

type Point = [number, number];
export const GLASS_W = 6.5;
export const GLASS_H = 3.9;
const THICK = 0.09;

/** Keep the part of a convex polygon closer to a than to b. */
function clip(poly: Point[], a: Point, b: Point): Point[] {
  const nx = b[0] - a[0];
  const ny = b[1] - a[1];
  const d = (nx * (a[0] + b[0]) + ny * (a[1] + b[1])) / 2;
  const out: Point[] = [];
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i];
    const q = poly[(i + 1) % poly.length];
    const sp = p[0] * nx + p[1] * ny - d;
    const sq = q[0] * nx + q[1] * ny - d;
    if (sp <= 0) out.push(p);
    if (sp < 0 !== sq < 0 && sp !== sq) {
      const t = sp / (sp - sq);
      out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]);
    }
  }
  return out;
}

function roundedOutline(w: number, h: number, r: number): Point[] {
  const pts: Point[] = [];
  for (const [cx, cy, a0] of [[w / 2 - r, h / 2 - r, 0], [-w / 2 + r, h / 2 - r, 1], [-w / 2 + r, -h / 2 + r, 2], [w / 2 - r, -h / 2 + r, 3]]) {
    for (let i = 0; i <= 5; i++) {
      const a = (a0 + i / 5) * (Math.PI / 2);
      pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
    }
  }
  return pts;
}

/**
 * Real fractures radiate: small cells at the impact, long splinters further
 * out. Seeding Voronoi sites on jittered rings gives that for free.
 */
function shatter(hits: Point[]): { cell: Point[]; site: Point; near: number }[] {
  const outline = roundedOutline(GLASS_W, GLASS_H, 0.42);
  if (!hits.length) return [{ cell: outline, site: [0, 0], near: 1 }];
  const sites: Point[] = [];
  hits.forEach(([hx, hy], n) => {
    const r = rng(Math.floor((hx * 97 + hy * 57 + n * 13) * 100));
    let radius = 0.07;
    for (let ring = 0; ring < 9; ring++) {
      const spokes = 9 + Math.floor(r() * 4) + (ring > 5 ? 3 : 0);
      const phase = r() * 6.28;
      for (let i = 0; i < spokes; i++) {
        const a = phase + (i / spokes) * Math.PI * 2 + (r() - 0.5) * 0.3;
        const d = radius * (0.8 + r() * 0.45);
        const p: Point = [hx + Math.cos(a) * d, hy + Math.sin(a) * d];
        const crowded = n > 0 && sites.some((s) => Math.hypot(s[0] - p[0], s[1] - p[1]) < 0.09);
        if (!crowded && Math.abs(p[0]) < GLASS_W / 2 + 0.2 && Math.abs(p[1]) < GLASS_H / 2 + 0.2) sites.push(p);
      }
      radius *= 1.62;
    }
  });
  return sites
    .map((site, i) => {
      let cell = outline;
      for (let j = 0; j < sites.length && cell.length > 2; j++) if (j !== i) cell = clip(cell, site, sites[j]);
      const near = Math.min(...hits.map((h) => Math.hypot(h[0] - site[0], h[1] - site[1])));
      return { cell, site, near };
    })
    .filter((s) => s.cell.length > 2);
}

const vertex = /* glsl */ `
  attribute vec3 aCenter;
  attribute vec4 aSeed;
  attribute float aEdge;
  uniform float uBreak;
  uniform float uTime;
  uniform float uSettle;
  uniform vec2 uPointer;
  varying vec3 vN;
  varying vec3 vView;
  varying float vEdge;
  varying float vSeed;
  varying vec2 vUvw;

  mat3 spin(vec3 a, float t) {
    float c = cos(t), s = sin(t), k = 1.0 - c;
    return mat3(a.x*a.x*k + c, a.x*a.y*k + a.z*s, a.x*a.z*k - a.y*s,
                a.x*a.y*k - a.z*s, a.y*a.y*k + c, a.y*a.z*k + a.x*s,
                a.x*a.z*k + a.y*s, a.y*a.z*k - a.x*s, a.z*a.z*k + c);
  }

  void main() {
    vec3 axis = normalize(aSeed.xyz - 0.5 + vec3(0.001));
    // Cracked: every piece leans by a degree or two. That is what makes it glitter.
    float lean = uSettle * (0.035 + aSeed.w * 0.05);
    // Broken: near pieces leave first, everything comes past the camera
    float b = clamp(uBreak * 1.55 - aSeed.w * 0.35, 0.0, 1.3);
    float fly = b * b;
    mat3 m = spin(axis, lean + fly * (3.0 + aSeed.x * 9.0) + uTime * 0.35 * min(b, 1.0));
    vec3 local = m * (position - aCenter);
    vec2 away = aCenter.xy + (aSeed.xy - 0.5) * 1.6;
    vec3 p = aCenter + local;
    p.xy += away * fly * (1.1 + aSeed.y * 2.2);
    p.z += fly * (2.0 + aSeed.z * 11.0);
    p.y -= fly * fly * 0.9;
    vN = normalMatrix * (m * normal);
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    vView = -mv.xyz;
    vEdge = aEdge;
    vSeed = aSeed.w;
    vUvw = position.xy;
    gl_Position = projectionMatrix * mv;
  }
`;

const fragment = /* glsl */ `
  uniform float uSettle;
  uniform float uBreak;
  uniform float uDay;
  uniform float uFaint;
  uniform vec2 uPointer;
  uniform vec3 uTintA;
  varying vec3 vN;
  varying vec3 vView;
  varying float vEdge;
  varying float vSeed;
  varying vec2 vUvw;

  // A photographer's studio, described in one function
  vec3 studio(vec3 r) {
    float strip = smoothstep(0.42, 0.5, r.y + r.x * 0.35) * smoothstep(0.74, 0.62, r.y + r.x * 0.35);
    float big = smoothstep(0.3, 0.75, r.x * 0.55 + r.y * 0.35 + 0.18);
    float under = smoothstep(-0.5, -0.95, r.y);
    return vec3(1.0) * strip * 1.5 + vec3(0.86, 0.96, 0.95) * big * 0.5 + vec3(1.0, 0.72, 0.6) * under * 0.4;
  }

  void main() {
    vec3 n = normalize(vN);
    if (!gl_FrontFacing) n = -n;
    vec3 v = normalize(vView);
    vec3 r = reflect(-v, n);
    r.xy += uPointer * vec2(-0.28, 0.2);
    float f = 0.05 + 0.95 * pow(1.0 - max(dot(n, v), 0.0), 5.0);
    vec3 env = studio(r);
    // Crack lines: bright on the lit side, glass-green in the thickness
    float line = (1.0 - smoothstep(0.0, 0.016 + 0.01 * vSeed, vEdge)) * uSettle;
    float hair = (1.0 - smoothstep(0.0, 0.05, vEdge)) * uSettle;
    vec3 col = env * (0.22 + f * 1.3) + vec3(1.0) * line * (0.35 + 0.65 * vSeed) + uTintA * hair * 0.35;
    line *= 1.0 - uFaint * 0.74;
    hair *= 1.0 - uFaint * 0.6;
    float a = env.r * (0.055 + f) + line * 0.85 + hair * 0.16 + 0.025 + 0.05 * smoothstep(0.0, 0.3, uBreak);
    gl_FragColor = vec4(col, clamp(a, 0.0, 1.0) * uDay);
  }
`;

/** The cover glass. Tap to crack it, scroll to send it past the camera. */
export class Glass {
  readonly mesh: THREE.Mesh;
  readonly uniforms = {
    uBreak: { value: 0 },
    uSettle: { value: 0 },
    uTime: { value: 0 },
    uDay: { value: 1 },
    /** Cracks fade back while someone is trying to see past them. */
    uFaint: { value: 0 },
    uPointer: { value: new THREE.Vector2() },
    uTintA: { value: new THREE.Color("#8fd6c4") },
  };
  readonly hits: Point[] = [];

  constructor() {
    const material = new THREE.ShaderMaterial({
      vertexShader: vertex,
      fragmentShader: fragment,
      uniforms: this.uniforms,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.mesh = new THREE.Mesh(this.build(), material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 10;
  }

  hit(x: number, y: number) {
    if (this.hits.length >= 6) this.hits.splice(1, 1);
    this.hits.push([x, y]);
    this.mesh.geometry.dispose();
    this.mesh.geometry = this.build();
    this.uniforms.uSettle.value = 1;
  }

  /** Good as new. */
  heal() {
    this.hits.length = 0;
    this.mesh.geometry.dispose();
    this.mesh.geometry = this.build();
    this.uniforms.uSettle.value = 0;
  }

  private build() {
    const pos: number[] = [];
    const nor: number[] = [];
    const cen: number[] = [];
    const seed: number[] = [];
    const edge: number[] = [];
    const far = Math.hypot(GLASS_W, GLASS_H) / 2;
    for (const { cell, site, near } of shatter(this.hits)) {
      const cx = cell.reduce((s, p) => s + p[0], 0) / cell.length;
      const cy = cell.reduce((s, p) => s + p[1], 0) / cell.length;
      const r = rng(Math.floor((site[0] * 311 + site[1] * 173) * 1000));
      const s = [r(), r(), r(), Math.min(1, near / far)];
      const push = (x: number, y: number, z: number, nx: number, ny: number, nz: number, e: number) => {
        pos.push(x, y, z);
        nor.push(nx, ny, nz);
        cen.push(cx, cy, 0);
        seed.push(...s);
        edge.push(e);
      };
      for (let i = 0; i < cell.length; i++) {
        const a = cell[i];
        const b = cell[(i + 1) % cell.length];
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
        // Height of this fan triangle = distance from the centre to the edge
        const d = Math.abs((b[0] - a[0]) * (a[1] - cy) - (a[0] - cx) * (b[1] - a[1])) / len;
        push(cx, cy, THICK / 2, 0, 0, 1, d);
        push(a[0], a[1], THICK / 2, 0, 0, 1, 0);
        push(b[0], b[1], THICK / 2, 0, 0, 1, 0);
        const nx = (b[1] - a[1]) / len;
        const ny = -(b[0] - a[0]) / len;
        push(a[0], a[1], THICK / 2, nx, ny, 0, 0.02);
        push(a[0], a[1], -THICK / 2, nx, ny, 0, 0.02);
        push(b[0], b[1], -THICK / 2, nx, ny, 0, 0.02);
        push(a[0], a[1], THICK / 2, nx, ny, 0, 0.02);
        push(b[0], b[1], -THICK / 2, nx, ny, 0, 0.02);
        push(b[0], b[1], THICK / 2, nx, ny, 0, 0.02);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute("aCenter", new THREE.Float32BufferAttribute(cen, 3));
    g.setAttribute("aSeed", new THREE.Float32BufferAttribute(seed, 4));
    g.setAttribute("aEdge", new THREE.Float32BufferAttribute(edge, 1));
    return g;
  }
}
