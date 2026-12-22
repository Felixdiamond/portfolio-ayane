import * as THREE from "three";
import { on, type Button, type PartId } from "@/lib/bus";
import { holdOf } from "@/lib/scroll";
import { Board, PARTS, VIA } from "./board";
import { Console } from "./console";
import { Dust } from "./dust";
import { Glass, GLASS_H, GLASS_W } from "./glass";
import { clamp, damp, lerp, ramp, smoother } from "./math";
import { Metal } from "./metal";
import { Name } from "./name";
import { FIELD_H, FIELD_W, PITCH, PixelField } from "./pixels";
import { Lens } from "./post";
import { Senbonzakura } from "./senbonzakura";
import type { FromWorld, Layout, ToWorld } from "./protocol";
import { COLS, ROWS, Screen } from "./screen";
import { Sky } from "./sky";
import { PANEL_Z, STOPS, type Stop } from "./stops";
import { bindWear } from "./surface";

const BOARD_Z = -0.75;
const PETAL = new THREE.Color("#ff9d5c");
const IS_PART = (id: string) => id in PARTS;
/** In the overview everything stands; on the tour, only the part you came to see. */
const up = (beat: string, part: string) => (IS_PART(beat) ? Number(beat === part) : 1);

type Full = Required<Omit<Stop, "tall" | "program" | "sky" | "ink" | "menu" | "off" | "on">> & {
  tall: { shift: [number, number]; back: number };
  program: Stop["program"];
  skyA: THREE.Color;
  skyB: THREE.Color;
  offC: THREE.Color;
  onC: THREE.Color;
  ink: Stop["ink"];
};

const TEMPER = ["#b9e4f5", "#f3efe4", "#ffbd72", "#ff8636", "#ff5a1a"].map((c) => new THREE.Color(c));

/** One number to one colour: ice, daylight, lamp, copper, coal. */
function temper(heat: number, out: THREE.Color) {
  const x = clamp(heat) * (TEMPER.length - 1);
  const i = Math.min(TEMPER.length - 2, Math.floor(x));
  return out.copy(TEMPER[i]).lerp(TEMPER[i + 1], x - i);
}

const fill = (s: Stop): Full => ({
  up: [0, 1, 0],
  fov: 32,
  shift: [0, 0],
  turn: [0, 0, 0],
  explode: 0,
  shatter: 0,
  lift: 0.02,
  glow: 1,
  open: 0,
  pixels: 1,
  shell: 1,
  board: 1,
  sun: 0,
  metal: 0,
  dof: 0,
  halo: 0,
  fits: 0,
  heat: 1,
  tint: 0,
  ...s,
  tall: { shift: s.tall?.shift ?? s.shift ?? [0, 0], back: s.tall?.back ?? 1.5 },
  skyA: new THREE.Color(s.sky[0]),
  skyB: new THREE.Color(s.sky[1]),
  offC: new THREE.Color(s.off ?? "#0a0c0e"),
  onC: s.on ? new THREE.Color(s.on) : temper(s.heat ?? 1, new THREE.Color()),
});

const hslA = { h: 0, s: 0, l: 0 };
const hslB = { h: 0, s: 0, l: 0 };

/** Two vivid colours meet around the hue wheel. A straight line between them goes through mud. */
function blend(out: THREE.Color, a: THREE.Color, b: THREE.Color, t: number) {
  a.getHSL(hslA, THREE.SRGBColorSpace);
  b.getHSL(hslB, THREE.SRGBColorSpace);
  if (hslA.s < 0.4 || hslB.s < 0.4 || Math.min(hslA.l, hslB.l) < 0.14) return out.copy(a).lerp(b, t);
  let turn = hslB.h - hslA.h;
  if (turn > 0.5) turn -= 1;
  if (turn < -0.5) turn += 1;
  return out.setHSL((hslA.h + turn * t + 1) % 1, lerp(hslA.s, hslB.s, t), lerp(hslA.l, hslB.l, t), THREE.SRGBColorSpace);
}

/** A photographer's dark field: long strips and one big cold window, so glass is drawn by its edges. */
function studio(renderer: THREE.WebGLRenderer) {
  const scene = new THREE.Scene();
  const panel = (w: number, h: number, at: [number, number, number], color: string, power: number) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(power), side: THREE.DoubleSide }));
    m.position.set(...at);
    m.lookAt(0, 0, 0);
    scene.add(m);
  };
  scene.background = new THREE.Color("#0c1216").multiplyScalar(0.8);
  panel(11, 0.8, [-1, 7.5, 5], "#eaf6fa", 16);
  panel(0.7, 9, [-8.5, 1, 3], "#cfe6ee", 13);
  panel(0.35, 9, [8.5, 0.5, 4], "#ffd9bd", 14);
  panel(7, 5, [-6, 5, -7], "#7d9aa8", 1.6);
  panel(10, 1.4, [2, -7.5, 3], "#ff7a35", 2.6);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const env = pmrem.fromScene(scene, 0.012).texture;
  pmrem.dispose();
  return env;
}

