import * as THREE from "three";
import type { PadState } from "@/lib/bus";
import { Descent } from "../descent";
import { drawText, textWidth } from "../font5x7";
import { Kit, Little, air, bent, box, cyl, devkit, film, hose, loose, print, ring, turned, withRun, type V3 } from "../kit";
import { clamp, damp } from "../math";
import { sculpt, slab, trim, type Field } from "../sculpt";
import { weather } from "../surface";
import { BIT, Pad } from "./pad";
import type { Part, Site } from "./site";

const PAD = { at: [-0.57, -0.52] as [number, number], scale: 0.62, tilt: 0.78, turn: -0.12 };
const BOX: V3 = [0.82, -0.28, 0];
const PHONE: V3 = [0.78, 0.98, 0];
/** Seconds a press takes to get down the wire. */
const WIRE = 0.16;

/** U4: an old wired pad, the box that translates for it, and a phone that thinks it is wireless. */
export class Bridge implements Part {
  private pad: Pad;
  private lamp = weather(new THREE.MeshStandardMaterial({ color: "#0d1a24", emissive: "#6fc8ff", emissiveIntensity: 1 }));
  private waves: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>[] = [];
  private waveAt = [-9, -9, -9, -9];
  private next = 0;
  private runs = { value: [-1, -1, -1, -1, -1] };
  private phone = new Little(128, 62, 0.98, 3);
  private game = new Descent();
  private state: PadState = { held: 0, x: 0, y: 0, rx: 0, ry: 0 };
  private eased = { x: 0, y: 0, rx: 0, ry: 0 };
  private down = new Set<string>();
  private sent = -9;
  private time = 0;
  private toast = 0;
  private drawn = 0;

  constructor(private site: Site) {
    const { root, mats, fine } = site;
    const kit = new Kit();

    /* ---- the pad ---- */
    const pad = (this.pad = new Pad(mats, fine, site.target));
    const { at, scale, tilt, turn } = PAD;
    pad.scale.setScalar(scale);
    pad.rotation.set(tilt, 0, turn, "ZXY");
    const rest = scale * (0.72 * Math.sin(tilt) + 0.42 * Math.cos(tilt));
    pad.position.set(at[0], at[1], rest);
    pad.updateMatrix();
    root.add(pad);
    const world = (p: V3) => new THREE.Vector3(...p).applyMatrix4(pad.matrix);
    /* A bent wire holds its chin up */
    for (const s of [-1, 1]) {
      const a = world([s * 0.3, 0.3, -0.3]);
      const b = world([s * 0.34, 0.42, -0.42]);
      kit.add("steel", hose(bent([[a.x, a.y, a.z], [b.x, b.y + 0.06, 0.02], [b.x, b.y - 0.36, 0.02]], 0.06), 0.013, 30, 8));
    }

    /* ---- the box ---- */
    const [bx, by] = BOX;
    const orange = weather(new THREE.MeshStandardMaterial({ color: "#c8541f", roughness: 0.55 }), { bump: 0.05, bumpScale: 120, smudge: 0.1, layers: 260 });
    const tray: Field = (x, y, z) => {
      const out = slab(x, y, z - 0.13, 0.36, 0.27, 0.13, 0.06);
      const inside = slab(x, y, z - 0.21, 0.322, 0.232, 0.17, 0.045);
      const port = slab(x + 0.36, y, z - 0.13, 0.12, 0.1, 0.055, 0.012);
      return trim(trim(out, -inside, 0.012), -port, 0.008);
    };
    const walls = new THREE.Mesh(sculpt(tray, [-0.4, -0.31, -0.03], [0.4, 0.31, 0.29], fine ? 0.0165 : 0.024), orange);
    walls.castShadow = walls.receiveShadow = true;
    walls.position.set(bx, by, 0);
    root.add(walls);
    kit.within([bx + 0.06, by, 0.09], [0, 0, 0], () => devkit(kit, 0.5, 0.36));
    kit.add("steel", box(0.17, 0.19, 0.095, 0.01), bx - 0.25, by, 0.13);
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
      kit.add("gold", cyl(0.026, 0.05, 6), bx + sx * 0.31, by + sy * 0.22, 0.275);
      kit.add("steel", cyl(0.02, 0.016, 16), bx + sx * 0.31, by + sy * 0.22, 0.302);
    }
    const lid = new THREE.Mesh(box(0.71, 0.53, 0.022, 0.01), film({ color: "#ffe3cf", opacity: 0.2, roughness: 0.04, clearcoat: 1, envMapIntensity: 1.6 }));
    lid.position.set(bx, by, 0.268);
    root.add(lid);
    const mark = print(0.17, 64, 96, (ctx) => {
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 9;
      ctx.lineJoin = ctx.lineCap = "round";
      ctx.beginPath();
      [[12, 28], [52, 68], [32, 88], [32, 8], [52, 28], [12, 68]].forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.stroke();
    });
    mark.position.set(bx + 0.2, by - 0.13, 0.282);
    mark.scale.setScalar(0.62);
    root.add(mark);
    const led = new THREE.Mesh(new THREE.SphereGeometry(0.026, 16, 12), this.lamp);
    led.position.set(bx - 0.02, by - 0.13, 0.16);
    root.add(led);

