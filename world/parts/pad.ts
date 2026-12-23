import * as THREE from "three";
import { makeCanvas, type Ctx } from "../canvas";
import { Kit, cyl, ring, turned, type Mats } from "../kit";
import { clamp, smooth } from "../math";
import { limb, melt, outline, pillow, sculpt, slab, trim, type Field } from "../sculpt";
import { weather } from "../surface";

/** Bits of `held`, in the order browsers number a standard gamepad. */
export const BIT = { a: 0, b: 1, x: 2, y: 3, lb: 4, rb: 5, back: 8, start: 9, up: 12, down: 13, left: 14, right: 15, guide: 16 };

type P2 = [number, number];
/**
 * Half the outline of the face, clockwise from the top middle, measured off a
 * photograph of the real thing. 1 is half the width of the pad.
 */
const FACE: P2[] = [
  [0, 0.58], [0.18, 0.584], [0.29, 0.62], [0.39, 0.675], [0.51, 0.695], [0.64, 0.662], [0.735, 0.585], [0.8, 0.46], [0.855, 0.3], [0.908, 0.1],
  [0.95, -0.1], [0.984, -0.32], [1, -0.5], [0.988, -0.62], [0.94, -0.705], [0.865, -0.735], [0.79, -0.7], [0.7, -0.6], [0.6, -0.478], [0.5, -0.366],
  [0.4, -0.29], [0.28, -0.248], [0.14, -0.234], [0, -0.231],
];
/** The grey half underneath. It only shows along the arch between the handles. */
const BACK: P2[] = [
  [0, 0.55], [0.18, 0.554], [0.29, 0.59], [0.39, 0.645], [0.51, 0.665], [0.63, 0.632], [0.71, 0.56], [0.77, 0.45], [0.825, 0.29], [0.878, 0.1],
  [0.92, -0.1], [0.952, -0.32], [0.966, -0.5], [0.944, -0.6], [0.9, -0.675], [0.846, -0.716], [0.757, -0.705], [0.65, -0.635], [0.55, -0.52], [0.45, -0.42],
  [0.34, -0.355], [0.22, -0.328], [0.1, -0.32], [0, -0.319],
];
const STICKS: P2[] = [[-0.562, 0.425], [0.252, 0.1]];
const DPAD: P2 = [-0.33, 0.1];
const CLUSTER: P2 = [0.555, 0.4];
const GUIDE: P2 = [0, 0.385];
const LETTERS: { bit: number; at: P2; text: string; color: string }[] = [
  { bit: BIT.a, at: [0, -0.148], text: "A", color: "#5f9a1e" },
  { bit: BIT.b, at: [0.155, 0], text: "B", color: "#cf2114" },
  { bit: BIT.x, at: [-0.155, 0], text: "X", color: "#2558c9" },
  { bit: BIT.y, at: [0, 0.148], text: "Y", color: "#f09a0c" },
];

const H = 0.165;
/** The face falls away towards the edges, and the handles curl back to meet your palms. */
const fall = (x: number, y: number) => 0.018 * x * x + 0.2 * clamp((0.02 - y) / 0.76) ** 2;
/** Height of the face at a point. Everything your thumbs touch sits on it. */
const face = ([x, y]: P2) => H - fall(x, y);

