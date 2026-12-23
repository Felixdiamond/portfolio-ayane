import * as THREE from "three";
import { Breadboard, Kit, Little, bent, box, cyl, devkit, hose, loose, type V3 } from "../kit";
import { Descent } from "../descent";
import { drawText, textWidth } from "../font5x7";
import { clamp, damp, rng, smooth } from "../math";
import { weather } from "../surface";
import type { Part, Site } from "./site";

/** U1: the chip the console runs on. Always there, because you are inside it. */
export function chip(kit: Kit) {
  kit.add("epoxy", box(1.12, 1.62, 0.06), 0, 0, 0.04);
  kit.add("metal", box(0.98, 1.08, 0.17, 0.03), 0, -0.18, 0.15);
  for (let i = 0; i < 14; i++) for (const s of [-1, 1]) kit.add("gold", box(0.09, 0.062, 0.075, 0.01), s * 0.55, 0.3 - i * 0.082, 0.04);
  // Meander antenna
  let px = -0.42;
  for (let i = 0; i < 6; i++) {
    kit.add("gold", box(0.026, 0.24, 0.012, 0.004), px, 0.6, 0.075);
    if (i < 5) kit.add("gold", box(0.15, 0.026, 0.012, 0.004), px + 0.07, i % 2 ? 0.48 : 0.72, 0.075);
    px += 0.14;
  }
}

/** Where the prototype stands: behind the chip it is turning into, leaning back a little. */
const AT: V3 = [0.12, 1.32, 0.06];
const LEAN = 1.2;
const AIR = 9;

/**
 * The same console, one stage earlier: a breadboard, too many wires, and the
 * game already running. The thin lines are what a layout program calls the
 * ratsnest: every connection that has yet to be drawn in copper.
 */
export class Deck implements Part {
  /** Set while the board should flash: where from is the middle of the chip. */
  surge = -1;
  private oled = new Little(128, 64, 0.62, 2);
  private game = new Descent();
  private air: THREE.Mesh[] = [];
  private airGlow = weather(new THREE.MeshStandardMaterial({ color: "#1a0e06", emissive: "#ffb070", emissiveIntensity: 1.2 }));
  private down = 0;
  private routedAt = -99;
  private bootAt = -99;
  private time = 0;
  private drawn = 0;

