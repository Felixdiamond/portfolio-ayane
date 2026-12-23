import * as THREE from "three";
import type { PadState, PartId } from "@/lib/bus";
import { makeCanvas, type Ctx } from "./canvas";
import { Kit, box, cyl, inside, print, type Mats } from "./kit";
import { clamp, damp, rng, smooth } from "./math";
import { Adder } from "./parts/adder";
import { Bridge } from "./parts/bridge";
import { Coil } from "./parts/coil";
import { Deck, chip } from "./parts/deck";
import { Fan } from "./parts/fan";
import { Plant } from "./parts/plant";
import type { Part, Site } from "./parts/site";
import { BOARD_H, BOARD_W, KEEPOUT, LABELS, PARTS, TRACE, VIA, lanesOf, offset, routeBoard, type V2 } from "./route";
import { CENTRE } from "./boot";
import { weather, type Copper } from "./surface";
import { roundedShape } from "./console";

/* ---------------------------------------------------------------- routing */

function ribbon(path: V2[], width: number, z: number, seed: number, out: { pos: number[]; len: number[] }) {
  const l = offset(path, width / 2);
  const r = offset(path, -width / 2);
  let dist = 0;
  for (let i = 0; i < path.length - 1; i++) {
    const step = Math.hypot(path[i + 1][0] - path[i][0], path[i + 1][1] - path[i][1]);
    const quad = [r[i], r[i + 1], l[i + 1], r[i], l[i + 1], l[i]];
    const at = [dist, dist + step, dist + step, dist, dist + step, dist];
    quad.forEach((p, j) => {
      out.pos.push(p[0], p[1], z);
      out.len.push(at[j], seed);
    });
    dist += step;
  }
}

function ring(x: number, y: number, r0: number, r1: number, z: number, out: { pos: number[]; len: number[] }) {
  const n = r1 > 0.1 ? 96 : 18;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const b = ((i + 1) / n) * Math.PI * 2;
    const p = (t: number, r: number) => [x + Math.cos(t) * r, y + Math.sin(t) * r];
    for (const q of [p(a, r0), p(a, r1), p(b, r1), p(a, r0), p(b, r1), p(b, r0)]) {
      out.pos.push(q[0], q[1], z);
      out.len.push(0, -1);
    }
  }
}

/* ------------------------------------------------------------------ mask */

/** Solder mask as it really looks: a copper pour under black lacquer, with moats cut around every trace. */
function paintMask(buried: V2[][], bare: V2[][], spots: V2[], width: number) {
  const k = width / BOARD_W;
  const c = makeCanvas(width, BOARD_H * k);
  const h = makeCanvas(width / 2, (BOARD_H * k) / 2);
  const random = rng(5);
  const lines = (ctx: Ctx, set: V2[][], w: number, style: string) => {
    ctx.strokeStyle = style;
    ctx.lineWidth = w;
    ctx.lineJoin = ctx.lineCap = "round";
    ctx.beginPath();
    for (const lane of set) lane.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.stroke();
  };
  const layer = (ctx: Ctx, scale: number, pour: string, moat: string, trace: string) => {
    ctx.setTransform(scale, 0, 0, -scale, (BOARD_W / 2) * scale, (BOARD_H / 2) * scale);
    ctx.fillStyle = pour;
    ctx.fillRect(-BOARD_W, -BOARD_H, BOARD_W * 2, BOARD_H * 2);
    lines(ctx, buried, 0.082, moat);
    lines(ctx, bare, 0.09, moat);
    ctx.fillStyle = moat;
    for (const [x, y, w, d] of KEEPOUT) {
      ctx.beginPath();
      ctx.roundRect(x - w / 2, y - d / 2, w, d, 0.06);
      ctx.fill();
    }
    lines(ctx, buried, 0.034, trace);
  };
  const ctx = c.getContext("2d")!;
  layer(ctx, k, "#15191b", "#090b0c", "#23282a");
  // Stitching vias through the pour
  for (let i = 0; i < 520; i++) {
    const x = (random() - 0.5) * BOARD_W;
    const y = (random() - 0.5) * BOARD_H;
    ctx.fillStyle = "#33302d";
    ctx.beginPath();
    ctx.arc(x, y, 0.02, 0, 7);
    ctx.fill();
    ctx.fillStyle = "#050607";
    ctx.beginPath();
    ctx.arc(x, y, 0.009, 0, 7);
    ctx.fill();
  }
  // Reference designators, the small print of any board
  ctx.setTransform(k, 0, 0, k, (BOARD_W / 2) * k, (BOARD_H / 2) * k);
  ctx.font = `600 ${0.075}px "JetBrains Mono", monospace`;
  ctx.fillStyle = "rgba(226, 230, 228, 0.72)";
  spots.forEach(([x, y], i) => ctx.fillText(`${"RCRCUQLD"[i % 8]}${i + 1}`, x + 0.13, -y - 0.09));
  ctx.strokeStyle = "rgba(226, 230, 228, 0.6)";
  ctx.lineWidth = 0.012;
  for (const [x, y, w, d] of KEEPOUT.slice(0, 6)) {
    const a = 0.16;
    for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      ctx.beginPath();
      ctx.moveTo(x + (sx * w) / 2, -y + (sy * d) / 2 - sy * a);
      ctx.lineTo(x + (sx * w) / 2, -y + (sy * d) / 2);
      ctx.lineTo(x + (sx * w) / 2 - sx * a, -y + (sy * d) / 2);
      ctx.stroke();
    }
  }
  layer(h.getContext("2d")!, k / 2, "#b0b0b0", "#3c3c3c", "#c4c4c4");
  const wrap = (canvas: OffscreenCanvas, color: boolean) => {
    const t = new THREE.CanvasTexture(canvas);
    if (color) t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    // Extruded faces carry their own x and y as UVs
    t.repeat.set(1 / BOARD_W, 1 / BOARD_H);
    t.offset.set(0.5, 0.5);
    return t;
  };
  return { map: wrap(c, true), height: wrap(h, false) };
}

