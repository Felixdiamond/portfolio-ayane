import * as THREE from "three";
import { Pace, type Sizes } from "./pace";
import { ARRIVAL, CLAP, arrival } from "./arrival";
import { CENTRE, bootScale } from "./boot";
import { on, type Button, type PadState, type PartId, type Vitals } from "@/lib/bus";
import { holdOf } from "@/lib/scroll";
import { Board } from "./board";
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
import { PARTS, VIA } from "./route";
import { Sky } from "./sky";
import { PANEL_Z, STOPS, type Stop } from "./stops";
import { bindWear } from "./surface";

const BOARD_Z = -0.75;
const PETAL = new THREE.Color("#ff9d5c");
const FILL = new THREE.Color("#9fc6dc");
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
  // Some browsers draw this on the CPU when there is no GPU. Ask before spending ten seconds finding out
  const gl = renderer.getContext();
  let name = String(gl.getParameter(gl.RENDERER));
  // Chrome and Safari only say who they are when asked this way; Firefox would rather you did not
  if (name === "WebKit WebGL") name = String(gl.getParameter(gl.getExtension("WEBGL_debug_renderer_info")?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER));
  if (/swiftshader|llvmpipe|software|basic render/i.test(name)) throw new Error("no GPU here");
  // Clean edges are what a picture can be enlarged from, so these are the last thing to save on
  renderer.capabilities.samples = Math.min(4, renderer.capabilities.maxSamples);
  const env = studio(renderer);
  post({ t: "step", step: "board" });
  const board = new Board(init.quality);
  post({ t: "step", step: "shell" });
  const shell = new Console();
  const world = new World(init, post, renderer, env, board, shell, name);
  post({ t: "step", step: "light" });
  await world.warm();
  post({ t: "step", step: "rehearse" });
  await world.rehearse();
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
  private pace = new Pace({ max: 1, good: 1, min: 1 });
  private high: boolean;
  private ratio = 1;
  private release: Senbonzakura;
  /** 0 on the page, 1 all the way into the game. */
  private play = 0;
  private inGame = false;
  private broken = 0;
  private brokenNow = 0;
  /** The console has shut; from here on the page is live. */
  private landed = false;
  private rehearsing = false;
  /** Waiting behind the loading screen, or not. */
  private go = false;
  private haste = 1;
  private clap = 0;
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
  /** The size at which this screen looks sharp. */
  private fine = 1;
  private calm: boolean;
  private scroll = 0;
  private lastScroll = 0;
  private speed = 0;
  private nameAt: [number, number][] = [];
  private asleep = false;
  private running = false;
  private last = 0;
  private frames: number[] = [];
  private beat = "";
  private palette: THREE.Color[] = [];
  private paletteMix = 0;
  private storm = 0;
  private gust = 0;
  private intro = 0;
  private hovered = false;
  private pressed: Button | null = null;
  /** What on the bench the pointer has hold of, and where it took hold. */
  private grabbed: { part: PartId; stick?: number; x: number; y: number } | null = null;
  private lastCell = { x: -1, y: -1 };
  private sunAngle = -1;
  private skipShade = false;
  private v = { cam: new THREE.Vector3(), look: new THREE.Vector3(), up: new THREE.Vector3(), t: new THREE.Vector3() };
  private inverse = new THREE.Matrix4();
  private frustum = new THREE.Frustum();
  private ball = new THREE.Sphere();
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
    private shell: Console,
    private gpu: string
  ) {
    const high = init.quality === "high";
    this.calm = init.calm;
    this.scroll = this.lastScroll = init.scroll;
    this.nameAt = init.name;
    this.high = high;
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.VSMShadowMap;
    renderer.shadowMap.autoUpdate = false;
    renderer.setClearColor(0x000000, 1);
    // three's own buffer for what shows through glass goes by the same number, or every pipeline is built twice
    this.lens = new Lens(renderer, init.quality, renderer.capabilities.samples);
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
    // Done by hand, once a frame. Left to itself three would do it again for every pass
    this.scene.matrixWorldAutoUpdate = false;
    this.scene.fog = new THREE.FogExp2("#000000", 0);
    this.key.position.set(-6, 9, 12);
    this.sun.castShadow = true;
    // The same shape as the strip of board it covers. A square one spends most of itself on nothing
    this.sun.shadow.mapSize.set(high ? 1664 : 1024, high ? 640 : 400);
    this.sun.shadow.radius = high ? 4 : 3;
    this.sun.shadow.blurSamples = high ? 8 : 6;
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
    on("part", ({ id, value }) => this.board.trigger(id, value));
    on("pad", (state) => this.board.pad(state));
    this.board.tell = (name, payload) => this.tell(name, payload);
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
    on("top", () => this.tell("vitals", this.vitals()));
    this.relayout(init.layout);
  }

  /** Compile everything at once, side by side. Left alone, each would wait its turn and hold up a frame. */
  async warm() {
    this.listen();
    this.camera.position.set(0, 0, 25);
    // The secret too: side by side it costs next to nothing here, and a dropped frame anywhere later
    await Promise.all([this.backdrop.compile(this.renderer), this.lens.compile(this.scene, this.camera), this.lens.compile(this.release.scene, this.release.camera)]);
    this.renderer.shadowMap.needsUpdate = true;
  }

  /**
   * A compiled shader is still not a fast one: drivers finish the job the
   * first time something is drawn with it. So play the film through once,
   * behind the loading screen, and let every first time happen where nobody is
   * looking. The loading screen goes through the same driver, one thing at a
   * time, so each first gets a turn of its own, with a gap for it to move in.
   */
  async rehearse() {
    const y = this.scroll;
    const draw = (at: number) => {
      this.scroll = this.lastScroll = at;
      this.render(0);
    };
    this.rehearsing = true;
    this.intro = 1;
    // A thumbnail will do. The work is the same whatever the size of the picture
    this.setDpr(48 / this.h);
    for (const pass of [...this.lens.passes(), () => this.backdrop.prepare(this.renderer, true)]) {
      pass();
      await this.settled();
    }
    this.lens.blind = true;
    const cast: THREE.Mesh[] = [];
    this.scene.traverse((o) => "material" in o && cast.push(o as THREE.Mesh));
    const only = (list: THREE.Mesh[]) => {
      cast.forEach((m) => (m.layers.mask = 0));
      list.forEach((m) => (m.layers.mask = 1));
    };
    // Pictures first, a million pixels at a time or so. The board's own is eight million
    const pictures = cast.flatMap((m) => [m.material].flat().flatMap((o) => Object.values(o).filter((v) => v instanceof THREE.Texture && v.image && v !== this.scene.environment) as THREE.Texture[]));
    let sent = 0;
    for (const picture of new Set(pictures)) {
      this.renderer.initTexture(picture);
      sent += picture.width * picture.height;
      if (sent > 1e6) sent = await this.settled().then(() => 0);
    }
    const met = new Set<string>();
    // Middle of each scene
    const scenes = this.table.map((r) => (r.from + r.to) / 2);
    const began = performance.now();
    let done = 0;
    const share = 0.9 / this.renderer.info.programs!.length;
    for (let i = 0; i < scenes.length; i++) {
      only([]);
      draw(scenes[i]);
      const fresh: THREE.Mesh[] = [];
      this.scene.traverseVisible((o) => {
        const mesh = o as THREE.Mesh;
        if (!("material" in o)) return;
        const looks = [mesh.material].flat().map((m) => this.look(mesh, m));
        if (looks.every((l) => met.has(l))) return;
        looks.forEach((l) => met.add(l));
        fresh.push(mesh);
      });
      for (const mesh of fresh) {
        const { frustumCulled } = mesh;
        mesh.frustumCulled = false;
        only([mesh]);
        this.renderer.shadowMap.needsUpdate = mesh.castShadow || mesh.receiveShadow;
        draw(scenes[i]);
        mesh.frustumCulled = frustumCulled;
        await this.settled();
        this.post({ t: "step", step: "rehearse", part: (done += share) });
      }
      // Then all of it, so that everything has been sent across
      only(cast);
      draw(scenes[i]);
      await this.settled();
      // Give up politely on slow phones: what is left will warm up as it is reached
      if (performance.now() - began > 4000) break;
    }
    this.lens.blind = false;
    await this.measure();
    this.setDpr(this.pace.dpr);
    this.glass.heal();
    this.screen.show("console");
    this.scroll = this.lastScroll = y;
    this.intro = 0;
    this.rehearsing = false;
  }

  /**
   * Now that nothing is new, see how long the real thing takes: the heaviest
   * scene, as small and as large as it will ever be drawn. Some of a frame costs
   * the same at any size, and how much differs from one machine to the next.
   */
  private async measure() {
    const { max, min } = this.sizes();
    const lab = this.table.find((t) => t.id === "lab") ?? this.table[0];
    const times = async (n: number) => {
      const from = performance.now();
      for (let i = 0; i < n; i++) {
        this.scroll = this.lastScroll = (lab.from + lab.to) / 2;
        this.render(0);
      }
      await this.settled(true);
      return performance.now() - from;
    };
    const took: number[] = [];
    for (const dpr of [min, max]) {
      this.setDpr(dpr);
      if ((await times(1)) > 600) throw new Error("rendering in software, too slow to be worth it");
      // Finding out that it has finished takes time too, but the same whether it was one frame or four
      const one = await times(1);
      took.push(Math.max(0.1, (await times(4)) - one) / 3);
      if (max < min * 1.05) break;
    }
    const view = this.w * this.h;
    const [small, large = small] = took;
    const each = Math.max(0, large - small) / (view * Math.max(0.01, max * max - min * min));
    this.pace.aim(small - each * view * min * min, each, view);
  }

  /** What the driver has to build before it can draw this. Two things that look the same here share it. */
  private look(mesh: THREE.Mesh, m: THREE.Material) {
    const { currentProgram } = this.renderer.properties.get(m) as { currentProgram?: { id: number } };
    return [currentProgram?.id ?? m.uuid, m.blending, m.side, m.transparent, m.depthWrite, m.depthTest, mesh.castShadow, Object.keys(mesh.geometry.attributes)].join();
  }

  /** Waits for the GPU to finish, without holding anybody else up. If that took a while, everybody gets a frame in. */
  private async settled(timing = false) {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const from = performance.now();
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)!;
    gl.flush();
    // A timer only gets a turn every four milliseconds. A message to yourself comes straight back
    const { port1, port2 } = new MessageChannel();
    const turn = () => new Promise<unknown>((r) => (timing ? ((port1.onmessage = r), port2.postMessage(0)) : setTimeout(r)));
    do {
      const asked = performance.now();
      do await turn();
      while (performance.now() - asked < 0.8);
    } while (gl.getSyncParameter(sync, gl.SYNC_STATUS) !== gl.SIGNALED && !gl.isContextLost());
    port1.close();
    gl.deleteSync(sync);
    if (!timing && performance.now() - from > 9) await new Promise((r) => requestAnimationFrame(r));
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
      case "go":
        this.go = true;
        if (!m.pull) this.intro = 1;
        this.haste = m.brisk ? 1.5 : 1;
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
        if (this.grabbed?.stick !== undefined) {
          const dx = clamp((m.x - this.grabbed.x) / 46, -1, 1);
          const dy = clamp((m.y - this.grabbed.y) / 46, -1, 1);
          this.tell("pad", (this.grabbed.stick ? { held: 0, x: 0, y: 0, rx: dx, ry: dy } : { held: 0, x: dx, y: dy, rx: 0, ry: 0 }) satisfies PadState);
          break;
        }
        this.hover();
        if (this.metal.mesh.visible) this.metal.polish(m.x / this.w, m.y / this.h);
        break;
      case "down":
        this.aim(m.x, m.y);
        if (this.release.active) this.release.slash();
        else if (this.landed) this.down();
        break;
      case "up":
        if (this.pressed) this.tell("release", this.pressed);
        this.pressed = null;
        if (this.grabbed?.part === "coil") this.tell("part", { id: "coil", value: false });
        if (this.grabbed?.part === "bridge") this.tell("pad", { held: 0, x: 0, y: 0, rx: 0, ry: 0 } satisfies PadState);
        this.grabbed = null;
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
    const touched = this.bench();
    if (touched) {
      const { part, bit, stick, flip } = touched;
      this.grabbed = { part, stick, x: ((this.pointer.x + 1) / 2) * this.w, y: ((1 - this.pointer.y) / 2) * this.h };
      if (part === "bridge") {
        if (bit !== undefined) this.tell("pad", { held: 1 << bit, x: 0, y: 0, rx: 0, ry: 0 } satisfies PadState);
      } else if (part === "coil") this.tell("part", { id: "coil", value: true });
      else this.tell("part", { id: part, value: flip === undefined ? undefined : this.board.adder.flipped(flip) });
    }
    const cell = this.cell();
    if (cell) this.field.splash(cell.x, cell.y, 0.42, 4);
  }

  /** What on the bench is under the pointer. Only ever the thing being shown. */
  private bench() {
    if (!this.board.group.visible || !IS_PART(this.beat)) return null;
    const hit = this.cast(this.board.targets.filter((m) => m.userData.part === this.beat));
    return hit ? (hit.object.userData as { part: PartId; bit?: number; stick?: number; flip?: number }) : null;
  }

  private crack(x: number, y: number) {
    this.glass.hit(clamp(x, -GLASS_W / 2, GLASS_W / 2), clamp(y, -GLASS_H / 2, GLASS_H / 2));
    this.tell("crack", this.glass.hits.length);
  }

  private hover() {
    const hit = this.beat === "hero" ? this.cast(this.shell.hitTargets) : undefined;
    const over = Boolean(hit ?? (this.beat === "hero" ? this.cell() : this.bench()));
    if (over !== this.hovered) {
      this.hovered = over;
      this.post({ t: "cursor", pointer: over });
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
    const resized = l.w !== this.w || l.h !== this.h || l.dpr !== this.ratio;
    this.w = l.w;
    this.h = l.h;
    this.ratio = l.dpr;
    this.table = l.stops.map(({ id, top, height }) => {
      const raw = STOPS[id];
      const y = Math.max(0, top + height / 2 - this.h / 2);
      const rest = holdOf(id, height, this.h);
      return { id, raw, stop: fill(raw), from: y - rest, to: y + rest };
    });
    if (resized) {
      const sizes = this.sizes();
      this.pace.fit(sizes);
      this.renderer.setSize(Math.round(this.w * sizes.out), Math.round(this.h * sizes.out), false);
      this.setDpr(this.pace.dpr);
      this.camera.aspect = this.w / this.h;
      this.release.resize(this.camera.aspect);
      this.name.build(l.name);
    }
    this.metal.engrave(l.heading);
  }

  /**
   * How finely to draw. The canvas stays as it is; the scene may be smaller and
   * is enlarged to fit, or larger when the screen has few pixels of its own.
   * Counted in pixels too, so a big monitor does not cost more than a laptop.
   */
  private sizes(): Sizes & { out: number } {
    const { w, h, ratio, high } = this;
    const within = (dpr: number, millions: number) => Math.min(dpr, Math.sqrt((millions * 1e6) / (w * h)));
    const max = !high ? within(ratio, 1.4) : ratio > 1 ? within(1.5, 2.6) : Math.max(within(1, 3.7), within(1.25, 2.9));
    // On a screen this fine nobody sees the browser enlarge the last bit, and doing it here takes a pass over every pixel
    const out = ratio > 1 ? Math.min(ratio, max) : within(1, 5.2);
    // The smaller a screen's pixels, the fewer of them it takes to look sharp
    this.fine = Math.pow(out, 0.7);
    return { out, max, good: Math.min(max, within(this.fine * 0.85, 2.4)), min: Math.min(max, within(this.fine * 0.6, 2.4)) };
  }

  /** The size of the scene, not of the canvas: changing that makes the browser start over, and shows. */
  private setDpr(dpr: number) {
    this.dpr = dpr;
    const w = Math.round(this.w * dpr);
    const h = Math.round(this.h * dpr);
    this.lens.resize(w, h);
    // What shows through the shell is blurred by it, so half will do. But it cannot shrink all the way along with the rest
    this.renderer.transmissionResolutionScale = clamp((0.45 * this.fine) / dpr, 0.45, 0.6);
    this.backdrop.uniforms.uRes.value.set(w, h);
  }

  /* -------------------------------------------------------------- frame */

  /** Runs from early on, only to learn how often this screen refreshes. */
  private listen() {
    let last = 0;
    const ear = (now: number) => {
      if (this.running) return;
      requestAnimationFrame(ear);
      if (last) this.pace.listen(now - last);
      last = now;
    };
    requestAnimationFrame(ear);
  }

  start() {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const { pace } = this;
    this.running = true;
    this.last = performance.now();
    let refreshed = this.last;
    let first = true;
    let stopped = false;
    let sync: WebGLSync | null = null;
    let went = { done: true, early: false };
    const loop = (now: number) => {
      if (stopped) return;
      requestAnimationFrame(loop);
      const gap = now - refreshed;
      refreshed = now;
      if (this.asleep) return void (this.last = now);
      pace.listen(gap);
      const ms = now - this.last;
      if (sync && gl.getSyncParameter(sync, gl.SYNC_STATUS) === gl.SIGNALED) {
        went = { done: true, early: ms < pace.wanted - pace.period / 2 };
        gl.deleteSync(sync);
        sync = null;
      }
      if (!pace.beat(ms)) return;
      this.last = now;
      if (this.hopeless(ms)) {
        stopped = true;
        return this.post({ t: "failed", reason: "rendering in software, too slow to be worth it" });
      }
      // Asking for more takes a moment, so it waits for one when nothing is going on
      const idle = this.intro === 1 && this.speed < 0.01 && !this.inGame && !this.release.active;
      if (pace.frame(ms, went, idle)) this.setDpr(pace.dpr);
      this.render(Math.min(ms / 1000, 0.05));
      // Whether the GPU is done by the next refresh says how full it is, and who is to blame if that comes late
      went = { done: false, early: false };
      if (sync) gl.deleteSync(sync);
      sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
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

  /** By last frame's camera, which is close enough. */
  private sees = (x: number, y: number, r: number) => {
    this.ball.center.set(x, y, BOARD_Z + 0.8);
    this.ball.radius = r;
    return this.frustum.intersectsSphere(this.ball);
  };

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
    if (near.id !== this.beat && !this.rehearsing) {
      this.beat = near.id;
      this.post({ t: "beat", id: near.id, ink: near.raw.ink, menu: near.raw.menu ?? near.raw.ink, heat: near.stop.heat });
    }
    if (this.go) this.intro = still ? 1 : Math.min(1, this.intro + (dt * this.haste) / ARRIVAL);
    const come = arrival(still ? 1 : this.intro);
    if (this.go && !this.landed && this.intro >= CLAP) {
      this.landed = true;
      this.post({ t: "arrived" });
      if (this.intro < 1) {
        this.clap = 1;
        this.name.shock(this.nameAt, this.w * 0.5, this.h * 0.5, 1.25);
      }
    }
    this.clap = damp(this.clap, 0, 5.5, dt);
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
    const out = 1 - come.close;
    if (come.close > 0 || come.pitch > 0) {
      // The distance at which the board's copper covers exactly what the loading screen drew
      const near = this.h / (2 * Math.tan((15 * Math.PI) / 180) * bootScale(this.w, this.h));
      // Even steps in scale, not in distance, or it would seem to brake
      const far = near * Math.pow(cam.distanceTo(look) / near, out) * (1 - come.pitch * 0.28);
      const way = cam.sub(look).normalize().lerp(this.v.t.set(0, 0, 1), come.close).normalize();
      way.applyAxisAngle(this.v.t.set(1, 0, 0), come.pitch * 1.02).applyAxisAngle(this.v.t.set(0, 0, 1), come.pitch * 0.42);
      look.lerp(this.v.t.set(CENTRE.x, CENTRE.y, BOARD_Z + 0.006), come.close);
      cam.multiplyScalar(far).add(look);
    }
    const reach = cam.distanceTo(look);
    this.camera.up.copy(head);
    this.camera.position.copy(cam);
    this.camera.lookAt(look);
    this.camera.translateX((p.sx * 0.035 * (1 - into * 0.8) + Math.sin(time * 0.31) * 0.014 * sway) * reach * out);
    this.camera.translateY((p.sy * 0.025 + Math.sin(time * 0.23 + 1) * 0.009 * sway) * reach * out);
    this.jolt = Math.max(0, this.jolt - dt * 2.6);
    const kick = this.board.recoil * 0.07 * sway + this.jolt * this.jolt * 0.22 * into + this.clap * this.clap * 0.32;
    if (kick > 0.0005) this.camera.translateX((Math.random() - 0.5) * kick);
    this.camera.lookAt(look);
    // Time holds its breath while the slug is in the barrel, and so does the lens
    const { hush, spark } = this.board.coil;
    this.camera.fov = lerp(mix("fov"), 30, come.close) * (1 - hush * 0.16);
    const sx = (lerp(lerp(s.shift[0], e.shift[0], k), lerp(s.tall.shift[0], e.tall.shift[0], k), portrait)) * (1 - into) * out;
    const sy = (lerp(lerp(s.shift[1], e.shift[1], k), lerp(s.tall.shift[1], e.tall.shift[1], k), portrait)) * (1 - into) * out;
    this.camera.setViewOffset(this.w, this.h, -sx * this.w, sy * this.h, this.w, this.h);

    /* Console */
    const explode = mix("explode");
    const shatter = mix("shatter");
    const shell = mix("shell");
    const idle = still ? 0 : (1 - ramp(shatter, 0, 0.4)) * (1 - explode);
    this.rig.rotation.set(
      (lerp(s.turn[0], e.turn[0], k) - p.sy * 0.14 * idle + Math.sin(time * 0.7) * 0.02 * idle) * out + this.clap * 0.1,
      (lerp(s.turn[1], e.turn[1], k) + p.sx * 0.26 * idle + Math.sin(time * 0.5) * 0.03 * idle) * out,
      (lerp(s.turn[2], e.turn[2], k) + Math.sin(time * 0.43) * 0.012 * idle) * out
    );
    this.rig.position.y = Math.sin(time * 0.9) * 0.14 * idle * (1 - into) * out;
    this.rig.position.z = -this.clap * 1.1;
    if (into > 0) {
      // Square up to the player, and lean into the turns
      this.rig.rotation.set(lerp(this.rig.rotation.x, 0, into), lerp(this.rig.rotation.y, game.lean * 0.1, into), lerp(this.rig.rotation.z, -game.lean * 0.045, into));
    }
    const pixels = mix("pixels");
    this.rig.updateMatrix();
    const eye = this.v.t.copy(cam).applyMatrix4(this.inverse.copy(this.rig.matrix).invert());
    this.shell.update(dt, explode, time, come, eye, still ? 1 : this.intro);
    this.shell.setVisible(shell, come.swarm < 1 ? pixels : 0, shell > 0.4, come.plate);
    // Leaving the shells behind: they slide out along their own axis
    const leave = 1 - shell;
    this.shell.front.position.z += leave * leave * 16;
    this.shell.back.position.z -= leave * leave * 16;
    this.shell.panel.position.z = explode * PANEL_Z + (1 - pixels) * 7;
    const boardUp = mix("board");
    this.board.group.visible = boardUp > 0.02;
    this.board.group.position.z = BOARD_Z - explode * 2.1 - (1 - boardUp) * 9;
    this.board.wake(come.charge, come.wave, come.surge);
    this.board.update(dt, mix("sun") > 0.2 && !this.rehearsing, Math.max(explode, 1 - shell, come.room), (id) => lerp(up(a.id, id), up(b.id, id), k) * come.stand(Math.abs(PARTS[id as PartId][0] - CENTRE.x) / 6), this.sees);
    this.shell.drape(this.shell.panel.position.z, this.board.group.position.z, shell > 0.02 && come.front === 0);
    const { lit, dawn } = come;
    // Only while it is shut in: with the case open it shows up as a hot spot on bare glass
    this.ember.intensity = shell * lit * Math.pow(1 - explode, 2) * (24 + Math.sin(time * 1.9) * 2.5 + Math.sin(time * 5.3) * 1.2);
    this.ember.position.set(Math.sin(time * 0.37) * 3.4, -0.6, this.board.group.position.z + 0.4);
    if (come.surge > 0) {
      // The surge lights the board it runs through
      this.ember.intensity = come.surge * 20;
      this.ember.position.set(CENTRE.x, CENTRE.y, BOARD_Z + 1.5 + come.wave * 0.12);
    }
    this.oled.intensity = lit * mix("glow") * shell * 5;
    this.oled.position.set(0, 0, this.shell.panel.position.z + 1.1);
    this.oled.color.set("#cfe8f0");
    if (spark.power > 0.01) {
      // The console's own lamp is off down here, so the arcs may borrow it
      this.oled.intensity = spark.power * 9;
      this.oled.color.set("#8fb4ff");
      this.oled.position.set(PARTS.coil[0], PARTS.coil[1], this.board.group.position.z).add(spark.at);
    }

    /* Name: behind the console, so the shell refracts it */
    this.name.group.visible = a.id === "hero";
    if (this.name.group.visible) {
      const view = { w: this.w, h: this.h, shiftX: sx * this.w, shiftY: sy * this.h, depth: reach + 7 };
      this.name.update(this.nameAt, this.camera, view, { x: p.px, y: p.py, on: p.inside && !still && !this.inGame && this.landed }, Math.max(into, come.name), this.nameColor, dt);
    }

    /* Glass */
    if (shatter > 0.02 && !this.glass.hits.length) {
      if (this.rehearsing) this.glass.hit(0.9, 0.35);
      else this.crack(0.9, 0.35);
    }
    const g = this.glass.uniforms;
    this.brokenNow = damp(this.brokenNow, this.broken, this.broken > 0 ? 2.4 : 9, dt);
    g.uBreak.value = Math.max(ramp(shatter, 0.03, 1) * 1.02, this.brokenNow);
    g.uFaint.value = game.playing ? into * (1 - clamp(this.jolt * 1.4)) : 0;
    g.uTime.value = still ? 0 : time;
    g.uPointer.value.set(p.sx, p.sy);
    g.uDay.value = 1 - ramp(shatter, 0.86, 1);
    this.glass.mesh.visible = shatter < 0.995 && come.glass < 1;
    this.glass.mesh.position.z = 0.2 + come.glass * 6;

    /* Pixels */
    const f = this.field.uniforms;
    this.screen.show(near.stop.program);
    f.uLift.value = mix("lift");
    f.uGlow.value = mix("glow");
    // Between projects the display bursts and rebuilds itself as the next one
    const swap = !still && s.lift > 0.2 && e.lift > 0.2 && s.shell + e.shell === 0 ? Math.sin(k * Math.PI) : 0;
    f.uOpen.value = mix("open") + swap * 0.62 + come.swarm * 0.8;
    f.uShy.value = come.swarm > 0 ? 1 : 0;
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
    if (this.shell.panel.visible) this.field.update(this.screen.tick(dt), dt, near.stop.lift < 0.05 ? 60 : 9);

    /* Light and sky */
    const sun = mix("sun");
    this.sun.intensity = sun * 3.4 * (1 - hush * 0.62);
    // On the bench the sun is behind everything, so the key comes round to the camera's side and cools off
    this.key.intensity = lerp(1.1, 1.5, sun) * dawn * (1 - come.pitch * 0.55) * (1 - hush * 0.5);
    this.key.position.set(-6, lerp(9, -9, sun), lerp(12, 7, sun));
    this.sky.intensity = lerp(0.35, 0.5, sun) * dawn;
    this.scene.environmentIntensity = lerp(1, 0.7, sun) * dawn;
    // The sun hangs just past the subject, a little to the left, wherever the camera is looking
    const bearing = Math.atan2(look.y - cam.y, look.x - cam.x) + lerp(0.1, -0.04, portrait);
    if (sun > 0.02) {
      const angle = Math.round(bearing * 60) / 60;
      this.sun.position.set(Math.cos(angle) * 12, Math.sin(angle) * 12, BOARD_Z + 4.1);
      // Redrawing every shadow costs as much as drawing the scene. Every other frame is plenty
      this.skipShade = !this.skipShade && !this.rehearsing;
      if (angle !== this.sunAngle || (this.board.moving && !this.skipShade)) {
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
    this.skyA.multiplyScalar(dawn);
    this.skyB.multiplyScalar(dawn);
    this.camera.updateMatrixWorld();
    const u = this.backdrop.uniforms;
    u.uSkyA.value.copy(this.skyA);
    u.uSkyB.value.copy(this.skyB);
    u.uTime.value = still ? 0 : time;
    u.uHalo.value = mix("halo") * dawn * lerp(0.6, 1, lit);
    const heat = Math.max(mix("heat"), run * 0.9);
    temper(heat, u.uLampA.value).multiplyScalar(lerp(0.4, 0.3, heat));
    temper(clamp(heat * 0.35 + 0.72), u.uLampB.value).multiplyScalar(0.55);
    if (this.paletteMix > 0.01 && this.palette.length) {
      u.uLampA.value.lerp(this.v2.copy(this.palette[2]).multiplyScalar(1.5), this.paletteMix);
      u.uLampB.value.lerp(this.v2.copy(this.palette[4]).multiplyScalar(1.4), this.paletteMix);
    }
    this.key.color.copy(temper(heat * 0.45, this.v2).lerp(FILL, sun));
    this.field.uniforms.uKey.value.copy(this.v2);
    // In the overview it rests on the horizon, clear of the title
    const overview = (a.id === "lab" ? 1 - k : 0) + (b.id === "lab" ? k : 0);
    // The disc sits lower than the light that comes from it, so it stays in frame
    const disc = this.v.t.set(cam.x + Math.cos(bearing) * 60, cam.y + Math.sin(bearing) * 60, cam.z - lerp(3.2 + overview * 10.5, 17, portrait)).project(this.camera);
    // and it never climbs up behind the menu, however short the window is
    // On a phone the words are above the subject, not beside it, so the sun stays down behind the subject
    const height = Math.min(disc.y * 0.5 + 0.5, lerp(0.765, 0.385, portrait));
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
    this.dust.update((still ? 0 : time) + this.gust, this.camera, this.h * this.dpr, reach, this.dustColor, Math.max((0.7 - mix("metal") * 0.7) * dawn, storm));
    this.dust.uniforms.uStorm.value = storm;
    (this.dust.points.material as THREE.Material).depthTest = storm === 0;
    this.dust.points.visible = near.id !== "shell" || storm > 0;

    this.scene.updateMatrixWorld();
    this.frustum.setFromProjectionMatrix(this.inverse.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse));
    this.field.syncNormals(this.camera);
    this.lens.focus.distance = reach;
    this.lens.focus.strength = Math.max(mix("dof"), come.pitch * 0.9);
    this.lens.speed = still ? 0 : this.speed;
    this.backdrop.prepare(this.renderer);
    this.lens.render(this.scene, this.camera, still ? 0 : time);
  }

  /** How it is getting on, on a machine I cannot see. */
  private vitals(): Vitals {
    const { pace, dpr, w, h, frames } = this;
    const { width, height } = this.renderer.domElement;
    const spent = frames.reduce((a, b) => a + b, 0) || 1;
    return {
      gpu: this.gpu,
      hz: Math.round(1000 / pace.period),
      fps: Math.round((1000 * frames.length) / spent),
      late: frames.filter((ms) => ms > pace.wanted + pace.period * 0.6).length / Math.max(1, frames.length),
      scene: [Math.round(w * dpr), Math.round(h * dpr)],
      canvas: [width, height],
    };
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
      every: this.pace.every,
      period: this.pace.period,
      playing: this.screen.playing,
      depth: this.screen.game.depth,
      mode: this.screen.game.mode,
      release: this.release.active,
      cracks: this.glass.hits.length,
      fan: this.board.fanRate,
      phone: this.board.phonePlaying,
      buttonA: at(this.shell.hitTargets.find((m) => m.userData.button === "a")!),
      calls: this.renderer.info.render.calls,
      triangles: this.renderer.info.render.triangles,
    };
  }
}