function clay() {
  const front = outline(FACE);
  const back = outline(BACK);
  /** The white half wraps deeper around the ends of the handles, where your palms wear it yellow. */
  const lid: Field = (x, y, z) => {
    const wrap = 0.075 * smooth(clamp((-0.34 - y) / 0.3));
    return pillow(front(x, y), z + fall(x, y) + wrap, H + wrap, 0.145);
  };
  const shell: Field = (x, y, z) => {
    let d = lid(x, y, z);
    if (z < 0 || y < -0.2) return d;
    // Each stick stands in the mouth of a little volcano
    for (const at of STICKS) {
      const from = Math.hypot(x - at[0], y - at[1]);
      d = melt(d, Math.max(pillow(from - 0.176, z - face(at) + 0.055, 0.1, 0.05), front(x, y) + 0.03), 0.12);
      d = trim(d, -Math.max(from - 0.152, face(at) - 0.12 - z), 0.008);
    }
    return d;
  };
  const under: Field = (x, y, z) => melt(pillow(back(x, y), z + 0.17 + fall(x, y) * 0.8, 0.165, 0.1), limb(Math.abs(x), y, z, [0.7, 0.1, -0.2], [0.8, -0.44, -0.27], 0.17, 0.11), 0.16);
  /** Shoulder buttons are cut from the same clay, a hair prouder, so they always fit. */
  const bumper: Field = (x, y, z) => trim(pillow(front(x, y) - 0.03, z + 0.03 + fall(x, y), 0.105, 0.05), slab(Math.abs(x) - 0.53, y - 0.62, z, 0.24, 0.135, 0.2, 0.03), 0.02);
  const trigger: Field = (x, y, z) => limb(Math.abs(x), y, z, [0.55, 0.5, -0.17], [0.56, 0.7, -0.33], 0.13, 0.075);
  return { shell, under, bumper, trigger };
}

/** One disc with a cross pressed into it: four corners dished out, and the whole thing rocks. */
const cross: Field = (x, y, z) => {
  const disc = pillow(Math.hypot(x, y) - 0.162, z - 0.01, 0.034, 0.014);
  const corner = Math.hypot(Math.abs(x) - 0.158, Math.abs(y) - 0.158) - 0.108;
  return trim(disc, -Math.max(corner, 0.021 - z), 0.012);
};

/** A shallow dome with something printed on it, flat, as if seen from above. */
function cap(r: number, rise: number, paint: (ctx: Ctx) => void) {
  const R = (r * r + rise * rise) / (2 * rise);
  const g = new THREE.SphereGeometry(R, 36, 12, 0, Math.PI * 2, 0, Math.asin(r / R)).rotateX(Math.PI / 2).translate(0, 0, rise - R);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) g.attributes.uv.setXY(i, p.getX(i) / (r * 2) + 0.5, p.getY(i) / (r * 2) + 0.5);
  const c = makeCanvas(128, 128);
  const ctx = c.getContext("2d")!;
  ctx.translate(64, 64);
  ctx.scale(64, 64);
  paint(ctx);
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  return { g, map };
}

/** Two crossed swooshes on a silver ball. */
function emblem(ctx: Ctx) {
  const g = ctx.createRadialGradient(-0.25, 0.35, 0.05, 0, 0, 1.05);
  g.addColorStop(0, "#ffffff");
  g.addColorStop(0.55, "#c9ccca");
  g.addColorStop(1, "#7d8381");
  ctx.fillStyle = g;
  ctx.fillRect(-1, -1, 2, 2);
  ctx.fillStyle = "#6c9c17";
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(s * -0.84, -0.62);
    ctx.quadraticCurveTo(s * -0.2, -0.62, s * 0.24, -0.02);
    ctx.quadraticCurveTo(s * 0.56, 0.42, s * 0.62, 0.9);
    ctx.lineTo(s * 0.46, 0.98);
    ctx.quadraticCurveTo(s * 0.34, 0.4, s * 0.02, 0.0);
    ctx.quadraticCurveTo(s * -0.36, -0.44, s * -0.96, -0.36);
    ctx.fill();
  }
}

export type Key = { bit: number; mesh: THREE.Mesh; rest: number; glow: THREE.MeshStandardMaterial };

/** An old wired pad, two units wide, lying on its back with its face up. */
export class Pad extends THREE.Group {
  readonly keys: Key[] = [];
  readonly sticks: THREE.Group[] = [];
  readonly cross = new THREE.Group();
  readonly light = weather(new THREE.MeshStandardMaterial({ color: "#16301a", emissive: "#7dff52", emissiveIntensity: 2.4 }));