/* -------------------------------------------------------------- contacts */

/** Where a part meets the board, light does not get in. Soft pools, drawn once. */
function contacts(list: [number, number, number, number, number][]) {
  const pos: number[] = [];
  const loc: number[] = [];
  const dim: number[] = [];
  for (const [x, y, w, d, s] of list) {
    const m = 0.1 + s * 0.22;
    const hw = w / 2 + m;
    const hd = d / 2 + m;
    for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]]) {
      pos.push(x + a * hw, y + b * hd, 0.0095);
      loc.push(a * hw, b * hd);
      dim.push(w / 2, d / 2, m);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("aAt", new THREE.Float32BufferAttribute(loc, 2));
  g.setAttribute("aBox", new THREE.Float32BufferAttribute(dim, 3));
  const mesh = new THREE.Mesh(
    g,
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      vertexShader: "attribute vec2 aAt; attribute vec3 aBox; varying vec2 vAt; varying vec3 vBox; void main() { vAt = aAt; vBox = aBox; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
      fragmentShader: "varying vec2 vAt; varying vec3 vBox; void main() { vec2 q = max(abs(vAt) - vBox.xy + 0.02, 0.0); float a = 1.0 - clamp(length(q) / vBox.z, 0.0, 1.0); gl_FragColor = vec4(0.0, 0.0, 0.0, a * a * 0.82); }",
    })
  );
  mesh.renderOrder = 1;
  return mesh;
}

/* ------------------------------------------------------------ silkscreen */

function silkscreen(labels: { text: string; x: number; y: number; size: number; color?: string; z?: number }[]) {
  const group = new THREE.Group();
  const ruler = makeCanvas(8, 8).getContext("2d")!;
  const px = 96;
  const font = `700 ${px}px "JetBrains Mono", monospace`;
  ruler.font = font;
  for (const l of labels) {
    const w = Math.ceil(ruler.measureText(l.text).width) + 8;
    const h = Math.floor(px * 1.2);
    const mesh = print((l.size * w) / h, w, h, (ctx) => {
      ctx.font = font;
      ctx.fillStyle = l.color ?? "#f3f7ee";
      ctx.textBaseline = "middle";
      ctx.fillText(l.text, 4, h / 2);
    });
    mesh.position.set(l.x, l.y, l.z ?? 0.012);
    group.add(mesh);
  }
  return group;
}

/* ----------------------------------------------------------------- board */

export class Board {
  readonly group = new THREE.Group();
  readonly targets: THREE.Mesh[] = [];
  private current: Copper = { uTime: { value: 0 }, uPower: { value: 0.25 }, uCharge: { value: 0 }, uSurge: { value: new THREE.Vector4(CENTRE.x, CENTRE.y, 0, 0) } };
  /** Everything built here rides its own lift: up when the camera is there, down inside the board when it is not. */
  private lifts = {} as Record<PartId, THREE.Group>;
  private raised = {} as Record<PartId, number>;
  private grown = 0;
  private parts: Record<PartId, Part>;
  private deck: Deck;
  private bridge: Bridge;
  private plant: Plant;
  private fan: Fan;
  readonly coil: Coil;
  readonly adder: Adder;
  private power = weather(new THREE.MeshStandardMaterial({ color: "#2a1a14", roughness: 0.3, emissive: "#ff8a3d", emissiveIntensity: 6 }));
  /** Where news from the bench goes. */
  tell: Site["tell"] = () => {};
  private time = 0;
  moving = false;

