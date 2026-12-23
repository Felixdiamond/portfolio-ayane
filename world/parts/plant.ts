import * as THREE from "three";
import { Kit, Little, box, cyl, film, hose, loose, turned, type V3 } from "../kit";
import { drawText } from "../font5x7";
import { clamp, damp, lerp, rng, smooth } from "../math";
import { weather } from "../surface";
import type { Part, Site } from "./site";

/** What it says, wettest last. The page says the same, so keep them together. */
export const MOODS: [number, string, string][] = [
  [0.2, "HELLO?|ANYONE?", "Hello? Anyone?"],
  [0.45, "THIRSTY.", "Thirsty."],
  [0.8, "COMFY.|THANKS.", "Comfortable."],
  [2, "THRIVING.|THANK YOU.", "Thriving, thank you."],
];
export const moodAt = (wet: number) => MOODS.find(([to]) => wet < to)!;

/** Azimuth, reach, height, size, and how early it opens. The last one is new growth. */
const LEAVES = [
  { turn: -1.05, out: 0.54, up: 0.6, size: 0.56, late: 0 },
  { turn: -0.5, out: 0.46, up: 0.86, size: 0.62, late: 0 },
  { turn: 0.75, out: 0.5, up: 1.08, size: 0.6, late: 0 },
  { turn: 2.2, out: 0.56, up: 0.92, size: 0.62, late: 0 },
  { turn: 3.5, out: 0.52, up: 0.7, size: 0.56, late: 0 },
  { turn: -1.9, out: 0.34, up: 1.1, size: 0.56, late: 0 },
  { turn: 1.75, out: 0.6, up: 0.6, size: 0.5, late: 0 },
  { turn: -2.9, out: 0.24, up: 1.38, size: 0.5, late: 1 },
];
/** Where each finger of a leaf meets the edge: angle, and distance from the heart of the leaf. */
const EDGE: [number, number][] = [[-1.32, 0.4], [-0.72, 0.53], [-0.16, 0.56], [0.34, 0.56], [0.82, 0.6], [1.571, 0.84]];
const HEART = 0.2;
const ACROSS = 5;
const OUT = 8;

/** A stalk: this many rings, of this many sides. */
const STEPS = 14;
const SIDES = 7;

/** One flat leaf, tip along +y, midrib on x = 0. Splits are real gaps, so the light comes through them. */
function blade() {
  const pos: number[] = [];
  const at: number[] = [];
  const index: number[] = [];
  const rib = (j: number) => lerp(-0.02, 0.84, Math.pow(j / (EDGE.length - 1), 1.25));
  const rim = (j: number) => {
    const i = Math.min(EDGE.length - 2, Math.floor(j));
    const t = j - i;
    const a = lerp(EDGE[i][0], EDGE[i + 1][0], t);
    // Fingers bulge between the splits
    const r = lerp(EDGE[i][1], EDGE[i + 1][1], smooth(t));
    return [Math.cos(a) * r, HEART + Math.sin(a) * r];
  };
  for (const side of [-1, 1]) for (let f = 0; f < EDGE.length - 1; f++) {
    const base = pos.length / 3;
    const last = f === EDGE.length - 2;
    for (let o = 0; o <= OUT; o++) for (let a = 0; a <= ACROSS; a++) {
      const v = o / OUT;
      const u = a / ACROSS;
      // Whole near the rib; past halfway each finger is on its own, and rounds off at the end
      const gap = smooth(clamp((v - 0.42) / 0.5)) * 0.15;
      const round = Math.sqrt(1 - Math.pow(Math.abs(u * 2 - 1), 2.6)) * 0.17;
      const w = f + lerp(gap * (f ? 1 : 0.4), 1 - (last ? 0 : gap), u);
      const [ex, ey] = rim(w);
      const y0 = rib(w);
      const k = v * (0.86 + (last && u > 0.9 ? 0.14 : round * 0.82));
      // Veins leave the rib forwards and curve out
      const c = Math.sin(v * Math.PI) * 0.05;
      const x = ex * k;
      const y = lerp(y0, ey, k) + c;
      pos.push(x * side, y, 0);
      at.push(u, v, side * (f + 1));
    }
    const row = ACROSS + 1;
    for (let o = 0; o < OUT; o++) for (let a = 0; a < ACROSS; a++) {
      const p = base + o * row + a;
      if (side > 0) index.push(p, p + row, p + 1, p + 1, p + row, p + row + 1);
      else index.push(p, p + 1, p + row, p + 1, p + row + 1, p + row);
    }
  }
  return { pos, at, index };
}