    /* ---- the wire between them ---- */
    const a = world([0, 0.72, -0.07]);
    const b = world([0, 0.92, -0.08]);
    const plug = bx - 0.36;
    kit.add("paint", box(0.19, 0.15, 0.085, 0.02), plug - 0.1, by, 0.13, undefined, "#1a1c1e");
    kit.add("paint", new THREE.CylinderGeometry(0.036, 0.026, 0.1, 18).rotateZ(Math.PI / 2), plug - 0.24, by, 0.13, undefined, "#1a1c1e");
    const run = loose([[a.x, a.y, a.z], [b.x, b.y, b.z], [b.x + 0.1, b.y + 0.3, 0.86], [b.x + 0.42, b.y + 0.34, 0.8], [b.x + 0.62, b.y + 0.2, 0.42], [plug - 0.42, by + 0.08, 0.14], [plug - 0.26, by, 0.13]]);
    const cable = new THREE.Mesh(withRun(hose(run, 0.024, fine ? 120 : 80, 8)), weather(new THREE.MeshStandardMaterial({ color: "#26292c", roughness: 0.42 }), { smudge: 0.2, live: { uRuns: this.runs, uGlow: { value: new THREE.Color("#bfe9ff").multiplyScalar(5) } } }));
    cable.castShadow = true;
    root.add(cable);

    /* ---- the phone ---- */
    const holder = new THREE.Group();
    const k = new Kit();
    k.add("epoxy", box(1.13, 0.56, 0.055, 0.026));
    k.add("steel", box(1.112, 0.542, 0.05, 0.024), 0, 0, -0.008);
    k.add("epoxy", cyl(0.011, 0.004, 14), -0.526, 0, 0.0285);
    k.build(mats, holder);
    this.phone.mesh.position.z = 0.0285;
    this.phone.material.emissiveIntensity = 1.3;
    holder.add(this.phone.mesh);
    holder.position.set(PHONE[0], PHONE[1], 0.53);
    holder.rotation.set(Math.PI / 2 - 0.24, 0, 0);
    holder.rotation.order = "ZXY";
    holder.rotation.z = -0.16;
    root.add(holder);
    for (const s of [-1, 1]) kit.add("steel", hose(bent([[PHONE[0] + s * 0.32, PHONE[1] - 0.12 - s * 0.05, 0.12], [PHONE[0] + s * 0.32, PHONE[1] - 0.12 - s * 0.05, 0.03], [PHONE[0] + s * 0.32, PHONE[1] + 0.36, 0.03], [PHONE[0] + s * 0.32, PHONE[1] + 0.13, 0.58]], 0.05), 0.014, 40, 8));
    kit.build(mats, root);

    /* ---- the air ---- */
    for (let i = 0; i < 4; i++) {
      const wave = new THREE.Mesh(
        new THREE.SphereGeometry(1, 48, 24, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(Math.PI / 2) as THREE.SphereGeometry,
        air("wave")
      );
      wave.position.set(bx, by, 0.2);
      wave.visible = false;
      this.waves.push(wave);
      root.add(wave);
    }
  }

  /** What the thumbs are doing, whoever they belong to. */
  input(next: PadState) {
    const was = this.state;
    this.state = next;
    const fresh = next.held & ~was.held;
    if (!this.toast) this.toast = this.time + 1.6;
    if (fresh) this.send();
    const on = (s: PadState, ...bits: number[]) => bits.some((b) => s.held & (1 << b));
    const key = (name: "left" | "right" | "a", now: boolean) => {
      if (now === this.down.has(name)) return;
      if (now) this.game.press(name);
      else this.game.release(name);
      this.down[now ? "add" : "delete"](name);
    };
    const left = on(next, BIT.x, BIT.left, BIT.lb) || next.x < -0.35;
    const right = on(next, BIT.b, BIT.right, BIT.rb) || next.x > 0.35;
    // Steering counts as wanting to play
    const start = !this.game.playing && (left || right);
    key("a", start || on(next, BIT.a, BIT.y, BIT.start, BIT.down));
    key("left", left);
    key("right", right);
  }