  constructor(site: Site) {
    const { root, mats, fine } = site;
    const kit = new Kit();
    const bb = new Breadboard(30, 0.058);
    const proto = new THREE.Group();
    proto.position.set(...AT);
    proto.rotation.set(LEAN, 0, -0.1, "ZXY");
    const lift = bb.h / 2;
    const inner = new THREE.Group();
    inner.position.y = lift;
    proto.add(inner);
    root.add(proto);

    bb.build(kit, inner);
    kit.within([-0.33, 0, bb.top + 0.06], [0, 0, 0], () => devkit(kit, 0.98, 0.52));
    /* The display, on its four pins */
    kit.within([0.5, 0.16, bb.top + 0.1], [0, 0, 0], () => {
      kit.add("paint", box(0.7, 0.62, 0.03, 0.014), 0, 0, 0, undefined, "#12304f");
      kit.add("epoxy", box(0.68, 0.42, 0.035, 0.008), 0, -0.01, 0.025);
      for (let i = 0; i < 4; i++) {
        kit.add("gold", cyl(0.02, 0.006, 12), -0.09 + i * 0.06, 0.275, 0.017);
        kit.add("metal", box(0.016, 0.016, 0.16, 0.002), -0.09 + i * 0.06, 0.275, -0.03);
      }
      for (const x of [-0.315, 0.315]) for (const y of [-0.275, 0.275]) kit.add("gold", cyl(0.028, 0.006, 16), x, y, 0.016);
    });
    this.oled.mesh.position.set(0.5, 0.15, bb.top + 0.1445);
    this.oled.material.emissiveIntensity = 2;
    inner.add(this.oled.mesh);
    /* Push buttons, laid out like the thing they want to be */
    const keys: [number, number, string][] = [[0.28, -0.33, "#2f3436"], [0.42, -0.33, "#2f3436"], [0.62, -0.33, "#c8541f"], [0.76, -0.33, "#c8541f"]];
    for (const [x, y, c] of keys) {
      kit.add("epoxy", box(0.115, 0.115, 0.07, 0.008), x, y, bb.top + 0.035);
      kit.add("metal", box(0.112, 0.112, 0.012, 0.004), x, y, bb.top + 0.074);
      kit.add("paint", cyl(0.036, 0.05, 20), x, y, bb.top + 0.1, undefined, c);
    }
    /* Jumpers, in whatever colour came out of the bag */
    const random = rng(31);
    const bag = ["#b3271c", "#111315", "#d9a12c", "#3f86c9", "#4f9e46", "#e9e4d8", "#7a4fa8", "#d0662c"];
    const jump = (a: [number, number], b: [number, number], high: number, i: number) => {
      const z = bb.top;
      const mx = (a[0] + b[0]) / 2 + (random() - 0.5) * 0.22;
      const my = (a[1] + b[1]) / 2 + (random() - 0.5) * 0.22;
      const color = bag[i % bag.length];
      kit.add("paint", hose(loose([[a[0], a[1], z], [a[0], a[1], z + 0.09], [a[0] * 0.7 + mx * 0.3, a[1] * 0.7 + my * 0.3, z + high], [mx, my, z + high * 1.15], [b[0] * 0.7 + mx * 0.3, b[1] * 0.7 + my * 0.3, z + high], [b[0], b[1], z + 0.09], [b[0], b[1], z]]), 0.0115, fine ? 34 : 22, 7), 0, 0, 0, undefined, color);
      for (const e of [a, b]) kit.add("epoxy", box(0.034, 0.034, 0.1, 0.006), e[0], e[1], z + 0.05);
    };
    ([
      [bb.hole(9, 5.5), bb.hole(21, 5.5), 0.22], [bb.hole(11, 5.5), bb.hole(23, 5.5), 0.26], [bb.hole(3, 5.5), bb.hole(22, 7.5), 0.2], [bb.hole(5, 5.5), bb.hole(24, 8.5), 0.24],
      [bb.hole(6, -5.5), bb.hole(19, -4.5), 0.2], [bb.hole(8, -5.5), bb.hole(22, -4.5), 0.25], [bb.hole(10, -5.5), bb.hole(25, -4.5), 0.28], [bb.hole(12, -5.5), bb.hole(28, -4.5), 0.24],
      [bb.hole(1, 7.5), bb.hole(1, -7.5), 0.3], [bb.hole(4, -7.5), bb.hole(18, -7.5), 0.16],
    ] as [[number, number], [number, number], number][]).forEach(([a, b, h], i) => jump(a, b, h, i));
    kit.build(mats, inner);
    /* A bent wire holds it up */
    for (const s of [-1, 1]) kit.add("steel", hose(bent([[AT[0] + s * 0.6, AT[1] - 0.22, 0.12], [AT[0] + s * 0.6, AT[1] - 0.22, 0.02], [AT[0] + s * 0.6, AT[1] + 0.5, 0.02], [AT[0] + s * 0.6, AT[1] + 0.3, 0.66]], 0.05), 0.015, 40, 8));
    kit.build(mats, root);

    /* Unrouted: from a leg up there to a pad down here */
    proto.updateMatrix();
    inner.updateMatrix();
    const m = proto.matrix.clone().multiply(inner.matrix);
    for (let i = 0; i < AIR; i++) {
      const [hx, hy] = bb.hole(2 + i * 1.9, -5.5);
      const a = new THREE.Vector3(hx, hy, bb.top + 0.02).applyMatrix4(m);
      const side = i < 5 ? -1 : 1;
      const row = i < 5 ? i : AIR - 1 - i;
      const b = new THREE.Vector3(side * 0.6, 0.3 - row * 0.164, 0.08);
      const sag = a.clone().lerp(b, 0.55).add(new THREE.Vector3(side * 0.12, 0, 0.06));
      const g = hose(loose([[a.x, a.y, a.z], [sag.x, sag.y, sag.z], [b.x, b.y, b.z]]), 0.0045, 26, 5);
      /* and the same line once it is a trace: along the board, square corners, flat */
      const lane = side * (0.72 + row * 0.055);
      const flat = hose(bent([[a.x, 1.16, 0.012], [a.x, 1.02 + row * 0.03, 0.012], [lane, 0.98 - Math.abs(lane - a.x) * 0.15, 0.012], [lane, b.y, 0.012], [b.x, b.y, 0.012]], 0.05), 0.012, 26, 5);
      g.morphAttributes.position = [flat.attributes.position as THREE.BufferAttribute];
      g.morphAttributes.normal = [flat.attributes.normal as THREE.BufferAttribute];
      const line = new THREE.Mesh(g, this.airGlow);
      line.updateMorphTargets();
      line.frustumCulled = false;
      this.air.push(line);
      root.add(line);
    }
  }

  trigger() {
    this.routedAt = this.time;
    this.bootAt = this.time + 1.0;
  }

  update(dt: number, time: number, near: number) {
    this.time = time;
    if (near < 0.02) {
      this.surge = -1;
      return false;
    }
    const age = time - this.routedAt;
    /* Routed: the lines drop onto the board one after another, and current goes down them */
    this.air.forEach((l, i) => {
      const t = clamp((age - i * 0.05) / 0.42);
      const back = smooth(clamp((age - 5.2 - i * 0.04) / 0.9));
      l.morphTargetInfluences![0] = t < 1 ? 1 - Math.pow(1 - t, 3) : 1 - back;
    });
    this.down = damp(this.down, age > 0.75 && age < 1.5 ? 1 : 0, 8, dt);
    this.airGlow.emissiveIntensity = 1.1 + Math.sin(time * 2.1) * 0.25 + this.down * 6;
    this.surge = age > 0.8 && age < 2.5 ? age - 0.8 : -1;
    this.game.tick(dt);
    if (time - this.drawn > 1 / 30) {
      this.drawn = time;
      const up = time - this.bootAt;
      this.oled.draw("#cfeef8", (ctx) => {
        if (up < 0 && up > -1) return;
        if (up >= 0 && up < 2.1) {
          /* Every handheld needs one of these */
          const y = Math.round(-12 + smooth(clamp(up / 1.1)) * 38);
          drawText(ctx, "AYANE", 64 - textWidth("AYANE", 3) / 2, y, 3);
          if (up > 1.25) drawText(ctx, "REV A", 64 - textWidth("REV A") / 2, 53);
          return;
        }
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, 0, 128, 64);
        ctx.clip();
        this.game.paint(ctx);
        ctx.restore();
      });
    }
    return false;
  }
}