  constructor(mats: Mats, fine: boolean, target: (mesh: THREE.Object3D, data: Record<string, unknown>) => void) {
    super();
    const cell = fine ? 0.0245 : 0.034;
    const { shell, under, bumper, trigger } = clay();
    const white = weather(new THREE.MeshStandardMaterial({ color: "#e6e5e0", roughness: 0.42 }), { bump: 0.05, bumpScale: 90, smudge: 0.14 });
    const GREY = "#8b9693";
    const skin = (g: THREE.BufferGeometry) => {
      const m = new THREE.Mesh(g, white);
      m.castShadow = m.receiveShadow = true;
      this.add(m);
    };
    skin(sculpt(shell, [-1.08, -0.82, -0.42], [1.08, 0.78, 0.22], cell));
    const kit = new Kit();
    kit.add("paint", sculpt(under, [-1.06, -0.82, -0.56], [1.06, 0.76, 0.06], cell * 1.4), 0, 0, 0, undefined, "#59625f");
    kit.add("gloss", sculpt(bumper, [-0.84, 0.42, -0.2], [0.84, 0.8, 0.14], cell), 0, 0, 0, undefined, "#dedcd5");
    kit.add("paint", sculpt(trigger, [-0.72, 0.34, -0.44], [0.72, 0.8, -0.02], cell * 1.3), 0, 0, 0, undefined, GREY);

    const lip = turned([[0.206, 0.016], [0.197, 0.034], [0.184, 0.049], [0.169, 0.055], [0.154, 0.052], [0.144, 0.039], [0.142, 0.012]], 56);
    const collar = turned([[0.226, -0.012], [0.222, 0.012], [0.213, 0.027], [0.2, 0.033], [0.186, 0.03], [0.177, 0.018], [0.175, -0.01]], 56);
    for (const at of STICKS) {
      skin(lip.clone().translate(...at, face(at)));
      kit.add("paint", turned([[0.144, 0.016], [0.14, -0.1], [0, -0.1]], 40), ...at, face(at), undefined, "#0b0c0d");
    }
    skin(collar.translate(...DPAD, face(DPAD) + 0.006));
    kit.add("paint", cyl(0.176, 0.012, 40), ...DPAD, face(DPAD), undefined, "#0b0c0d");

    /* The middle: player one, and the button everybody pressed by accident */
    const middle = face(GUIDE);
    kit.add("gloss", turned([[0.121, -0.004], [0.119, 0.009], [0.11, 0.014], [0.099, 0.01], [0.095, -0.004]], 48), ...GUIDE, middle, undefined, "#101213");
    for (let i = 0; i < 4; i++) {
      const g = new THREE.TorusGeometry(0.109, 0.0065, 8, 14, Math.PI / 2 - 0.3).rotateZ(i * (Math.PI / 2) + 0.15);
      const m = new THREE.Mesh(g, i === 1 ? this.light : mats.lid);
      m.position.set(...GUIDE, middle + 0.012);
      this.add(m);
    }
    /* A real strain relief is mostly gaps */
    for (let i = 0; i < 6; i++) kit.add("paint", new THREE.CylinderGeometry(0.047 - i * 0.003, 0.047 - i * 0.003, 0.018, 20), 0, 0.585 + i * 0.031, -0.07, undefined, "#5a5d5f");
    kit.add("paint", new THREE.CylinderGeometry(0.028, 0.036, 0.22, 18), 0, 0.66, -0.07, undefined, "#5a5d5f");

    const press = (bit: number, at: P2, r: number, rise: number, lift: number, side: string, rough: number, paint: (ctx: Ctx) => void) => {
      const { g, map } = cap(r, rise, paint);
      const glow = new THREE.MeshPhysicalMaterial({ map, roughness: rough, clearcoat: 1, clearcoatRoughness: 0.08, emissive: "#ffffff", emissiveMap: map, emissiveIntensity: 0.12, side: THREE.DoubleSide });
      const mesh = new THREE.Mesh(g, glow);
      mesh.add(new THREE.Mesh(cyl(r, 0.05, 32).translate(0, 0, -0.0252), weather(new THREE.MeshStandardMaterial({ color: side, roughness: 0.35 }))));
      mesh.position.set(...at, face(at) + lift);
      mesh.castShadow = true;
      this.add(mesh);
      this.keys.push({ bit, mesh, rest: mesh.position.z, glow });
      const hit = new THREE.Mesh(new THREE.SphereGeometry(r * 1.3, 8, 6));
      hit.position.copy(mesh.position);
      this.add(hit);
      target(hit, { bit });
    };
    for (const l of LETTERS) {
      const at: P2 = [CLUSTER[0] + l.at[0], CLUSTER[1] + l.at[1]];
      kit.add("gloss", turned([[0.0885, -0.006], [0.087, 0.007], [0.081, 0.011], [0.076, 0.004], [0.075, -0.01]], 40), ...at, face(at), undefined, "#101213");
      press(l.bit, at, 0.073, 0.018, 0.018, l.color, 0.14, (ctx) => {
        ctx.fillStyle = l.color;
        ctx.fillRect(-1, -1, 2, 2);
        ctx.fillStyle = "rgb(255 255 255 / 0.86)";
        ctx.font = "800 1.36px Archivo, sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "alphabetic";
        ctx.fillText(l.text, 0, 0.48);
      });
    }
    press(BIT.guide, GUIDE, 0.094, 0.036, 0.004, "#8b908e", 0.24, emblem);
    for (const s of [-1, 1]) {
      press(s < 0 ? BIT.back : BIT.start, [s * 0.206, GUIDE[1] - 0.004], 0.05, 0.01, 0.011, "#cfcec8", 0.4, (ctx) => {
        ctx.fillStyle = "#e9e8e3";
        ctx.fillRect(-1, -1, 2, 2);
        ctx.strokeStyle = "#8e9391";
        ctx.lineWidth = 0.13;
        ctx.lineJoin = "round";
        ctx.beginPath();
        ctx.moveTo(s * 0.46, 0);
        ctx.lineTo(s * -0.28, 0.42);
        ctx.lineTo(s * -0.28, -0.42);
        ctx.closePath();
        ctx.stroke();
      });
    }

    STICKS.forEach((at, i) => {
      const stick = new THREE.Group();
      const k = new Kit();
      // It pivots in the middle of a ball, and most of what you see in the hole is the ball
      k.add("paint", new THREE.SphereGeometry(0.128, 36, 14, 0, Math.PI * 2, 0, 1.45).rotateX(Math.PI / 2), 0, 0, 0, undefined, GREY);
      k.add("paint", cyl(0.055, 0.12, 20, 0.05), 0, 0, 0.16, undefined, GREY);
      k.add("paint", turned([[0.05, 0.196], [0.1, 0.2], [0.121, 0.214], [0.127, 0.232], [0.123, 0.247], [0.111, 0.254], [0.098, 0.25], [0.07, 0.24], [0, 0.237]], 48), 0, 0, 0, undefined, GREY);
      for (let n = 0; n < 4; n++) k.add("paint", new THREE.SphereGeometry(0.0085, 8, 6), Math.cos((n * Math.PI) / 2) * 0.076, Math.sin((n * Math.PI) / 2) * 0.076, 0.243, undefined, GREY);
      k.build(mats, stick);
      stick.position.set(...at, face(at) - 0.085);
      this.add(stick);
      this.sticks.push(stick);
      const hit = new THREE.Mesh(new THREE.SphereGeometry(0.15, 8, 6));
      hit.position.set(...at, face(at) + 0.1);
      this.add(hit);
      target(hit, { stick: i });
    });

    const k = new Kit();
    k.add("paint", sculpt(cross, [-0.19, -0.19, -0.05], [0.19, 0.19, 0.07], fine ? 0.0085 : 0.014), 0, 0, 0, undefined, GREY);
    k.build(mats, this.cross);
    this.cross.position.set(...DPAD, face(DPAD) + 0.012);
    this.add(this.cross);
    for (const [x, y, bit] of [[0, 0.1, BIT.up], [0, -0.1, BIT.down], [-0.1, 0, BIT.left], [0.1, 0, BIT.right]]) {
      const hit = new THREE.Mesh(new THREE.SphereGeometry(0.075, 6, 5));
      hit.position.set(DPAD[0] + x, DPAD[1] + y, face(DPAD) + 0.03);
      this.add(hit);
      target(hit, { bit });
    }
    kit.build(mats, this);
  }
}
