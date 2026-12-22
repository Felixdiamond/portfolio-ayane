import type { Button } from "@/lib/bus";
import type { Ctx } from "./canvas";
import { drawText, textWidth } from "./font5x7";
import { clamp, lerp, rng } from "./math";

const W = 128;
const H = 64;
/** The spark hangs here; the stack rises to meet it. */
const SPARK_Y = 14;
export const GOAL = 100;
const FULL = 5;

export type GameEvent = {
  kind: "start" | "pass" | "close" | "charge" | "ready" | "burn" | "smash" | "hit" | "zone" | "over" | "won";
  /** Depth, lives or charge, whichever the event is about. */
  value: number;
  /** Where on the screen it happened, in pixels. */
  x: number;
};

type Layer = {
  y: number;
  gap: number;
  w: number;
  sway: number;
  phase: number;
  done: boolean;
  /** Broken open here, once something went through it the hard way. */
  hole: number | null;
};
type Orb = { x: number; y: number; taken: boolean };
type Bit = { x: number; y: number; vx: number; vy: number; life: number };

const ZONES = ["GLASS", "RUNTIME", "SHELL", "COPPER"];

/**
 * DESCENT. You are a spark falling through the stack: 100 layers from
 * glass to bare metal. Steer through the gaps, collect charge, and burn
 * straight through a layer when you have enough of it. Three hits and you
 * short out. Drawn at 128x64, like the hardware it was made for.
 */
export class Descent {
  mode: "demo" | "play" | "over" | "won" = "demo";
  depth = 0;
  best = 0;
  /** Pointer steering, in pixels; null means the keys are in charge. */
  target: number | null = null;
  onEvent: (e: GameEvent) => void = () => {};

  private x = 64;
  private vx = 0;
  private held = { left: false, right: false };
  private layers: Layer[] = [];
  private orbs: Orb[] = [];
  private bits: Bit[] = [];
  private lives = 3;
  private charge = 0;
  private burning = 0;
  private safe = 0;
  private banner = 0;
  private bannerText = "";
  private time = 0;
  private since = 0;
  private shake = 0;
  private trail: number[] = [];
  private random = rng(9);

  constructor() {
    this.reset();
  }

  get playing() {
    return this.mode === "play";
  }

  /** Sideways speed, for the console to lean into. */
  get lean() {
    return this.mode === "play" ? clamp(this.vx / 130, -1, 1) : 0;
  }

  private say(kind: GameEvent["kind"], value = this.depth) {
    this.onEvent({ kind, value, x: this.x });
  }

  private reset() {
    this.layers = [];
    this.orbs = [];
    this.bits = [];
    this.depth = 0;
    this.lives = 3;
    this.charge = 0;
    this.burning = this.safe = 0;
    this.x = 64;
    this.vx = 0;
    this.layers.push(this.layer(52));
    while (this.layers.length < 5) this.spawn();
  }

  private layer(y: number): Layer {
    const d = this.depth + this.layers.length;
    const zone = Math.min(3, Math.floor(d / 25));
    const w = lerp(40, 23, clamp(d / GOAL)) + this.random() * 5;
    const last = this.layers[this.layers.length - 1];
    // Always reachable: the next gap is never further than a full-speed slide away
    const from = last ? last.gap + last.w / 2 : 64;
    const reach = lerp(44, 58, clamp(d / GOAL));
    const centre = clamp(from + (this.random() * 2 - 1) * reach, w / 2 + 5, W - w / 2 - 5);
    const moves = zone === 0 ? 0 : zone === 1 ? 0.55 : zone === 2 ? 0.4 : 0.75;
    return { y, w, gap: centre - w / 2, sway: this.random() < moves ? 6 + this.random() * 9 : 0, phase: this.random() * 6, done: false, hole: null };
  }

  private spawn() {
    const last = this.layers[this.layers.length - 1];
    const next = this.layer(last.y + this.spacing);
    if (this.mode === "play" && this.random() < 0.62) {
      const t = 0.3 + this.random() * 0.4;
      this.orbs.push({ x: clamp(lerp(last.gap + last.w / 2, next.gap + next.w / 2, t) + (this.random() - 0.5) * 14, 6, W - 6), y: lerp(last.y, next.y, 0.5), taken: false });
    }
    this.layers.push(next);
  }

  private get spacing() {
    return this.mode === "play" ? lerp(24, 21, clamp(this.depth / GOAL)) : 21;
  }

  press(b: Button) {
    if (b === "left" || b === "right") {
      this.held[b] = true;
      this.target = null;
    }
    if (b === "a" || b === "b" || b === "down") {
      if (this.mode !== "play") {
        // A beat of grace, so the press that lost the run does not start the next one
        if (this.mode === "demo" || this.time - this.since > 0.7) this.start();
      } else this.burn();
    }
  }

  release(b: Button) {
    if (b === "left" || b === "right") this.held[b] = false;
  }