/** U3: a monstera with something to say, and the station that says it. */
export class Plant implements Part {
  /** 0 parched, 1 looked after. */
  private wet = 0.6;
  private want = 0.6;
  private flat = blade();
  private leaves = new THREE.BufferGeometry();
  private stems = new THREE.BufferGeometry();
  private turn = 0;
  private leaf: THREE.MeshPhysicalMaterial;
  private soil: THREE.MeshStandardMaterial;
  private oled = new Little(64, 36, 0.41, 4);
  private wind = 0;
  private drops: { mesh: THREE.Mesh; v: number }[] = [];
  private pouring = 0;
  private drawn = -1;
  private stale = true;

  constructor(private site: Site) {
    const { root, mats, fine } = site;
    const kit = new Kit();

    /* Terracotta */
    const clay = weather(new THREE.MeshStandardMaterial({ color: "#a4502c", roughness: 0.86 }), { bump: 0.35, bumpScale: 70, smudge: 0.3, smudgeScale: 3.4 });
    const pot = new THREE.Mesh(turned([[0.22, 0.05], [0.235, 0.05], [0.325, 0.42], [0.36, 0.425], [0.372, 0.44], [0.376, 0.55], [0.364, 0.566], [0.335, 0.566], [0.326, 0.55], [0.312, 0.44]], 72), clay);
    const saucer = new THREE.Mesh(turned([[0, 0.012], [0.3, 0.012], [0.35, 0.06], [0.366, 0.062], [0.366, 0.05], [0.31, 0], [0, 0]].reverse() as [number, number][], 64), clay);
    for (const m of [pot, saucer]) {
      m.castShadow = m.receiveShadow = true;
      root.add(m);
    }
    /* Soil, with the white bits that keep it open */
    const ground = new THREE.CircleGeometry(0.325, 40, 0, Math.PI * 2);
    const heap = new THREE.PlaneGeometry(0.66, 0.66, 26, 26);
    ground.dispose();
    const p = heap.attributes.position;
    const random = rng(12);
    for (let i = 0; i < p.count; i++) {
      const r = Math.hypot(p.getX(i), p.getY(i));
      const k = Math.min(1, 0.324 / Math.max(r, 1e-4));
      p.setXYZ(i, p.getX(i) * k, p.getY(i) * k, 0.49 + (1 - Math.min(1, r / 0.32)) * 0.035 + random() * 0.022);
    }
    heap.computeVertexNormals();
    this.soil = weather(new THREE.MeshStandardMaterial({ color: "#3a241a", roughness: 1 }), { bump: 2.2, bumpScale: 46, smudge: 0.2 });
    const earth = new THREE.Mesh(heap, this.soil);
    earth.receiveShadow = true;
    root.add(earth);
    for (let i = 0; i < 46; i++) {
      const a = random() * 6.28;
      const r = Math.sqrt(random()) * 0.29;
      kit.add("paint", new THREE.IcosahedronGeometry(0.009 + random() * 0.013, 0), Math.cos(a) * r, Math.sin(a) * r, 0.512 + (1 - r / 0.32) * 0.03, [random() * 3, random() * 3, 0], random() < 0.6 ? "#cfc8ba" : "#4a3327");
    }

    /* The probe: steel in the ground, and a lead over the rim */
    kit.within([-0.15, -0.19, 0.5], [0.12, -0.1, 0.35], () => {
      kit.add("paint", box(0.2, 0.075, 0.17, 0.018), 0, 0, 0.16, undefined, "#15181a");
      kit.add("paint", box(0.202, 0.077, 0.03, 0.01), 0, 0, 0.13, undefined, "#c8541f");
      for (let i = 0; i < 5; i++) kit.add("steel", cyl(0.0085, 0.16, 10), -0.076 + i * 0.038, 0, 0.01);
    });
    kit.add("paint", hose(loose([[-0.17, -0.2, 0.74], [-0.2, -0.22, 0.86], [-0.33, -0.31, 0.84], [-0.43, -0.38, 0.6], [-0.48, -0.36, 0.2], [-0.58, -0.3, 0.03], [-0.8, -0.27, 0.03], [-0.93, -0.2, 0.08], [-0.945, -0.16, 0.2]]), 0.0165, 90, 9), 0, 0, 0, undefined, "#1a1c1e");

    /* The station: a post, a box with a face, and its own small sun-catcher */
    const at: V3 = [-0.92, -0.16, 0];
    const turn: V3 = [0, 0, -0.22];
    kit.within(at, turn, () => {
      kit.add("lid", cyl(0.14, 0.02, 40), 0, 0.02, 0.01);
      kit.add("steel", cyl(0.016, 0.76, 16), 0, 0.05, 0.38);
      kit.add("paint", box(0.5, 0.13, 0.36, 0.04), 0, 0, 0.42, undefined, "#dedbd2");
      kit.add("paint", box(0.45, 0.02, 0.28, 0.02), 0, -0.061, 0.43, undefined, "#15181a");
      for (const x of [-0.21, 0.21]) for (const z of [0.272, 0.568]) kit.add("steel", new THREE.CylinderGeometry(0.012, 0.012, 0.012, 14), x, -0.065, z);
      kit.add("paint", cyl(0.024, 0.05, 18), -0.03, 0, 0.225, undefined, "#1a1c1e");
      kit.within([0, 0.05, 0.8], [0.95, 0, 0], () => {
        kit.add("lid", box(0.44, 0.3, 0.02, 0.008));
        kit.add("gloss", box(0.41, 0.27, 0.01, 0.004), 0, 0, 0.009, undefined, "#13245c");
        for (let i = 1; i < 5; i++) kit.add("metal", box(0.003, 0.27, 0.004, 0.001), -0.205 + i * 0.082, 0, 0.0135);
        for (let i = 1; i < 3; i++) kit.add("metal", box(0.41, 0.005, 0.004, 0.001), 0, -0.135 + i * 0.09, 0.0135);
      });
    });
    const face = new THREE.Group();
    face.position.set(...at);
    face.rotation.z = turn[2];
    this.oled.mesh.rotation.x = Math.PI / 2;
    this.oled.mesh.position.set(0, -0.0725, 0.43);
    this.oled.material.emissiveIntensity = 1.7;
    face.add(this.oled.mesh);
    root.add(face);
    kit.build(mats, root);

    /* Leaves: all of them in one mesh, bent by hand every time something changes */
    const n = this.flat.pos.length / 3;
    const rest = new Float32Array(n * LEAVES.length * 3);
    const vein = new Float32Array(n * LEAVES.length * 3);
    const index: number[] = [];
    LEAVES.forEach((_, l) => {
      rest.set(this.flat.pos.map((v, i) => (i % 3 === 2 ? l * 0.7 : v)), l * n * 3);
      vein.set(this.flat.at, l * n * 3);
      for (const i of this.flat.index) index.push(i + l * n);
    });
    this.leaves.setAttribute("position", new THREE.BufferAttribute(new Float32Array(n * LEAVES.length * 3), 3).setUsage(THREE.DynamicDrawUsage));
    this.leaves.setAttribute("normal", new THREE.BufferAttribute(new Float32Array(n * LEAVES.length * 3), 3).setUsage(THREE.DynamicDrawUsage));
    this.leaves.setAttribute("aRest", new THREE.BufferAttribute(rest, 3));
    this.leaves.setAttribute("aVein", new THREE.BufferAttribute(vein, 3));
    this.leaves.setIndex(index);
    this.leaf = weather(new THREE.MeshPhysicalMaterial({ color: "#1f5a26", roughness: 0.56, side: THREE.DoubleSide, clearcoat: 0.18, clearcoatRoughness: 0.42, specularIntensity: 0.6 }), {
      bump: 0.1,
      bumpScale: 40,
      smudge: 0.1,
      extra: (s) => {
        s.vertexShader = s.vertexShader
          .replace("varying vec3 vWear;", "varying vec3 vWear; attribute vec3 aRest; attribute vec3 aVein; varying vec3 vVein;")
          .replace("vWear = position;", "vWear = aRest; vVein = aVein;");
        s.fragmentShader = s.fragmentShader
          .replace("varying vec3 vWear;", "varying vec3 vWear; varying vec3 vVein; float vVeins;")
          .replace(
            "#include <color_fragment>",
            `#include <color_fragment>
            float mid = smoothstep(0.016, 0.004, abs(vWear.x));
            float main_ = smoothstep(0.1, 0.02, abs(vVein.x - 0.5)) * smoothstep(1.0, 0.7, vVein.y);
            float small = smoothstep(0.3, 0.05, abs(fract(vVein.y * 7.0 + abs(vVein.x - 0.5) * 3.0) - 0.5) * 2.0) * 0.35;
            vVeins = max(mid, max(main_, small));
            diffuseColor.rgb *= 0.78 + 0.4 * wFbm(vWear * 9.0);
            diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 1.9 + vec3(0.015, 0.03, 0.005), vVeins * 0.75);`
          )
          // Sun on the far side of a leaf comes through it, warmer and greener than it went in
          .replace(
            "#include <lights_fragment_end>",
            `#include <lights_fragment_end>
            #if NUM_DIR_LIGHTS > 0
            {
              vec3 through = vec3(0.0);
              #pragma unroll_loop_start
              for (int i = 0; i < NUM_DIR_LIGHTS; i++) { through += saturate(dot(-normal, directionalLights[i].direction)) * mix(vec3(dot(directionalLights[i].color, vec3(0.45))), directionalLights[i].color, 0.45); }
              #pragma unroll_loop_end
              vec3 juice = diffuseColor.rgb / max(0.02, max(diffuseColor.r, diffuseColor.g));
              reflectedLight.directDiffuse += (juice * vec3(0.9, 1.0, 0.5) + vec3(0.1, 0.03, 0.0)) * through * (0.085 - vVeins * 0.055);
            }
            #endif`
          );
      },
    });
    const crown = new THREE.Mesh(this.leaves, this.leaf);
    crown.castShadow = crown.receiveShadow = true;
    crown.frustumCulled = false;
    root.add(crown);
    const green = weather(new THREE.MeshStandardMaterial({ color: "#5d8a3a", roughness: 0.5 }), { smudge: 0.2 });
    const ring: number[] = [];
    LEAVES.forEach((_, l) => {
      for (let j = 0; j < STEPS; j++) for (let k = 0; k < SIDES; k++) {
        const at = (a: number, b: number) => (l * (STEPS + 1) + a) * SIDES + (b % SIDES);
        ring.push(at(j, k), at(j, k + 1), at(j + 1, k), at(j, k + 1), at(j + 1, k + 1), at(j + 1, k));
      }
    });
    for (const name of ["position", "normal"]) this.stems.setAttribute(name, new THREE.BufferAttribute(new Float32Array(LEAVES.length * (STEPS + 1) * SIDES * 3), 3).setUsage(THREE.DynamicDrawUsage));
    this.stems.setIndex(ring);
    const stalks = new THREE.Mesh(this.stems, green);
    stalks.castShadow = stalks.receiveShadow = true;
    stalks.frustumCulled = false;
    root.add(stalks);

    const bead = new THREE.SphereGeometry(0.014, 8, 6).scale(0.7, 0.7, 1.7);
    const water = film({ color: "#d9f1ff", roughness: 0.04, clearcoat: 1, depthWrite: true, opacity: 0.75, envMapIntensity: 2.5, emissive: "#8fd4ff", emissiveIntensity: 0.25 });
    for (let i = 0; i < (fine ? 40 : 24); i++) {
      const mesh = new THREE.Mesh(bead, water);
      mesh.visible = false;
      this.drops.push({ mesh, v: 0 });
      root.add(mesh);
    }
    this.bend(0);
  }