type Init = Extract<ToWorld, { t: "init" }>;
type Post = (m: FromWorld) => void;

export async function createWorld(init: Init, post: Post) {
  const renderer = new THREE.WebGLRenderer({ canvas: init.canvas, antialias: false, alpha: false, powerPreference: "high-performance" });
  const world = new World(init, post, renderer, studio(renderer), new Board(init.quality), new Console(init.quality));
  await world.warm();
  return world;
}

export class World {
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(30, 1, 0.05, 120);
  private rig = new THREE.Group();
  private backdrop = new Sky();
  private screen = new Screen();
  private field = new PixelField();
  private glass = new Glass();
  private metal = new Metal();
  private name = new Name();
  private lens: Lens;
  private release: Senbonzakura;
  /** 0 on the page, 1 all the way into the game. */
  private play = 0;
  private inGame = false;
  private broken = 0;
  private brokenNow = 0;
  private landed = false;
  private jolt = 0;
  private dust: Dust;
  private key = new THREE.DirectionalLight("#dcecf2", 1.4);
  private sun = new THREE.DirectionalLight("#ff9a55", 0);
  private sky = new THREE.HemisphereLight("#b9d2dc", "#5a3020", 0.5);
  /** Heat inside the console: the board lights its own shell. */
  private ember = new THREE.PointLight("#ff6a22", 0, 9, 1.6);
  private oled = new THREE.PointLight("#cfe8f0", 0, 7, 1.8);
  private table: { id: string; from: number; to: number; stop: Full; raw: Stop }[] = [];
  private pointer = { x: 0, y: 0, sx: 0, sy: 0, px: -1, py: -1, inside: false };
  private ray = new THREE.Raycaster();
  private w = 1;
  private h = 1;
  private dpr = 1;
  private maxDpr: number;
  private calm: boolean;
  private scroll = 0;
  private lastScroll = 0;
  private speed = 0;
  private nameAt: [number, number][] = [];
  private asleep = false;
  private last = 0;
  private slow = 0;
  private frames: number[] = [];
  private fast = 0;
  private beat = "";
  private palette: THREE.Color[] = [];
  private paletteMix = 0;
  private storm = 0;
  private gust = 0;
  private intro = 0;
  private hovered: Button | null = null;
  private pressed: Button | null = null;
  private lastCell = { x: -1, y: -1 };
  private sunAngle = -1;
  private v = { cam: new THREE.Vector3(), look: new THREE.Vector3(), up: new THREE.Vector3(), t: new THREE.Vector3() };
  private skyA = new THREE.Color();
  private skyB = new THREE.Color();
  private dustColor = new THREE.Color();
  private v2 = new THREE.Color();
  private nameColor = new THREE.Color("#dfe9eb");

