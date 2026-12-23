import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { Breadboard, Kit, bent, box, cyl, dip, film, hose, loose, print, type V3 } from "../kit";
import { clamp, damp, rng, smooth } from "../math";
import { weather } from "../surface";
import type { Part, Site } from "./site";

const XOR = 2;
const AND = 11;
const OR = 20;
type Hole = [number, number];
type Net = { name: string; color: string; wires: Hole[][] };

/**
 * Two XORs, two ANDs, an OR, wired to the real pins of a 74HC86, 08 and 32.
 * Columns and rows are holes on the breadboard; each net keeps to a lane.
 */
const NETS: Net[] = [
  { name: "a", color: "#e3a21f", wires: [[[2, -9.7], [2, -5.5]], [[2, -5.5], [11, -5.5]]] },
  { name: "b", color: "#2f7fd0", wires: [[[3, -9.7], [3, -4.5]], [[3, -4.5], [12, -4.5]]] },
  { name: "c", color: "#efe9dc", wires: [[[6, -9.7], [6, -5.5]], [[6, -6.6], [15, -6.6], [15, -5.5]]] },
  { name: "x", color: "#4c9b45", wires: [[[4, -2.5], [5, -2.5]], [[5, -3.5], [14, -3.5]]] },
  { name: "g", color: "#d9571d", wires: [[[13, -2.5], [20, -2.5]]] },
  { name: "p", color: "#8457b8", wires: [[[16, -3.5], [21, -3.5]]] },
  { name: "sum", color: "#f0b27a", wires: [[[7, -5.5], [7, -7.2], [28.6, -7.2], [28.6, 3.2]]] },
  { name: "carry", color: "#c23a2a", wires: [[[22, -4.5], [26.9, -4.5], [26.9, -3.6]]] },
  { name: "vcc", color: "#a3201a", wires: [XOR, AND, OR].map((c) => [[c, 2.5], [c, 8.5]] as Hole[]) },
  { name: "gnd", color: "#16181a", wires: [XOR, AND, OR].map((c) => [[c + 6, -2.5], [c + 6, -8.5]] as Hole[]) },
];
const LAMPS: { name: "sum" | "carry"; at: Hole; text: string }[] = [
  { name: "carry", at: [26.9, -2.2], text: "C" },
  { name: "sum", at: [28.0, 4], text: "S" },
];
const TILT = 0.5;

/** U6: a full adder. Wires that carry a 1 glow, so you can watch it think. */
export class Adder implements Part {
  private bits = [true, false, true];
  private nets: { name: string; mesh: THREE.Mesh; glow: THREE.MeshStandardMaterial }[] = [];
  private lamps: Record<string, THREE.MeshStandardMaterial> = {};
  private levers: THREE.Group[] = [];
  private tidy = 0;