  constructor(quality: "high" | "low") {
    const std = (o: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial(o);
    const mats: Mats = {
      epoxy: weather(std({ color: "#0c0d0f", roughness: 0.5 }), { bump: 0.24, bumpScale: 170, smudge: 0.12 }),
      metal: weather(std({ color: "#a3a9ac", metalness: 1, roughness: 0.45, envMapIntensity: 0.62 }), { smudge: 0.1, smudgeScale: 1.1, scratch: 0.32, bump: 0.04, bumpScale: 120 }),
      steel: weather(std({ color: "#aab2b6", metalness: 1, roughness: 0.16 }), { smudge: 0.18, scratch: 0.2 }),
      gold: weather(std({ color: "#efae62", metalness: 1, roughness: 0.28 }), { smudge: 0.2 }),
      copper: weather(std({ color: "#e07a3c", metalness: 1, roughness: 0.26 }), { smudge: 0.25, scratch: 0.3 }),
      white: weather(std({ color: "#8f9597", roughness: 0.5 }), { bump: 0.2, bumpScale: 130, smudge: 0.2 }),
      sleeve: weather(std({ color: "#191d21", roughness: 0.36 }), { smudge: 0.24, scratch: 0.15 }),
      tan: weather(std({ color: "#7d6048", roughness: 0.5 }), { bump: 0.2, bumpScale: 150 }),
      green: std({}),
      // Brushed aluminium, not mirror: these sit right under the key light
      lid: weather(std({ color: "#565b5e", metalness: 0.85, roughness: 0.58, envMapIntensity: 0.5 }), { scratch: 0.2, bump: 0.05, bumpScale: 90 }),
      soil: weather(std({ color: "#1d1411", roughness: 1 }), { bump: 2.6, bumpScale: 34 }),
      paint: weather(std({ roughness: 0.48 }), { tint: true, bump: 0.1, bumpScale: 110, smudge: 0.16 }),
      gloss: weather(std({ roughness: 0.16 }), { tint: true, smudge: 0.14, scratch: 0.12 }),
    };

    /* Laminate */
    const outline = roundedShape(BOARD_W, BOARD_H, 1.1) as THREE.Shape;
    outline.holes.push(new THREE.Path().absarc(VIA.x, VIA.y, VIA.r, 0, Math.PI * 2, true));
    for (const [x, y] of [[-5.2, 2.05], [5.2, 2.05], [-5.2, -2.0]]) {
      outline.holes.push(new THREE.Path().absarc(x, y, 0.17, 0, Math.PI * 2, true));
    }
    const slab = new THREE.ExtrudeGeometry(outline, { depth: 0.16, bevelEnabled: false, curveSegments: 40 });
    slab.translate(0, 0, -0.16);
    const { buses, spots } = routeBoard();
    const traces = { pos: [] as number[], len: [] as number[] };
    const buried: V2[][] = [];
    const bare: V2[][] = [];
    for (const bus of buses) {
      lanesOf(bus).forEach((lane, l) => {
        (bus.bare ? bare : buried).push(lane);
        if (bus.bare) ribbon(lane, TRACE, 0.006, bus.seed + l * 0.037, traces);
        for (const end of [lane[0], lane[lane.length - 1]]) ring(end[0], end[1], 0.013, bus.bare ? 0.033 : 0.03, 0.008, traces);
      });
    }
    const mask = paintMask(buried, bare, spots, quality === "high" ? 4096 : 2048);
    mats.green = weather(
      new THREE.MeshPhysicalMaterial({ map: mask.map, bumpMap: mask.height, bumpScale: 0.6, roughness: 0.58, specularIntensity: 0.4, clearcoat: 0.3, clearcoatRoughness: 0.3 }),
      { smudge: 0.2, smudgeScale: 1.4 }
    );
    const edge = weather(std({ color: "#1a1613", roughness: 0.85 }), { bump: 0.8, bumpScale: 50 });
    const pcb = new THREE.Mesh(slab, [mats.green, edge]);
    pcb.receiveShadow = true;
    this.group.add(pcb);

    /* Copper */
    for (const [x, y] of [[-5.2, 2.05], [5.2, 2.05], [-5.2, -2.0]]) ring(x, y, 0.17, 0.3, 0.006, traces);
    ring(VIA.x, VIA.y, VIA.r, VIA.r + 0.17, 0.007, traces);
    const tg = new THREE.BufferGeometry();
    tg.setAttribute("position", new THREE.Float32BufferAttribute(traces.pos, 3));
    tg.setAttribute("aRun", new THREE.Float32BufferAttribute(traces.len, 2));
    const up = new Float32Array(traces.pos.length);
    for (let i = 2; i < up.length; i += 3) up[i] = 1;
    tg.setAttribute("normal", new THREE.BufferAttribute(up, 3));
    const copper = weather(std({ color: "#e88245", metalness: 1, roughness: 0.3 }), { smudge: 0.3, live: this.current });
    const traceMesh = new THREE.Mesh(tg, copper);
    traceMesh.receiveShadow = true;
    this.group.add(traceMesh);

    /* The plated hole: a copper tunnel */
    const barrel = new THREE.Mesh(inside(new THREE.CylinderGeometry(VIA.r - 0.004, VIA.r - 0.004, 0.17, 96, 1, true).rotateX(Math.PI / 2)), mats.copper);
    barrel.position.set(VIA.x, VIA.y, -0.078);
    this.group.add(barrel);

    const kit = new Kit();
    const fine = quality === "high";
    const ghost = new THREE.MeshBasicMaterial({ visible: false });
    const site = (id: PartId): Site => {
      const lift = new THREE.Group();
      const root = new THREE.Group();
      root.position.set(PARTS[id][0], PARTS[id][1], 0);
      lift.add(root);
      this.lifts[id] = lift;
      this.raised[id] = 1;
      this.group.add(lift);
      return {
        root,
        mats,
        fine,
        tell: (name, payload) => this.tell(name, payload),
        target: (o, data) => {
          const mesh = o as THREE.Mesh;
          mesh.material = ghost;
          Object.assign(mesh.userData, { part: id }, data);
          this.targets.push(mesh);
        },
      };
    };
    this.parts = {
      deck: (this.deck = new Deck(site("deck"))),
      fan: (this.fan = new Fan(site("fan"))),
      plant: (this.plant = new Plant(site("plant"))),
      bridge: (this.bridge = new Bridge(site("bridge"))),
      coil: (this.coil = new Coil(site("coil"))),
      adder: (this.adder = new Adder(site("adder"))),
    };
    kit.within([PARTS.deck[0], PARTS.deck[1], 0], [0, 0, 0], () => chip(kit));
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.03, 16, 12), this.power);
    lamp.position.set(PARTS.deck[0] + 0.78, PARTS.deck[1] - 0.6, 0.06);
    this.group.add(lamp);
    this.buildFiller(kit, spots);
    kit.build(mats, this.group);
    this.group.add(contacts([...spots.map(([x, y]) => [x, y, 0.18, 0.13, 0.25] as [number, number, number, number, number]), [PARTS.deck[0], PARTS.deck[1], 1.16, 1.66, 0.7]]));
    this.group.add(
      silkscreen([
        ...LABELS,
        { text: "ESP32-S3", x: PARTS.deck[0], y: PARTS.deck[1] - 0.06, size: 0.17, color: "#1a1d1f", z: 0.238 },
        { text: "240MHz  8MB", x: PARTS.deck[0], y: PARTS.deck[1] - 0.3, size: 0.09, color: "#2a2e30", z: 0.238 },
      ])
    );
    /* Tap anywhere on a part, unless something finer is in the way. These sit well behind what they cover */
    for (const [id, w, d, h] of [["deck", 1.8, 0.3, 1.3], ["fan", 1.2, 0.3, 1.5], ["plant", 1.2, 0.4, 1.9], ["coil", 2.3, 0.3, 1.4]] as [PartId, number, number, number][]) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, d, h), ghost);
      m.position.set(0, id === "deck" ? 1.3 : 0.1, h / 2);
      m.userData.part = id;
      this.lifts[id].children[0].add(m);
      this.targets.push(m);
    }
  }

  /** The rest of the city: passives, cans, crystals and headers. */
  private buildFiller(kit: Kit, spots: V2[]) {
    const random = rng(77);
    const busy = (x: number, y: number) => Object.values(PARTS).some(([px, py]) => Math.abs(x - px) < 1.15 && Math.abs(y - py) < 1.8);
    for (const [x, y] of spots) {
      const k = random();
      const turn = random() < 0.5 ? 0 : Math.PI / 2;
      const r: [number, number, number] = [0, 0, turn];
      const across = (d: number): V2 => (turn ? [0, d] : [d, 0]);
      if (k < 0.42) {
        kit.add(random() < 0.6 ? "tan" : "epoxy", box(0.11, 0.08, 0.06, 0.008), x, y, 0.035, r);
        for (const s of [-1, 1]) kit.add("metal", box(0.035, 0.084, 0.064, 0.008), x + across(s * 0.07)[0], y + across(s * 0.07)[1], 0.035, r);
      } else if (k < 0.62) {
        kit.add("epoxy", box(0.2, 0.13, 0.08, 0.01), x, y, 0.05, r);
        for (const s of [-1, 1]) for (const o of [-0.05, 0.05]) {
          kit.add("metal", box(0.03, 0.05, 0.03, 0.004), x + (turn ? s * 0.08 : o), y + (turn ? o : s * 0.08), 0.02);
        }
        // Nothing tall where something has to stand
      } else if (k < 0.8 && !busy(x, y)) {
        const h = 0.18 + random() * 0.34;
        const rad = 0.085 + random() * 0.05;
        kit.add(random() < 0.7 ? "sleeve" : "epoxy", cyl(rad, h, 24), x, y, h / 2);
        kit.add("lid", cyl(rad * 0.93, 0.012, 24), x, y, h + 0.004);
      } else if (k < 0.92 || busy(x, y)) {
        kit.add("metal", box(0.24, 0.1, 0.08, 0.035), x, y, 0.045, r);
      } else if (!busy(x, y)) {
        for (let i = -1; i <= 1; i++) {
          kit.add("epoxy", box(0.09, 0.09, 0.09, 0.006), x + across(i * 0.095)[0], y + across(i * 0.095)[1], 0.05);
          kit.add("gold", box(0.024, 0.024, 0.3, 0.003), x + across(i * 0.095)[0], y + across(i * 0.095)[1], 0.17);
        }
      }
    }
  }

  /* --------------------------------------------------------- interaction */

  trigger(id: PartId, value?: number | boolean) {
    this.parts[id].trigger(value);
    if (id === "deck") this.current.uPower.value = 1.6;
    this.moving = true;
  }

  pad(state: PadState) {
    this.bridge.input(state);
  }

  /** Before the power comes on, and as it does. */
  wake(charge: number, wave: number, surge: number) {
    this.current.uCharge.value = charge;
    this.current.uSurge.value.set(CENTRE.x, CENTRE.y, wave, surge);
    this.power.emissiveIntensity = 6 * (1 - charge);
  }

  /** `sees` says whether a ball around this point on the board is in the picture. */
  update(dt: number, awake: boolean, room: number, focus: (id: PartId) => number, sees: (x: number, y: number, r: number) => boolean) {
    // Nothing is left standing in a closed console: it would only be drawn twice, behind smoked glass. They come up as it opens
    const grown = (0.32 + 0.68 * room) * smooth(clamp(room / 0.12));
    if (Math.abs(grown - this.grown) > 1e-4) this.moving = true;
    this.grown = grown;
    for (const id of Object.keys(this.lifts) as PartId[]) {
      const up = focus(id);
      if (Math.abs(up - this.raised[id]) > 1e-4) this.moving = true;
      this.raised[id] = up;
      this.lifts[id].scale.z = Math.max(grown, 1e-3);
      this.lifts[id].position.z = (1 - up) * -2.3;
      this.lifts[id].visible = up > 0.01 && grown > 0.004;
    }
    this.current.uTime.value += dt;
    this.current.uPower.value = damp(this.current.uPower.value, awake ? 0.85 : 1.15, 1.6, dt);
    if (!awake) return;
    this.time += dt;
    this.plant.breeze(clamp(this.fan.speed / 24) * this.raised.fan);
    for (const id of Object.keys(this.parts) as PartId[]) {
      // Nobody waves at an empty room. One that has gone down still gets to put its things away
      if (this.raised[id] > 0.02 && !sees(PARTS[id][0], PARTS[id][1], 2)) continue;
      if (this.parts[id].update(dt, this.time, this.raised[id])) this.moving = true;
    }
    if (this.deck.surge >= 0) {
      // A new connection, felt by the whole board
      const t = this.deck.surge / 1.7;
      this.current.uSurge.value.set(PARTS.deck[0], PARTS.deck[1], t * 11, (1 - t) * 0.55);
    }
  }

  get phonePlaying() {
    return this.bridge.playing;
  }

  get fanRate() {
    return this.fan.speed;
  }

  /** How hard the camera should shake right now. */
  get recoil() {
    return this.coil.recoil;
  }
}