  constructor(
    init: Init,
    private post: Post,
    private renderer: THREE.WebGLRenderer,
    env: THREE.Texture,
    private board: Board,
    private shell: Console
  ) {
    const high = init.quality === "high";
    this.calm = init.calm;
    this.scroll = this.lastScroll = init.scroll;
    this.nameAt = init.name;
    // A budget in pixels, not in ratio: a 1440p monitor should not cost more than a laptop
    const budget = Math.sqrt((high ? 2.9e6 : 1.1e6) / (init.layout.w * init.layout.h));
    this.maxDpr = Math.min(high ? clamp(init.layout.dpr, 1.25, 1.5) : init.layout.dpr, budget);
    this.dpr = this.maxDpr;
    renderer.toneMapping = THREE.NoToneMapping;
    // What you see through the shell is blurred by it anyway
    renderer.transmissionResolutionScale = 0.6;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.VSMShadowMap;
    renderer.shadowMap.autoUpdate = false;
    renderer.setClearColor(0x000000, 1);
    this.lens = new Lens(renderer, init.quality);
    this.dust = new Dust(high ? 900 : 420);
    this.release = new Senbonzakura(renderer, high);
    this.release.onPhase = (p) => this.tell("senbon", p);
    this.screen.game.onEvent = (e) => {
      this.tell("game", e);
      if (e.kind === "start") {
        this.glass.heal();
        this.broken = 0;
      }
      // The damage is real: every hit cracks the actual glass, where it happened
      if (e.kind === "hit") {
        this.glass.hit((e.value === 0 ? 0 : (e.x / COLS - 0.5)) * FIELD_W, FIELD_H / 2 - 16 * PITCH);
        this.jolt = 1;
      }
      if (e.kind === "smash") this.jolt = 0.45;
      if (e.kind === "over") this.broken = 0.42;
    };

    this.scene.environment = env;
    this.scene.fog = new THREE.FogExp2("#000000", 0);
    this.key.position.set(-6, 9, 12);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.setScalar(high ? 2048 : 1024);
    this.sun.shadow.radius = high ? 5 : 3;
    this.sun.shadow.blurSamples = high ? 14 : 8;
    this.sun.shadow.bias = -0.0004;
    const c = this.sun.shadow.camera;
    c.left = -7;
    c.right = 7;
    c.top = 2.7;
    c.bottom = -2.7;
    c.near = 1;
    c.far = 40;
    this.board.group.position.z = BOARD_Z;
    this.shell.panel.add(this.field.mesh);
    this.glass.mesh.position.z = 0.2;
    this.metal.mesh.position.set(VIA.x, VIA.y, BOARD_Z - 0.85);
    this.rig.add(this.shell.group, this.board.group, this.glass.mesh, this.ember, this.oled);
    this.scene.add(this.backdrop.mesh, this.rig, this.key, this.sun, this.sun.target, this.sky, this.metal.mesh, this.name.group, this.dust.points, this.camera);
    bindWear(this.scene);

    this.screen.onPalette = (hexes) => {
      // Any image can land here, so cap how light the room gets: the text on it is white
      this.palette = hexes.map((h) => {
        const col = new THREE.Color(h);
        const { h: hue, s, l } = col.getHSL({ h: 0, s: 0, l: 0 }, THREE.SRGBColorSpace);
        return col.setHSL(hue, s, Math.min(l, 0.3), THREE.SRGBColorSpace);
      });
      this.tell("palette", hexes);
    };
    on("press", (b) => this.shell.press(b));
    on("release", (b) => this.shell.release(b));
    on("part", ({ id, value }) => {
      this.board.trigger(id, value);
      this.renderer.shadowMap.needsUpdate = true;
    });
    on("play", (go) => {
      const { game } = this.screen;
      if (go && !game.playing) game.start();
      if (!go) {
        game.leave();
        this.broken = 0;
        if (this.inGame) this.glass.heal();
      }
      this.inGame = go;
    });
    on("bankai", () => {
      if (this.calm) this.storm = 1;
      else this.release.start();
    });
    on("sheathe", () => this.release.sheathe());
    this.relayout(init.layout);
  }

  /** Compile everything before the first frame, so the first scroll never hitches. */
  async warm() {
    this.camera.position.set(0, 0, 25);
    this.metal.mesh.visible = true;
    await this.renderer.compileAsync(this.scene, this.camera);
    this.metal.mesh.visible = false;
    this.renderer.shadowMap.needsUpdate = true;
    // Not needed for the first frame, so do not hold it up
    setTimeout(() => void this.release.warm(), 4000);
  }

  private tell(name: string, payload: unknown) {
    this.post({ t: "event", name, payload });
  }

  receive(m: ToWorld) {
    switch (m.t) {
      case "scroll":
        this.scroll = m.y;
        if (m.name) this.nameAt = m.name;
        break;
      case "layout":
        this.relayout(m.layout);
        break;
      case "move":
        this.aim(m.x, m.y);
        this.pointer.inside = true;
        this.release.aim(this.pointer.x, this.pointer.y);
        if (this.release.active) break;
        if (this.inGame) {
          this.screen.game.target = this.column();
          break;
        }
        this.hover();
        if (this.metal.mesh.visible) this.metal.polish(m.x / this.w, m.y / this.h);
        break;
      case "down":
        this.aim(m.x, m.y);
        if (this.release.active) this.release.slash();
        else this.down();
        break;
      case "up":
        if (this.pressed) this.tell("release", this.pressed);
        this.pressed = null;
        break;
      case "sleep":
        this.asleep = m.asleep;
        break;
    }
  }

  private aim(x: number, y: number) {
    this.pointer.x = (x / this.w) * 2 - 1;
    this.pointer.y = -(y / this.h) * 2 + 1;
    this.pointer.px = x;
    this.pointer.py = y;
  }

  /* ------------------------------------------------------------- input */

  private cast(objects: THREE.Object3D[]) {
    this.ray.setFromCamera(new THREE.Vector2(this.pointer.x, this.pointer.y), this.camera);
    return this.ray.intersectObjects(objects, false)[0];
  }