  trigger(value?: number | boolean) {
    const next = typeof value === "number" ? value : this.want > 0.5 ? 0.05 : 1;
    if (next > this.want + 0.004) this.pouring = Math.min(1.1, this.pouring + 0.2 + (next - this.want) * 1.6);
    this.want = next;
  }

  /** Where every leaf is right now, given how it feels. Or every other leaf: a breeze is slow, and nobody is counting. */
  private bend(time: number, half?: number) {
    const { flat, leaves, wet } = this;
    const pos = leaves.attributes.position as THREE.BufferAttribute;
    const n = flat.pos.length / 3;
    const dry = 1 - smooth(clamp(wet / 0.72));
    const m = new THREE.Matrix4();
    const v = new THREE.Vector3();
    const X = new THREE.Vector3();
    const Y = new THREE.Vector3();
    const Z = new THREE.Vector3();
    const stem = this.stems.attributes;
    const along = new THREE.Vector3();
    LEAVES.forEach((l, i) => {
      if (half !== undefined && i % 2 !== half) return;
      const open = l.late ? smooth(clamp((wet - 0.55) / 0.4)) : 1;
      const sway = Math.sin(time * 1.1 + i * 1.9) * 0.018 * (1 + this.wind * 5) + Math.sin(time * 7.3 + i) * 0.012 * this.wind;
      const c = Math.cos(l.turn + sway);
      const s = Math.sin(l.turn + sway);
      const up = l.up * lerp(1, 0.6, dry) * (l.late ? lerp(0.62, 1, open) : 1);
      const out = l.out * lerp(1, 1.16, dry) * (l.late ? lerp(0.25, 1, open) : 1);
      /* Stalk: straight up when it can, over the rim when it cannot */
      const z0 = 0.5;
      const tip: V3 = [c * out, s * out, z0 + up * lerp(1, 0.86, dry) + sway * 0.5];
      const mid: V3 = [c * out * lerp(0.34, 0.5, dry), s * out * lerp(0.34, 0.5, dry), z0 + up * lerp(0.72, 0.98, dry)];
      const curve = loose([[c * 0.03, s * 0.03, z0 - 0.02], [c * out * 0.12, s * out * 0.12, z0 + up * 0.36], mid, tip]);
      const thick = 0.0165 * (0.7 + l.size * 0.5);
      const line = curve.getPoints(STEPS);
      line.forEach((p, j) => {
        // A stalk only ever bends in one plane, so one side of it always faces the same way
        along.subVectors(line[Math.min(STEPS, j + 1)], line[Math.max(0, j - 1)]).normalize();
        X.set(s, -c, 0);
        Z.crossVectors(along, X);
        for (let k = 0; k < SIDES; k++) {
          const a = (k / SIDES) * Math.PI * 2;
          v.copy(X).multiplyScalar(Math.cos(a)).addScaledVector(Z, Math.sin(a));
          const at = (i * (STEPS + 1) + j) * SIDES + k;
          stem.normal.setXYZ(at, v.x, v.y, v.z);
          stem.position.setXYZ(at, p.x + v.x * thick, p.y + v.y * thick, p.z + v.z * thick);
        }
      });
      /* Blade: faces up and out, hangs when it is thirsty */
      const hang = lerp(-0.12 - (1.1 - l.up) * 0.25, -1.28, dry) * (l.late ? lerp(-1.1, 1, open) : 1);
      Y.set(c * Math.cos(hang), s * Math.cos(hang), Math.sin(hang));
      X.set(s, -c, 0);
      Z.crossVectors(X, Y);
      m.makeBasis(X, Y, Z).setPosition(...tip);
      const size = l.size * (l.late ? lerp(0.72, 1, open) : 1);
      // A new leaf is rolled up like a letter. An old dry one tries to be
      const curl = l.late ? lerp(8.5, 0.55, open) + dry * 2 : lerp(0.55, 2.7, dry);
      for (let k = 0; k < n; k++) {
        const x = flat.pos[k * 3];
        const y = flat.pos[k * 3 + 1];
        const a = x * curl;
        const u = flat.at[k * 3];
        const o = flat.at[k * 3 + 1];
        const rx = Math.abs(curl) < 0.01 ? x : Math.sin(a) / curl;
        const lift = (1 - Math.cos(a)) / curl;
        // Tips bow under their own weight; each finger is a shallow trough
        const bow = -Math.pow(Math.max(0, y), 2) * lerp(0.3, 0.5, dry) - o * o * 0.07;
        const trough = -Math.sin(u * Math.PI) * 0.022 * Math.sin(Math.min(1, o * 1.4) * Math.PI * 0.8);
        v.set(rx, y - 0.12, lift + bow + trough).multiplyScalar(size).applyMatrix4(m);
        pos.setXYZ(i * n + k, v.x, v.y, v.z);
      }
    });
    pos.needsUpdate = stem.position.needsUpdate = stem.normal.needsUpdate = true;
    this.shade(half);
  }