  constructor(private site: Site) {
    const { root, mats, fine } = site;
    const bb = new Breadboard(30, 0.0585);
    const desk = new THREE.Group();
    const wedge = Math.sin(TILT) * (bb.h / 2);
    desk.position.set(-0.05, 0.28, wedge + 0.03);
    desk.rotation.x = TILT;
    root.add(desk);
    const kit = new Kit();
    bb.build(kit, desk);
    for (const c of [XOR, AND, OR]) dip(kit, bb, c);
    [[XOR, "74HC86"], [AND, "74HC08"], [OR, "74HC32"]].forEach(([c, text]) => {
      const label = print(0.3, 192, 48, (ctx) => {
        ctx.font = '700 40px "JetBrains Mono", monospace';
        ctx.textAlign = "center";
        ctx.fillStyle = "#b9c1c2";
        ctx.fillText(String(text), 96, 38);
      });
      const [x] = bb.hole(Number(c) + 3.2, 0);
      label.position.set(x, 0, bb.top + 0.163);
      desk.add(label);
    });

    /* Wires, twice: how it was, and how it is */
    const random = rng(8);
    const r = 0.0125;
    NETS.forEach((net, n) => {
      const glow = weather(new THREE.MeshStandardMaterial({ color: net.color, roughness: 0.42, emissive: net.color, emissiveIntensity: 0 }), { smudge: 0.15 });
      const wires = net.wires.map((path) => {
        const z = bb.top + 0.016 + (n % 3) * 0.011;
        const flat: V3[] = path.map(([c, w]) => [...bb.hole(c, w), z] as V3);
        const seg = fine ? 54 : 34;
        const g = hose(bent([[flat[0][0], flat[0][1], bb.top - 0.02], ...flat, [flat[flat.length - 1][0], flat[flat.length - 1][1], bb.top - 0.02]], 0.028), r, seg, 7);
        const a = flat[0];
        const b = flat[flat.length - 1];
        const far = Math.hypot(b[0] - a[0], b[1] - a[1]);
        const stray = (k: number): V3 => [
          a[0] + (b[0] - a[0]) * k + (random() - 0.5) * 0.75,
          a[1] + (b[1] - a[1]) * k + (random() - 0.5) * 0.75,
          bb.top + 0.2 + random() * 0.42 + far * 0.12,
        ];
        const mess = hose(loose([[a[0], a[1], bb.top - 0.02], [a[0], a[1], bb.top + 0.13], stray(0.15), stray(0.5), stray(0.85), [b[0], b[1], bb.top + 0.13], [b[0], b[1], bb.top - 0.02]]), r, seg, 7);
        g.morphAttributes.position = [mess.attributes.position as THREE.BufferAttribute];
        g.morphAttributes.normal = [mess.attributes.normal as THREE.BufferAttribute];
        return g;
      });
      const mesh = new THREE.Mesh(mergeGeometries(wires), glow);
      mesh.updateMorphTargets();
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      desk.add(mesh);
      this.nets.push({ name: net.name, mesh, glow });
    });

    /* Two lamps for the answer */
    const glass = film({ color: "#ffb48a", opacity: 0.34, roughness: 0.06, clearcoat: 1, envMapIntensity: 2 });
    for (const l of LAMPS) {
      const [x, y] = bb.hole(...l.at);
      const lit = weather(new THREE.MeshStandardMaterial({ color: "#2a1a14", roughness: 0.3, emissive: "#ff7a35", emissiveIntensity: 0 }));
      this.lamps[l.name] = lit;
      const dome = new THREE.Mesh(new THREE.CapsuleGeometry(0.078, 0.11, 12, 28).rotateX(Math.PI / 2), glass);
      dome.position.set(x, y, bb.top + 0.2);
      const die = new THREE.Mesh(new THREE.CapsuleGeometry(0.032, 0.05, 6, 16).rotateX(Math.PI / 2), lit);
      die.position.copy(dome.position);
      kit.add("gloss", cyl(0.09, 0.022, 28), x, y, bb.top + 0.095, undefined, "#d8854f");
      for (const s of [-1, 1]) kit.add("metal", box(0.016, 0.016, 0.12, 0.002), x + s * 0.03, y, bb.top + 0.03);
      desk.add(die, dome);
    }
    kit.build(mats, desk);

    /* The wedge it leans on, and three proper switches along the front */
    const side = new THREE.Shape();
    side.moveTo(-bb.h * 0.42, 0);
    side.lineTo(bb.h * 0.42, 0);
    side.lineTo(bb.h * 0.42, Math.sin(TILT) * bb.h * 0.9);
    side.lineTo(-bb.h * 0.42, 0.045);
    for (const x of [-0.72, 0.62]) kit.add("paint", new THREE.ExtrudeGeometry(side, { depth: 0.035, bevelEnabled: false }), x, 0.28, 0.005, [Math.PI / 2, Math.PI / 2, 0], "#c8541f");
    const spots = [bb.hole(2, 0)[0] - 0.05, bb.hole(3, 0)[0] + 0.32, bb.hole(6, 0)[0] + 0.53];
    spots.forEach((x, i) => {
      const y = -0.62;
      kit.add("paint", box(0.27, 0.3, 0.16, 0.02), x, y, 0.09, undefined, "#1b1e20");
      kit.add("metal", box(0.2, 0.23, 0.012, 0.004), x, y, 0.174);
      kit.add("steel", cyl(0.052, 0.05, 6), x, y, 0.2);
      kit.add("steel", cyl(0.04, 0.09, 24), x, y, 0.22);
      const lever = new THREE.Group();
      lever.position.set(x, y, 0.25);
      const k = new Kit();
      k.add("steel", cyl(0.016, 0.17, 16, 0.021), 0, 0, 0.09);
      k.add("steel", new THREE.SphereGeometry(0.029, 18, 14), 0, 0, 0.18);
      k.build(mats, lever);
      root.add(lever);
      this.levers.push(lever);
      const hit = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.4, 0.5));
      hit.position.set(x, y, 0.25);
      root.add(hit);
      site.target(hit, { flip: i });
      const label = print(0.2, 96, 48, (ctx) => {
        ctx.font = '700 40px "JetBrains Mono", monospace';
        ctx.textAlign = "center";
        ctx.fillStyle = "#f3f7ee";
        ctx.fillText(["A", "B", "CIN"][i], 48, 38);
      });
      label.position.set(x, y - 0.153, 0.088);
      label.rotation.x = Math.PI / 2;
      root.add(label);
      /* From the switch up into the first hole of its net */
      const net = NETS[i];
      const [hx, hy] = bb.hole(...net.wires[0][0]);
      const edge = new THREE.Vector3(hx, hy, bb.top + 0.02).applyMatrix4(desk.matrix.compose(desk.position, desk.quaternion, desk.scale));
      const lead = new THREE.Mesh(hose(loose([[x, y + 0.14, 0.06], [x, y + 0.2, 0.05], [edge.x, edge.y - 0.09, edge.z - 0.02], [edge.x, edge.y, edge.z]]), r, 26, 7), this.nets[i].glow);
      lead.castShadow = true;
      root.add(lead);
    });
    kit.build(mats, root);
  }

  trigger(value?: number | boolean) {
    if (typeof value === "number") this.bits = [Boolean(value & 1), Boolean(value & 2), Boolean(value & 4)];
  }

  /** What the switches would read if number `i` were flipped. */
  flipped(i: number) {
    return this.bits.reduce((n, b, j) => n + (Number(b !== (i === j)) << j), 0);
  }

  update(dt: number, time: number, near: number) {
    if (near < 0.02) {
      this.tidy = 0;
      return false;
    }
    const [a, b, c] = this.bits;
    const x = a !== b;
    const g = a && b;
    const p = x && c;
    const state: Record<string, boolean> = { a, b, c, x, g, p, sum: x !== c, carry: g || p, vcc: false, gnd: false };
    for (const n of this.nets) {
      const on = state[n.name];
      n.glow.emissiveIntensity = damp(n.glow.emissiveIntensity, on ? 1.5 + Math.sin(time * 9) * 0.12 : 0, on ? 16 : 10, dt);
    }
    for (const l of LAMPS) this.lamps[l.name].emissiveIntensity = damp(this.lamps[l.name].emissiveIntensity, state[l.name] ? 11 : 0, 18, dt);
    /* It shows up as the first attempt, and gets rebuilt while you watch */
    const before = this.tidy;
    if (near > 0.9) this.tidy = Math.min(1, this.tidy + dt / 1.9);
    this.nets.forEach(({ mesh }, i) => (mesh.morphTargetInfluences![0] = 1 - smooth(clamp((this.tidy - 0.14 - i * 0.052) / 0.34))));
    let moved = before !== this.tidy;
    this.levers.forEach((l, i) => {
      const to = damp(l.rotation.x, this.bits[i] ? -0.42 : 0.42, 20, dt);
      moved ||= Math.abs(to - l.rotation.x) > 1e-4;
      l.rotation.x = to;
    });
    return moved;
  }
}