  /** The pointer, as a column of the display, even when it is off to one side. */
  private column() {
    this.ray.setFromCamera(new THREE.Vector2(this.pointer.x, this.pointer.y), this.camera);
    const r = this.ray.ray.clone().applyMatrix4(this.field.mesh.matrixWorld.clone().invert());
    return clamp((r.origin.x - (r.direction.x * r.origin.z) / r.direction.z + FIELD_W / 2) / PITCH, 2, COLS - 3);
  }

  private down() {
    if (this.inGame) {
      this.screen.game.target = this.column();
      this.tell("press", "a");
      this.pressed = "a";
      return;
    }
    if (this.beat === "hero" || this.beat === "break") {
      const key = this.cast(this.shell.hitTargets);
      if (key) {
        this.pressed = key.object.userData.button;
        this.tell("press", this.pressed);
        if (this.pressed === "a" || this.pressed === "b") this.tell("play", true);
        return;
      }
      if (this.beat === "hero" && this.cell()) return this.tell("play", true);
      const g = this.cast([this.glass.mesh]);
      if (g && this.glass.uniforms.uBreak.value < 0.1) {
        const p = this.glass.mesh.worldToLocal(g.point.clone());
        this.crack(p.x, p.y);
      }
      return;
    }
    if (this.board.group.visible) {
      const part = this.cast(this.board.targets);
      if (part && part.distance < 6) this.tell("part", { id: part.object.userData.part as PartId });
    }
    const cell = this.cell();
    if (cell) this.field.splash(cell.x, cell.y, 0.42, 4);
  }

  private crack(x: number, y: number) {
    this.glass.hit(clamp(x, -GLASS_W / 2, GLASS_W / 2), clamp(y, -GLASS_H / 2, GLASS_H / 2));
    this.tell("crack", this.glass.hits.length);
  }

  private hover() {
    const hit = this.beat === "hero" ? this.cast(this.shell.hitTargets) : undefined;
    const id = (hit?.object.userData.button as Button) ?? (this.beat === "hero" && this.cell() ? "a" : null);
    if (id !== this.hovered) {
      this.hovered = id;
      this.post({ t: "cursor", pointer: id !== null });
    }
  }

  /** Which pixel is under the pointer? */
  private cell() {
    if (!this.pointer.inside || !this.shell.panel.visible) return null;
    this.ray.setFromCamera(new THREE.Vector2(this.pointer.x, this.pointer.y), this.camera);
    const r = this.ray.ray.clone().applyMatrix4(this.field.mesh.matrixWorld.clone().invert());
    const t = -r.origin.z / r.direction.z;
    if (t < 0) return null;
    const x = (r.origin.x + r.direction.x * t + FIELD_W / 2) / PITCH;
    const y = (FIELD_H / 2 - (r.origin.y + r.direction.y * t)) / PITCH;
    return x > 0 && y > 0 && x < COLS && y < ROWS ? { x, y } : null;
  }

  /* ------------------------------------------------------------- layout */

  private relayout(l: Layout) {
    const resized = l.w !== this.w || l.h !== this.h;
    this.w = l.w;
    this.h = l.h;
    this.table = l.stops.map(({ id, top, height }) => {
      const raw = STOPS[id];
      const y = Math.max(0, top + height / 2 - this.h / 2);
      const rest = holdOf(id, height, this.h);
      return { id, raw, stop: fill(raw), from: y - rest, to: y + rest };
    });
    if (resized) {
      this.setDpr(this.dpr);
      this.camera.aspect = this.w / this.h;
      this.release.resize(this.camera.aspect);
      this.name.build(l.name);
    }
    this.metal.engrave(l.heading);
  }

  private setDpr(dpr: number) {
    this.dpr = dpr;
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(Math.round(this.w * dpr), Math.round(this.h * dpr), false);
    this.lens.resize(Math.round(this.w * dpr), Math.round(this.h * dpr));
    this.backdrop.uniforms.uRes.value.set(Math.round(this.w * dpr), Math.round(this.h * dpr));
  }

  /* -------------------------------------------------------------- frame */

  start() {
    this.last = performance.now();
    let first = true;
    let stopped = false;
    const loop = (now: number) => {
      if (stopped) return;
      requestAnimationFrame(loop);
      const ms = now - this.last;
      this.last = now;
      if (this.asleep) return;
      if (this.hopeless(ms)) {
        stopped = true;
        return this.post({ t: "failed", reason: "rendering in software, too slow to be worth it" });
      }
      this.adapt(ms);
      this.render(Math.min(ms / 1000, 0.05));
      this.frames.push(ms);
      if (this.frames.length > 240) this.frames.shift();
      if (first) this.post({ t: "ready" });
      first = false;
    };
    requestAnimationFrame(loop);
  }