  /** Normals for the leaves that moved. */
  private shade(half?: number) {
    const p = this.leaves.attributes.position.array;
    const normal = this.leaves.attributes.normal as THREE.BufferAttribute;
    const o = normal.array;
    const { index } = this.flat;
    const n = this.flat.pos.length / 3;
    LEAVES.forEach((_, l) => {
      if (half !== undefined && l % 2 !== half) return;
      const from = l * n;
      o.fill(0, from * 3, (from + n) * 3);
      for (let i = 0; i < index.length; i += 3) {
        const a = (from + index[i]) * 3;
        const b = (from + index[i + 1]) * 3;
        const c = (from + index[i + 2]) * 3;
        const ux = p[c] - p[b], uy = p[c + 1] - p[b + 1], uz = p[c + 2] - p[b + 2];
        const wx = p[a] - p[b], wy = p[a + 1] - p[b + 1], wz = p[a + 2] - p[b + 2];
        const x = uy * wz - uz * wy, y = uz * wx - ux * wz, z = ux * wy - uy * wx;
        for (const k of [a, b, c]) {
          o[k] += x;
          o[k + 1] += y;
          o[k + 2] += z;
        }
      }
      for (let k = from * 3; k < (from + n) * 3; k += 3) {
        const len = Math.hypot(o[k], o[k + 1], o[k + 2]) || 1;
        o[k] /= len;
        o[k + 1] /= len;
        o[k + 2] /= len;
      }
    });
    normal.needsUpdate = true;
  }

