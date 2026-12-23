import * as THREE from "three";
import { Kit, Little, air, box, cyl, devkit, hose, loose, ring, sheet, turned } from "../kit";
import { drawText } from "../font5x7";
import { clamp, damp, lerp, rng } from "../math";
import { weather } from "../surface";
import type { Part, Site } from "./site";

const R = 0.52;
/** Middle of the blades, and how far the head looks up. */
const HUB = 0.94;
const FOOT = [0.42, 0.42];
/** Seconds: the words cross the air, get heard, and only then does anything happen. */
const HEARD = 0.75;

/** U2: a desk fan, and the small board that listens for it. */
export class Fan implements Part {
  speed = 0;
  private on = false;
  private head = new THREE.Group();
  private blades = new THREE.Group();
  private blur: THREE.Mesh<THREE.CircleGeometry, THREE.ShaderMaterial>;
  private ears: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>[] = [];
  private lamp = weather(new THREE.MeshStandardMaterial({ color: "#241308", emissive: "#ff9a4a", emissiveIntensity: 0.3 }));
  private view = new Little(64, 32, 0.44, 4);
  private saidAt = -9;
  private asked = false;
  private drawn = 0;
  private time = 0;
  private sound = Float32Array.from({ length: 64 }, () => 0);
  private random = rng(4);

  constructor(site: Site) {
    const { root, mats, fine } = site;
    const kit = new Kit();
    const cream = "#cdc5b2";

    /* Foot and neck */
    kit.add("paint", turned([[0, 0.1], [0.12, 0.1], [0.28, 0.075], [0.36, 0.035], [0.37, 0.012], [0.36, 0], [0, 0]].reverse() as [number, number][], 64), FOOT[0], FOOT[1], 0, undefined, cream);
    kit.add("copper", ring(0.366, 0.008, 64), FOOT[0], FOOT[1], 0.018);
    kit.add("paint", hose(loose([[FOOT[0], FOOT[1] + 0.02, 0.06], [FOOT[0], FOOT[1] + 0.03, 0.4], [FOOT[0], FOOT[1] + 0.02, 0.6], [FOOT[0], FOOT[1] - 0.02, HUB - 0.12]]), 0.046, 20, 18), 0, 0, 0, undefined, cream);
    kit.add("steel", ring(0.05, 0.012, 32), FOOT[0], FOOT[1] + 0.02, 0.12);
    for (let i = 0; i < 3; i++) kit.add("gloss", cyl(0.026, 0.02, 18), FOOT[0] - 0.09 + i * 0.09, FOOT[1] - 0.27, 0.062, [-0.35, 0, 0], i ? "#3a3d3e" : "#c8541f");

    /* Head */
    const { head } = this;
    const h = new Kit();
    // Faces -y. Built facing up, then stood on its edge
    const up: [number, number, number] = [Math.PI / 2, 0, 0];
    const add = (mat: Parameters<Kit["add"]>[0], g: THREE.BufferGeometry, y = 0, color?: string) => h.add(mat, g, 0, y, 0, up, color);
    add("paint", turned([[0, 0.36], [0.07, 0.35], [0.13, 0.3], [0.155, 0.2], [0.155, 0.06], [0.12, 0.02], [0, 0.02]].reverse() as [number, number][], 40).rotateX(Math.PI), 0.06, cream);
    add("copper", cyl(0.158, 0.014, 40), 0.17);
    const wire = 0.0068;
    const spokes = fine ? 44 : 30;
    /* Cage: rings tie the spokes, spokes bulge like a lens */
    for (const face of [-1, 1]) {
      const deep = (r: number) => face * (0.05 + 0.1 * (1 - Math.pow(r / R, 2.4)));
      for (const r of [0.2, 0.36, R]) add("steel", ring(r, r === R ? 0.013 : wire, 72, 7), deep(r));
      const one = (a: number) => {
        const pts = [0.085, 0.2, 0.32, 0.43, R - 0.01, R].map((r, i) => [Math.cos(a) * r, deep(r) * (i === 5 ? 0.6 : 1), Math.sin(a) * r] as [number, number, number]);
        return hose(loose(pts), wire * 0.8, 10, 5);
      };
      for (let i = 0; i < spokes; i++) h.add("steel", one((i / spokes) * Math.PI * 2));
    }
    add("steel", ring(R + 0.006, 0.019, 90, 10), 0);
    add("paint", turned([[0, 0.022], [0.06, 0.02], [0.088, 0.006], [0.09, -0.004], [0, -0.004]].reverse() as [number, number][], 40), -0.152, "#1b1f21");
    add("copper", cyl(0.032, 0.01, 28), -0.178);
    h.build(mats, head);

    /* Blades: four paddles with a twist in them */
    const petal = new THREE.PlaneGeometry(1, 1, 10, 14);
    const p = petal.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const v = p.getY(i) + 0.5;
      const u = p.getX(i);
      const r = lerp(0.07, R - 0.055, v);
      const wide = lerp(0.42, 1.24, Math.sin(clamp(v * 1.12) * Math.PI * 0.62)) * (1 - Math.pow(clamp((v - 0.72) / 0.3), 2.4) * 0.45);
      const a = u * wide + v * 0.42;
      p.setXYZ(i, Math.cos(a) * r, -u * lerp(0.15, 0.1, v) + 0.012 * Math.sin(v * 3), Math.sin(a) * r);
    }
    petal.computeVertexNormals();
    const blade = sheet(petal);
    const bladeMat = weather(new THREE.MeshStandardMaterial({ color: "#d06a30", metalness: 1, roughness: 0.32 }), { smudge: 0.25, scratch: 0.2 });
    for (let i = 0; i < 4; i++) {
      const b = new THREE.Mesh(blade, bladeMat);
      b.rotation.y = (i * Math.PI) / 2;
      b.castShadow = true;
      this.blades.add(b);
    }
    const hub = new THREE.Mesh(turned([[0, 0.05], [0.05, 0.045], [0.085, 0.02], [0.09, -0.04], [0, -0.04]].reverse() as [number, number][], 36).rotateX(Math.PI / 2), mats.copper);
    this.blades.add(hub);
    head.add(this.blades);
    // At speed there are no blades, only what they smear into
    this.blur = new THREE.Mesh(
      new THREE.CircleGeometry(R - 0.05, 64),
      air("blades")
    );
    this.blur.rotation.x = Math.PI / 2;
    head.add(this.blur);
    head.position.set(FOOT[0], FOOT[1] - 0.12, HUB);
    head.rotation.order = "ZXY";
    root.add(head);