  private crawl = 0;
  private count = 0;

  /** No GPU means a browser drawing this on the CPU, a frame or two a second. Better to step aside. */
  private hopeless(ms: number) {
    this.count++;
    if (this.count < 3 || this.count > 60 || ms > 4000) return false;
    this.crawl += ms > 170 ? 1 : ms < 60 ? -1 : 0;
    return this.crawl >= 6;
  }

  /** Trade resolution for frame rate, and take it back when there is room. */
  private adapt(ms: number) {
    if (ms > 100) return;
    this.slow = ms > 21 ? this.slow + 1 : Math.max(0, this.slow - 0.5);
    this.fast = ms < 17.5 ? this.fast + 1 : 0;
    if (this.slow > 14 && this.dpr > 0.7) {
      // Never climb back to a resolution that has already failed once
      this.maxDpr = Math.min(this.maxDpr, this.dpr * 0.92);
      this.setDpr(Math.max(0.7, this.dpr * 0.8));
      this.slow = this.fast = 0;
    } else if (this.fast > 420 && this.dpr < this.maxDpr) {
      this.setDpr(Math.min(this.maxDpr, this.dpr * 1.15));
      this.fast = 0;
    }
  }

  private locate() {
    const y = this.scroll;
    const t = this.table;
    let i = 0;
    while (i < t.length - 2 && y >= t[i + 1].from) i++;
    const a = t[i];
    const b = t[i + 1] ?? a;
    const raw = b.from > a.to ? clamp((y - a.to) / (b.from - a.to)) : Number(y > a.to);
    // Rest at each beat, travel between them; never fully still while scrolling
    return { a, b, raw, k: this.calm ? Math.round(raw) : lerp(raw, smoother(raw), 0.8) };
  }