  /** The fan is only one part along. */
  breeze(speed: number) {
    this.wind = speed;
  }

  update(dt: number, time: number, near: number) {
    if (near < 0.02 && !this.stale) return false;
    const before = this.wet;
    this.wet = damp(this.wet, this.want, this.want > this.wet ? 1.5 : 1.1, dt);
    const moving = Math.abs(before - this.wet) > 1e-4;
    this.turn ^= 1;
    this.bend(time, moving || this.stale ? undefined : this.turn);
    this.stale = false;
    const { wet } = this;
    const dry = 1 - smooth(clamp(wet / 0.72));
    this.leaf.color.setRGB(lerp(0.022, 0.2, dry), lerp(0.13, 0.15, dry), lerp(0.028, 0.03, dry));
    this.soil.color.setRGB(lerp(0.075, 0.012, wet), lerp(0.036, 0.007, wet), lerp(0.02, 0.005, wet));
    this.soil.roughness = lerp(1, 0.42, wet);

    /* Rain, a very small amount of it */
    this.pouring = Math.max(0, this.pouring - dt);
    for (const d of this.drops) {
      const { position: p } = d.mesh;
      if (d.mesh.visible) {
        d.v += dt * 5.5;
        p.z -= d.v * dt;
        d.mesh.visible = p.z > 0.5;
      } else if (this.pouring > 0 && Math.random() < dt * 9) {
        const a = Math.random() * 6.28;
        const r = Math.sqrt(Math.random()) * 0.3;
        p.set(Math.cos(a) * r, Math.sin(a) * r, 2.3 + Math.random() * 0.5);
        d.v = 0.6;
        d.mesh.visible = true;
      }
    }

    const percent = Math.round(wet * 100);
    const blink = Math.floor(time * 2);
    if (percent * 1000 + (blink % 1000) !== this.drawn) {
      this.drawn = percent * 1000 + (blink % 1000);
      const mood = moodAt(this.want)[1];
      this.oled.draw("#ffe2bd", (ctx) => {
        /* Two eyes, because it is rude to talk without looking at someone */
        const shut = blink % 9 === 0;
        const low = wet < 0.45;
        for (const x of [8, 19]) ctx.fillRect(x, shut ? 8 : low ? 6 : 4, 5, shut ? 1 : low ? 4 : 7);
        if (wet > 0.8) for (const [x, y] of [[11, 14], [12, 15], [13, 15], [14, 15], [15, 15], [16, 15], [17, 15], [18, 15], [19, 15], [20, 14]]) ctx.fillRect(x, y, 1, 1);
        else ctx.fillRect(13, 15, 6, 1);
        drawText(ctx, `${percent}%`, 34, 3);
        // The other two things it can taste
        if (blink % 12 < 7) drawText(ctx, "PH6.5", 34, 12);
        else [0.8, 0.45, 0.65].forEach((v, i) => ctx.fillRect(35 + i * 9, 19 - Math.round(v * 8), 6, Math.round(v * 8)));
        mood.split("|").forEach((line, i) => drawText(ctx, line, 2, 20 + i * 9));
      });
    }
    return moving || this.pouring > 0 || Math.floor(time * 12) % 2 === 0;
  }
}