    /* The listener: a board, a microphone on short legs, and a view of what it hears */
    kit.within([-0.58, -0.02, 0.09], [0, 0, 0.1], () => {
      devkit(kit, 0.98, 0.42);
      for (const x of [-0.36, 0.36]) for (const y of [-0.15, 0.15]) kit.add("gold", cyl(0.022, 0.09, 6), x, y, -0.045);
    });
    kit.within([-0.98, -0.52, 0], [0, 0, 0.16], () => {
      kit.add("epoxy", box(0.26, 0.07, 0.07, 0.008), 0, 0.045, 0.035);
      kit.within([0, 0.03, 0.22], [1.25, 0, 0], () => {
        kit.add("paint", cyl(0.17, 0.028, 44), 0, 0, 0, undefined, "#3a2352");
        kit.add("gold", ring(0.17, 0.008, 44), 0, 0, 0.006);
        kit.add("metal", box(0.15, 0.115, 0.045, 0.012), 0, 0.02, 0.03);
        kit.add("epoxy", cyl(0.012, 0.004, 14), 0.035, 0.02, 0.0535);
        for (let i = 0; i < 5; i++) kit.add("gold", cyl(0.012, 0.03, 10), -0.08 + i * 0.04, -0.12, 0.004);
      });
    });
    const wires = ["#b3271c", "#111315", "#d9a12c", "#3f86c9", "#e9e4d8"];
    wires.forEach((c, i) => {
      const s = (i - 2) * 0.03;
      kit.add("paint", hose(loose([[-0.98 + s, -0.45, 0.05], [-1.0 + s, -0.36, 0.12 + i * 0.012], [-0.94 + s, -0.3, 0.17], [-0.86 + s * 1.6, -0.24, 0.13]]), 0.0095, 18, 6), 0, 0, 0, undefined, c);
    });
    kit.add("paint", hose(loose([[-0.12, 0.08, 0.13], [-0.04, 0.12, 0.2], [0.02, 0.22, 0.05], [0.1, 0.34, 0.025], [0.16, 0.4, 0.03]]), 0.013, 36, 7), 0, 0, 0, undefined, "#111315");
    kit.add("paint", hose(loose([[-0.15, 0.05, 0.13], [-0.05, 0.07, 0.23], [0.04, 0.16, 0.05], [0.1, 0.28, 0.025], [0.16, 0.34, 0.04]]), 0.013, 36, 7), 0, 0, 0, undefined, "#b3271c");
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.02, 14, 10), this.lamp);
    lamp.position.set(-0.76, -0.06, 0.15);
    root.add(lamp);
    kit.within([-0.36, -0.5, 0.19], [1.2, 0, -0.06], () => {
      kit.add("paint", box(0.52, 0.32, 0.03, 0.012), 0, 0, 0, undefined, "#101416");
      kit.add("steel", box(0.03, 0.03, 0.2, 0.004), -0.18, -0.06, -0.1);
      kit.add("steel", box(0.03, 0.03, 0.2, 0.004), 0.18, -0.06, -0.1);
    });
    const face = new THREE.Group();
    face.position.set(-0.36, -0.5, 0.19);
    face.rotation.set(1.2, 0, -0.06);
    this.view.mesh.position.set(0, 0.01, 0.0165);
    this.view.material.emissiveIntensity = 1.7;
    face.add(this.view.mesh);
    root.add(face);
    kit.build(mats, root);

    for (let i = 0; i < 3; i++) {
      const wave = new THREE.Mesh(
        new THREE.SphereGeometry(1, 40, 20, 0, Math.PI * 2, 0, 1.0).rotateX(Math.PI / 2) as THREE.SphereGeometry,
        air("voice")
      );
      wave.position.set(-0.98, -0.56, 0.24);
      wave.rotation.set(Math.PI / 2 + 0.3, 0, -0.35, "ZXY");
      this.ears.push(wave);
      root.add(wave);
    }
  }

  trigger(value?: number | boolean) {
    this.asked = typeof value === "boolean" ? value : !this.asked;
    this.saidAt = this.time;
  }

  update(dt: number, time: number, near: number) {
    this.time = time;
    if (near < 0.02 && this.speed < 0.01) return false;
    const age = time - this.saidAt;
    if (age > HEARD) this.on = this.asked;
    this.speed = damp(this.speed, this.on ? 24 : 0, this.on ? 1.2 : 0.75, dt);
    this.blades.rotation.y += this.speed * dt;
    const fast = clamp((this.speed - 6) / 13);
    this.blades.children.forEach((b, i) => (b.visible = i === 4 || fast < 0.98));
    this.blur.material.uniforms.uFade.value = fast;
    this.blur.material.uniforms.uTurn.value = time * 3.1;
    this.blur.visible = fast > 0.01;
    // Looks around, like they all do
    this.head.rotation.z = -0.3 + Math.sin(time * 0.5) * 0.32 * clamp(this.speed / 20);
    this.head.rotation.x = -0.1 + Math.sin(time * 61) * 0.0016 * fast;
    this.lamp.emissiveIntensity = damp(this.lamp.emissiveIntensity, age > HEARD - 0.1 && age < HEARD + 0.7 ? 14 : this.on ? 3 : 0.5, 14, dt);
    this.ears.forEach((e, i) => {
      const t = (age - i * 0.13) / 0.55;
      e.visible = t > 0 && t < 1;
      // Inwards: these are arriving
      e.scale.setScalar(lerp(1.15, 0.12, clamp(t)));
      e.material.uniforms.uFade.value = clamp(t * 4) * near * (1 - clamp(t) * 0.4);
    });
    if (time - this.drawn > 1 / 24) {
      this.drawn = time;
      const { sound, random } = this;
      sound.copyWithin(0, 1);
      // Two syllables, then the room again
      const t = age - 0.12;
      const talk = Math.exp(-Math.pow((t - 0.16) / 0.1, 2)) + Math.exp(-Math.pow((t - 0.46) / 0.11, 2));
      sound[63] = Math.max(random() * 0.12 + this.speed * 0.006 * random(), talk * (0.55 + random() * 0.45));
      const heard = age > HEARD && age < HEARD + 2.2;
      this.view.draw("#ffc58a", (ctx) => {
        for (let x = 0; x < 64; x++) {
          const v = Math.round(sound[x] * 9);
          ctx.globalAlpha = heard ? 0.4 : 1;
          ctx.fillRect(x, 11 - v, 1, v * 2 + 1);
        }
        ctx.globalAlpha = 1;
        const text = heard ? (this.asked ? "FAN ON" : "FAN OFF") : "LISTENING";
        drawText(ctx, text, 32 - (text.length * 6 - 1) / 2, 23);
        if (heard) ctx.fillRect(0, 31, 64 * clamp((age - HEARD) * 5), 1);
      });
    }
    return this.speed > 0.05;
  }
}