  private render(dt: number) {
    if (this.release.active) {
      const time = performance.now() / 1000;
      this.release.update(dt);
      this.lens.focus.distance = this.release.focus;
      this.lens.focus.strength = 0.55;
      this.lens.speed = 0;
      this.lens.flash = this.release.flash;
      this.lens.render(this.release.scene, this.release.camera, time);
      if (!this.release.active) this.storm = 1;
      return;
    }
    this.lens.flash = damp(this.lens.flash, 0, 3.2, dt);
    const { a, b, raw, k } = this.locate();
    const s = a.stop;
    const e = b.stop;
    const mix = (key: "fov" | "explode" | "shatter" | "lift" | "glow" | "open" | "pixels" | "shell" | "board" | "sun" | "metal" | "tint" | "dof" | "halo" | "heat") => lerp(s[key], e[key], k);
    const still = this.calm;
    const time = performance.now() / 1000;
    const near = raw < 0.5 ? a : b;
    if (near.id !== this.beat) {
      this.beat = near.id;
      this.post({ t: "beat", id: near.id, ink: near.raw.ink, menu: near.raw.menu ?? near.raw.ink, heat: near.stop.heat });
    }
    this.intro = still ? 1 : Math.min(1, this.intro + dt / 2.6);
    const e0 = Math.pow(1 - this.intro, 3.4);
    const p = this.pointer;
    p.sx = damp(p.sx, still ? 0 : p.x, 4, dt);
    p.sy = damp(p.sy, still ? 0 : p.y, 4, dt);
    this.speed = damp(this.speed, clamp(Math.abs(this.scroll - this.lastScroll) / Math.max(1, this.h) / Math.max(dt, 0.001) / 6), 6, dt);
    this.lastScroll = this.scroll;

    /* Camera */
    const portrait = clamp((1.25 - this.camera.aspect) / 0.6);
    const room = (f: Full) => Math.max(1, f.fits / this.camera.aspect);
    const back = lerp(lerp(room(s), room(e), k), lerp(s.tall.back, e.tall.back, k), portrait);
    const { cam, look, up: head } = this.v;
    look.fromArray(s.look).lerp(this.v.t.fromArray(e.look), k);
    cam.fromArray(s.cam).lerp(this.v.t.fromArray(e.cam), k);
    // Travel on an arc, not a ruler
    const travel = this.v.t.fromArray(e.cam).distanceTo(new THREE.Vector3().fromArray(s.cam));
    const sway = still ? 0 : 1;
    const swell = Math.sin(k * Math.PI) * Math.min(travel * 0.05, 0.5);
    head.fromArray(s.up).lerp(this.v.t.fromArray(e.up), k).normalize();
    cam.sub(look).multiplyScalar(back).add(look).addScaledVector(head, swell);
    const { game } = this.screen;
    this.play = damp(this.play, Number(this.inGame), 4.2, dt);
    const into = this.play < 0.001 ? 0 : smoother(clamp(this.play));
    if (into > 0) {
      // Close enough to fill the frame with the display, whatever shape the window is
      const near = Math.max(9.6, (FIELD_W * 1.13) / (2 * Math.tan((15 * Math.PI) / 180) * this.camera.aspect));
      cam.lerp(this.v.t.set(0, -0.36, near), into);
      look.lerp(this.v.t.set(0, -0.36, 0), into);
    }
    const reach = cam.distanceTo(look);
    this.camera.up.copy(head);
    this.camera.position.copy(cam);
    this.camera.lookAt(look);
    this.camera.translateX((p.sx * 0.035 * (1 - into * 0.8) + Math.sin(time * 0.31) * 0.014 * sway) * reach);
    this.camera.translateY((p.sy * 0.025 + Math.sin(time * 0.23 + 1) * 0.009 * sway) * reach);
    this.jolt = Math.max(0, this.jolt - dt * 2.6);
    const kick = this.board.recoil * 0.05 + this.jolt * this.jolt * 0.22 * into;
    if (kick > 0) this.camera.translateX((Math.random() - 0.5) * kick);
    this.camera.lookAt(look);
    this.camera.fov = mix("fov");
    const sx = (lerp(lerp(s.shift[0], e.shift[0], k), lerp(s.tall.shift[0], e.tall.shift[0], k), portrait)) * (1 - into);
    const sy = (lerp(lerp(s.shift[1], e.shift[1], k), lerp(s.tall.shift[1], e.tall.shift[1], k), portrait)) * (1 - into);
    this.camera.setViewOffset(this.w, this.h, -sx * this.w, sy * this.h, this.w, this.h);

    /* Console */
    const explode = mix("explode");
    const shatter = mix("shatter");
    const shell = mix("shell");
    const idle = still ? 0 : (1 - ramp(shatter, 0, 0.4)) * (1 - explode);
    this.rig.rotation.set(
      lerp(s.turn[0], e.turn[0], k) - p.sy * 0.14 * idle + Math.sin(time * 0.7) * 0.02 * idle + e0 * 0.7,
      lerp(s.turn[1], e.turn[1], k) + p.sx * 0.26 * idle + Math.sin(time * 0.5) * 0.03 * idle - e0 * 2.2,
      lerp(s.turn[2], e.turn[2], k) + Math.sin(time * 0.43) * 0.012 * idle
    );
    this.rig.position.y = Math.sin(time * 0.9) * 0.14 * idle * (1 - into);
    if (into > 0) {
      // Square up to the player, and lean into the turns
      this.rig.rotation.set(lerp(this.rig.rotation.x, 0, into), lerp(this.rig.rotation.y, game.lean * 0.1, into), lerp(this.rig.rotation.z, -game.lean * 0.045, into));
    }
    const pixels = mix("pixels");
    this.shell.setVisible(shell, pixels, shell > 0.4);
    this.shell.update(dt, explode, time, e0, this.intro);
    // Leaving the shells behind: they slide out along their own axis
    const leave = 1 - shell;
    this.shell.front.position.z += leave * leave * 16;
    this.shell.back.position.z -= leave * leave * 16;
    this.shell.panel.position.z = explode * PANEL_Z + (1 - pixels) * 7;
    this.shell.panel.position.y = e0 * 24;
    const boardUp = mix("board");
    this.board.group.visible = boardUp > 0.02;
    this.board.group.position.z = BOARD_Z - explode * 2.1 - (1 - boardUp) * 9;
    this.board.group.position.y = -e0 * 26;
    this.board.group.rotation.z = e0 * 1.6;
    this.board.update(dt, mix("sun") > 0.2, Math.max(explode, 1 - shell), (id) => lerp(up(a.id, id), up(b.id, id), k));
    this.shell.drape(this.shell.panel.position.z, this.board.group.position.z, shell > 0.02 && this.intro > 0.86);
    const lit = ramp(this.intro, 0.72, 1);
    // Only while it is shut in: with the case open it shows up as a hot spot on bare glass
    this.ember.intensity = shell * lit * Math.pow(1 - explode, 2) * (24 + Math.sin(time * 1.9) * 2.5 + Math.sin(time * 5.3) * 1.2);
    this.ember.position.set(Math.sin(time * 0.37) * 3.4, -0.6, this.board.group.position.z + 0.4);
    this.oled.intensity = lit * mix("glow") * shell * 5;
    this.oled.position.z = this.shell.panel.position.z + 1.1;

    /* Name: behind the console, so the shell refracts it */
    this.name.group.visible = a.id === "hero";
    if (this.name.group.visible) {
      if (!this.landed && this.intro > 0.6) {
        this.landed = true;
        if (!still) this.name.shock(this.nameAt, this.w * 0.52, this.h * 0.5, 1);
      }
      const view = { w: this.w, h: this.h, shiftX: sx * this.w, shiftY: sy * this.h, depth: reach + 7 };
      this.name.update(this.nameAt, this.camera, view, { x: p.px, y: p.py, on: p.inside && !still && !this.inGame }, into, this.nameColor, dt);
    }

    /* Glass */
    if (shatter > 0.02 && !this.glass.hits.length) this.crack(0.9, 0.35);
    const g = this.glass.uniforms;
    this.brokenNow = damp(this.brokenNow, this.broken, this.broken > 0 ? 2.4 : 9, dt);
    g.uBreak.value = Math.max(ramp(shatter, 0.03, 1) * 1.02, this.brokenNow);
    g.uFaint.value = game.playing ? into * (1 - clamp(this.jolt * 1.4)) : 0;
    g.uTime.value = still ? 0 : time;
    g.uPointer.value.set(p.sx, p.sy);
    g.uDay.value = 1 - ramp(shatter, 0.86, 1);
    this.glass.mesh.visible = shatter < 0.995 && this.intro > 0.5;
    this.glass.mesh.position.z = 0.2 + Math.pow(1 - clamp((this.intro - 0.5) / 0.42), 2.4) * 5;

    /* Pixels */
    const f = this.field.uniforms;
    this.screen.show(near.stop.program);
    f.uLift.value = mix("lift");
    f.uGlow.value = mix("glow");
    // Between projects the display bursts and rebuilds itself as the next one
    const swap = !still && s.lift > 0.2 && e.lift > 0.2 && s.shell + e.shell === 0 ? Math.sin(k * Math.PI) : 0;
    f.uOpen.value = mix("open") + swap * 0.62;
    f.uTint.value = mix("tint");
    blend(f.uOff.value, s.offC, e.offC, k);
    f.uOn.value.copy(s.onC).lerp(e.onC, k);
    // The screen heats up with depth: ice at the surface, coal at the bottom
    const run = into * (game.mode === "demo" ? 0 : clamp(game.depth / 100));
    if (run > 0) temper(run * 0.95, f.uOn.value);
    const cell = this.cell();
    this.screen.pointer = cell;
    if (cell && this.lastCell.x >= 0 && mix("lift") > 0.09) {
      const speed = Math.hypot(cell.x - this.lastCell.x, cell.y - this.lastCell.y);
      if (speed > 0.4) this.field.splash(cell.x, cell.y, Math.min(0.12, speed * 0.018), 2.6);
    }
    this.lastCell = cell ?? { x: -1, y: -1 };
    if (this.shell.panel.visible && this.intro > 0.72) this.field.update(this.screen.tick(dt), dt, near.stop.lift < 0.05 ? 60 : 9);

    /* Light and sky */
    const sun = mix("sun");
    this.sun.intensity = sun * 3.4;
    this.key.intensity = lerp(1.1, 0.25, sun);
    this.sky.intensity = lerp(0.35, 0.5, sun);
    this.scene.environmentIntensity = lerp(1, 0.7, sun);
    // The sun hangs just past the subject, a little to the left, wherever the camera is looking
    const bearing = Math.atan2(look.y - cam.y, look.x - cam.x) + lerp(0.1, -0.04, portrait);
    if (sun > 0.02) {
      const angle = Math.round(bearing * 60) / 60;
      this.sun.position.set(Math.cos(angle) * 12, Math.sin(angle) * 12, BOARD_Z + 4.1);
      if (angle !== this.sunAngle || this.board.moving) {
        this.sunAngle = angle;
        this.renderer.shadowMap.needsUpdate = true;
        this.board.moving = false;
      }
    }
    blend(this.skyA, s.skyA, e.skyA, k);
    blend(this.skyB, s.skyB, e.skyB, k);
    // Chromaflow repaints the room, because that is what it does
    const themed = near.id === "chromaflow" && this.palette.length ? 1 : 0;
    this.paletteMix = damp(this.paletteMix, themed, 3.5, dt);
    if (this.paletteMix > 0.01 && this.palette.length) {
      this.skyA.lerp(this.v2.copy(this.palette[0]).multiplyScalar(0.35), this.paletteMix);
      this.skyB.lerp(this.v2.copy(this.palette[1]).multiplyScalar(0.3), this.paletteMix);
      f.uOff.value.lerp(this.v2.copy(this.palette[0]).multiplyScalar(0.5), this.paletteMix);
    }
    this.camera.updateMatrixWorld();
    const u = this.backdrop.uniforms;
    u.uSkyA.value.copy(this.skyA);
    u.uSkyB.value.copy(this.skyB);
    u.uTime.value = still ? 0 : time;
    u.uHalo.value = mix("halo") * lerp(0.35, 1, lit);
    const heat = Math.max(mix("heat"), run * 0.9);
    temper(heat, u.uLampA.value).multiplyScalar(lerp(0.4, 0.3, heat));
    temper(clamp(heat * 0.35 + 0.72), u.uLampB.value).multiplyScalar(0.55);
    if (this.paletteMix > 0.01 && this.palette.length) {
      u.uLampA.value.lerp(this.v2.copy(this.palette[2]).multiplyScalar(1.5), this.paletteMix);
      u.uLampB.value.lerp(this.v2.copy(this.palette[4]).multiplyScalar(1.4), this.paletteMix);
    }
    this.key.color.copy(temper(heat * 0.45, this.v2));
    this.field.uniforms.uKey.value.copy(this.v2);
    // In the overview it rests on the horizon, clear of the title
    const overview = (a.id === "lab" ? 1 - k : 0) + (b.id === "lab" ? k : 0);
    // The disc sits lower than the light that comes from it, so it stays in frame
    const disc = this.v.t.set(cam.x + Math.cos(bearing) * 60, cam.y + Math.sin(bearing) * 60, cam.z - lerp(3.2 + overview * 10.5, 17, portrait)).project(this.camera);
    // and it never climbs up behind the menu, however short the window is
    const height = Math.min(disc.y * 0.5 + 0.5, 0.765);
    u.uSun.value.set((disc.x * 0.5 + 0.5) * this.w * this.dpr, height * this.h * this.dpr, disc.z < 1 ? ramp(sun, 0.45, 1) * (1 - mix("metal")) : 0);
    const fog = this.scene.fog as THREE.FogExp2;
    fog.color.copy(this.skyB);
    fog.density = sun * 0.05 * (1 - mix("metal"));

    /* Metal */
    const lamp = p.inside ? { x: p.px, y: p.py } : { x: this.w * 0.62 + Math.sin(time * 0.5) * this.w * 0.2, y: this.h * 0.3 };
    const below = [a.id, b.id].some((id) => id === "via" || id === "metal");
    this.metal.update(this.scroll, this.w, this.h, this.dpr, lamp, below);

    /* Air */
    this.storm = Math.max(0, this.storm - dt / 5);
    const storm = still ? 0 : ramp(this.storm, 0, 0.35);
    this.gust += dt * storm * 14;
    temper(clamp(mix("heat") * 0.8), this.dustColor).lerp(PETAL, storm);
    this.dust.update((still ? 0 : time) + this.gust, this.camera, this.h * this.dpr, reach, this.dustColor, Math.max((0.7 - mix("metal") * 0.7) * this.intro, storm));
    this.dust.uniforms.uStorm.value = storm;
    (this.dust.points.material as THREE.Material).depthTest = storm === 0;
    this.dust.points.visible = near.id !== "shell" || storm > 0;

    this.scene.updateMatrixWorld();
    this.field.syncNormals(this.camera);
    this.lens.focus.distance = reach;
    this.lens.focus.strength = mix("dof");
    this.lens.speed = still ? 0 : this.speed;
    this.lens.render(this.scene, this.camera, still ? 0 : time);
  }

  /** Real state, straight from the simulation: for tests, and for poking at from the console. */
  probe() {
    const at = (m: THREE.Object3D) => {
      const v = m.getWorldPosition(new THREE.Vector3()).project(this.camera);
      return [((v.x + 1) / 2) * this.w, ((1 - v.y) / 2) * this.h];
    };
    return {
      beat: this.beat,
      frames: this.frames.slice(),
      dpr: this.dpr,
      playing: this.screen.playing,
      depth: this.screen.game.depth,
      mode: this.screen.game.mode,
      release: this.release.active,
      cracks: this.glass.hits.length,
      fan: this.board.fanRate,
      buttonA: at(this.shell.hitTargets.find((m) => m.userData.button === "a")!),
      calls: this.renderer.info.render.calls,
      triangles: this.renderer.info.render.triangles,
    };
  }
}