  get playing() {
    return this.game.playing;
  }

  trigger() {
    this.input({ ...this.state, held: 1 << BIT.a });
    this.input({ ...this.state, held: 0 });
  }

  private send() {
    this.sent = this.time;
    const slot = this.runs.value.indexOf(-1);
    if (slot >= 0) this.runs.value[slot] = 0;
  }

  update(dt: number, time: number, near: number) {
    this.time = time;
    const { state, eased } = this;
    if (near < 0.02) {
      if (this.game.playing) this.game.leave();
      this.toast = 0;
      return false;
    }
    let moved = 0;
    for (const b of this.pad.keys) {
      const down = state.held & (1 << b.bit) ? 1 : 0;
      const z = damp(b.mesh.position.z, b.rest - down * 0.018, 30, dt);
      moved += Math.abs(z - b.mesh.position.z);
      b.mesh.position.z = z;
      b.glow.emissiveIntensity = damp(b.glow.emissiveIntensity, down ? 2.6 : 0.12, down ? 40 : 9, dt);
    }
    for (const key of ["x", "y", "rx", "ry"] as const) {
      const v = damp(eased[key], state[key], 22, dt);
      moved += Math.abs(v - eased[key]);
      eased[key] = v;
    }
    this.pad.sticks[0].rotation.set(-eased.y * 0.42, eased.x * 0.42, 0);
    this.pad.sticks[1].rotation.set(-eased.ry * 0.42, eased.rx * 0.42, 0);
    const bit = (b: number) => Number(Boolean(state.held & (1 << b)));
    this.pad.cross.rotation.x = damp(this.pad.cross.rotation.x, (bit(BIT.down) - bit(BIT.up)) * 0.16, 26, dt);
    this.pad.cross.rotation.y = damp(this.pad.cross.rotation.y, (bit(BIT.right) - bit(BIT.left)) * 0.16, 26, dt);
    // A stick held over is a stream, not a press
    if (Math.hypot(state.x, state.y, state.rx, state.ry) > 0.3 && time - this.sent > 0.2) this.send();

    this.runs.value.forEach((r, i) => {
      if (r < 0) return;
      const to = r + dt / WIRE;
      if (to < 1) return void (this.runs.value[i] = to);
      this.runs.value[i] = -1;
      this.lamp.emissiveIntensity = 14;
      this.waveAt[this.next] = time;
      this.next = (this.next + 1) % this.waveAt.length;
    });
    this.lamp.emissiveIntensity = damp(this.lamp.emissiveIntensity, 1.2 + Math.sin(time * 2.2) * 0.6, 7, dt);
    this.pad.light.emissiveIntensity = 2.2 + Math.sin(time * 1.4) * 0.5;
    // Even with nobody touching it, it keeps telling the phone it is there
    if (time - this.sent > 3.2 && time - Math.max(...this.waveAt) > 3.2) {
      this.waveAt[this.next] = time;
      this.next = (this.next + 1) % this.waveAt.length;
    }
    this.waves.forEach((w, i) => {
      const t = clamp((time - this.waveAt[i]) / 1.1);
      w.visible = t > 0 && t < 1;
      w.scale.setScalar(0.2 + (1 - Math.pow(1 - t, 2)) * 1.5);
      w.material.uniforms.uFade.value = (1 - t) * (1 - t) * near;
    });

    this.game.tick(dt);
    if (time - this.drawn > 1 / 40) {
      this.drawn = time;
      this.screen();
    }
    return moved > 1e-4;
  }

  private screen() {
    const { game, time } = this;
    this.phone.draw("#ffd9b0", (ctx) => {
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, 128, 62);
      ctx.clip();
      game.paint(ctx);
      ctx.restore();
      const age = this.toast ? time - this.toast : -1;
      if (game.playing || age > 0) return;
      // Until someone plays, the phone says the only thing it believes
      ctx.clearRect(0, 0, 128, 62);
      ctx.fillStyle = "#020304";
      ctx.fillRect(0, 0, 128, 62);
      ctx.fillStyle = ctx.strokeStyle = "#ffd9b0";
      drawText(ctx, "WIRELESS", 64 - textWidth("WIRELESS", 2) / 2, 14, 2);
      drawText(ctx, "CONTROLLER", 64 - textWidth("CONTROLLER") / 2, 33);
      if (time % 1.4 < 1) drawText(ctx, "CONNECTED", 64 - textWidth("CONNECTED") / 2, 46);
    });
  }
}