  start() {
    this.mode = "play";
    this.since = this.time;
    this.random = rng(Math.floor(this.time * 1000) + 7);
    this.reset();
    this.safe = 0.6;
    this.show(ZONES[0]);
    this.say("start");
  }

  /** Back to flying itself. */
  leave() {
    this.mode = "demo";
    this.target = null;
    this.held.left = this.held.right = false;
    this.reset();
  }

  private burn() {
    if (this.charge < FULL || this.burning > 0) return;
    this.charge = 0;
    this.burning = 1.7;
    this.say("burn");
  }

  private show(text: string) {
    this.bannerText = text;
    this.banner = 1.3;
  }

  private burst(x: number, y: number, n: number, power: number) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = power * (0.3 + Math.random());
      this.bits.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 10, life: 0.35 + Math.random() * 0.5 });
    }
  }

  tick(dt: number) {
    dt = Math.min(dt, 0.04);
    this.time += dt;
    this.shake = Math.max(0, this.shake - dt * 3.4);
    this.banner = Math.max(0, this.banner - dt);
    this.safe = Math.max(0, this.safe - dt);
    this.burning = Math.max(0, this.burning - dt);
    for (const b of this.bits) {
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.vy += 60 * dt;
      b.life -= dt;
    }
    this.bits = this.bits.filter((b) => b.life > 0);
    if (this.mode === "over" || this.mode === "won") return;

    const live = this.mode === "play";
    const ease = clamp((this.time - this.since) / 1.2);
    let speed = live ? lerp(25, 58, Math.pow(clamp(this.depth / GOAL), 0.8)) * lerp(0.3, 1, ease) : 13;
    if (this.burning > 0) speed *= 1.9;

    /* Steering: the pointer pulls like a spring, the keys push */
    let want: number;
    if (!live) {
      const next = this.layers.find((l) => !l.done);
      want = next ? clamp((next.gap + next.w / 2 - this.x) * 9, -70, 70) : 0;
    } else if (this.target !== null) want = clamp((this.target - this.x) * 15, -190, 190);
    else want = (Number(this.held.right) - Number(this.held.left)) * 118;
    this.vx = lerp(this.vx, want, 1 - Math.exp(-17 * dt));
    this.x = clamp(this.x + this.vx * dt, 3, W - 4);
    this.trail.unshift(this.x);
    this.trail.length = Math.min(this.trail.length, 12);

    for (const o of this.orbs) {
      o.y -= speed * dt;
      if (!o.taken && live && Math.hypot(o.x - this.x, o.y - SPARK_Y) < 6.5) {
        o.taken = true;
        this.burst(o.x, o.y, 5, 30);
        if (this.charge < FULL) {
          this.charge++;
          this.say(this.charge === FULL ? "ready" : "charge", this.charge);
        }
      }
    }
    this.orbs = this.orbs.filter((o) => o.y > -4 && !o.taken);

    for (const l of this.layers) {
      l.y -= speed * dt;
      if (l.sway) l.gap = clamp(l.gap + Math.cos(this.time * 1.9 + l.phase) * l.sway * dt * 1.9, 3, W - l.w - 3);
      if (l.done || l.y > SPARK_Y + 2) continue;
      l.done = true;
      if (!live) continue;
      const left = this.x - 2 - l.gap;
      const right = l.gap + l.w - (this.x + 2);
      const clear = left >= 0 && right >= 0;
      if (!clear && this.burning <= 0 && this.safe <= 0) {
        l.hole = this.x;
        this.lives--;
        this.safe = 1.3;
        this.shake = 1;
        this.burst(this.x, SPARK_Y, 16, 62);
        this.say("hit", this.lives);
        if (this.lives <= 0) return this.finish("over");
        continue;
      }
      if (!clear) {
        l.hole = this.x;
        this.burst(this.x, SPARK_Y, 12, 80);
        this.shake = Math.max(this.shake, 0.35);
      }
      this.depth++;
      if (clear && Math.min(left, right) < 3) {
        // Shaving the edge pays
        if (this.charge < FULL) this.charge++;
        this.burst(left < right ? l.gap : l.gap + l.w, SPARK_Y, 5, 40);
        this.say(this.charge === FULL ? "ready" : "close", this.charge);
      } else this.say(clear ? "pass" : "smash");
      if (this.depth >= GOAL) return this.finish("won");
      if (this.depth % 25 === 0) {
        this.show(ZONES[this.depth / 25]);
        // Reaching a new layer of the stack patches you up a little
        this.lives = Math.min(3, this.lives + 1);
        this.say("zone", this.depth / 25);
      }
    }
    if (this.layers[0].y < -4) {
      this.layers.shift();
      this.spawn();
    }
  }

  private finish(how: "over" | "won") {
    this.mode = how;
    this.since = this.time;
    this.best = Math.max(this.best, this.depth);
    this.burst(this.x, SPARK_Y, 40, 90);
    this.say(how);
  }

  paint(ctx: Ctx) {
    const live = this.mode === "play";
    const sx = Math.round((Math.random() - 0.5) * this.shake * 6);
    const sy = Math.round((Math.random() - 0.5) * this.shake * 4);
    ctx.save();
    ctx.translate(sx, sy);

    /* Speed lines, so falling feels like falling */
    if (live) {
      ctx.globalAlpha = this.burning > 0 ? 0.55 : 0.22;
      const len = this.burning > 0 ? 9 : 3;
      for (let i = 0; i < 14; i++) {
        const y = H - ((this.time * (30 + (i % 5) * 14) * (this.burning > 0 ? 3 : 1) + i * 37) % (H + 12));
        ctx.fillRect((i * 47) % W, y, 1, len);
      }
    }

    ctx.globalAlpha = 1;
    for (const l of this.layers) {
      const y = Math.round(l.y);
      const wall = (from: number, to: number) => {
        if (to <= from) return;
        if (l.hole === null || l.hole < from - 7 || l.hole > to + 7) return ctx.fillRect(Math.round(from), y, Math.round(to - from), 3);
        if (l.hole - 7 > from) ctx.fillRect(Math.round(from), y, Math.round(l.hole - 7 - from), 3);
        if (l.hole + 7 < to) ctx.fillRect(Math.round(l.hole + 7), y, Math.round(to - l.hole - 7), 3);
      };
      ctx.globalAlpha = l.done && live ? 0.4 : 1;
      wall(-6, l.gap);
      wall(l.gap + l.w, W + 6);
    }

    ctx.globalAlpha = 1;
    for (const o of this.orbs) {
      const x = Math.round(o.x);
      const y = Math.round(o.y);
      const r = Math.sin(this.time * 9 + o.x) > 0 ? 2 : 1;
      ctx.fillRect(x - r, y, r * 2 + 1, 1);
      ctx.fillRect(x, y - r, 1, r * 2 + 1);
    }

    /* The spark */
    if (this.mode !== "over" && this.mode !== "won") {
      const visible = this.safe <= 0 || !live || Math.floor(this.time * 16) % 2 === 0;
      const size = this.burning > 0 ? 7 : 5;
      this.trail.forEach((x, i) => {
        if (i < 1 || (i % 2 && this.burning <= 0)) return;
        ctx.globalAlpha = 1 - i / 13;
        const s = Math.max(1, size - 1 - Math.floor(i / 2));
        ctx.fillRect(Math.round(x - s / 2), SPARK_Y - i - 2, s, s);
      });
      ctx.globalAlpha = 1;
      if (visible) ctx.fillRect(Math.round(this.x - size / 2), Math.round(SPARK_Y - size / 2), size, size);
    }
    for (const b of this.bits) {
      ctx.globalAlpha = clamp(b.life * 2.4);
      ctx.fillRect(Math.round(b.x), Math.round(b.y), 2, 2);
    }
    ctx.restore();
    ctx.globalAlpha = 1;

    if (live) this.hud(ctx);
    else if (this.mode === "demo") this.card(ctx, "DESCENT", this.time % 1.1 < 0.75 ? "PRESS A" : "", 0);
    else {
      const t = this.time - this.since;
      if (t < 0.55) return;
      const line = this.mode === "won" ? "BARE METAL" : "SHORTED";
      this.card(ctx, line, t % 1.1 < 0.75 && t > 1 ? "PRESS A" : `DEPTH ${this.depth}  BEST ${this.best}`, 1);
    }
  }

  private card(ctx: Ctx, title: string, hint: string, scaleDown: number) {
    const scale = textWidth(title, 2) > 120 ? 1 : 2;
    ctx.clearRect(8, 20 - scaleDown, 112, 34);
    drawText(ctx, title, 64 - textWidth(title, scale) / 2, scale === 2 ? 24 : 27, scale);
    if (hint) drawText(ctx, hint, 64 - textWidth(hint) / 2, 43);
  }

  private hud(ctx: Ctx) {
    const s = String(this.depth);
    ctx.clearRect(126 - textWidth(s), 0, 128, 9);
    drawText(ctx, s, 127 - textWidth(s), 1);
    for (let i = 0; i < 3; i++) {
      if (i < this.lives) ctx.fillRect(1 + i * 5, 1, 4, 4);
      else ctx.fillRect(2 + i * 5, 2, 2, 2);
    }
    /* Charge climbs the left edge; when it is full it will not sit still */
    const full = this.charge === FULL;
    const h = this.burning > 0 ? (this.burning / 1.7) * 50 : this.charge * 10;
    ctx.globalAlpha = full && Math.floor(this.time * 8) % 2 ? 0.45 : 1;
    if (h > 0) ctx.fillRect(0, H - h, 2, h);
    ctx.globalAlpha = 1;
    if (this.banner > 0) {
      const w = textWidth(this.bannerText);
      ctx.clearRect(62 - w / 2, 44, w + 5, 11);
      drawText(ctx, this.bannerText, 64 - w / 2, 46);
    } else if (full && Math.floor(this.time * 3) % 2 === 0) {
      ctx.clearRect(4, 56, 26, 8);
      drawText(ctx, "BURN", 5, 57);
    }
  }
}
