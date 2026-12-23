import * as THREE from "three";
import { Kit, Little, air, box, cyl, film, hose, loose, ring, turned, winding, type V3 } from "../kit";
import { drawText, textWidth } from "../font5x7";
import { clamp, damp, lerp, smooth } from "../math";
import { limb, melt, sculpt, slab, trim, type Field } from "../sculpt";
import { weather } from "../surface";
import type { Part, Site } from "./site";

/** The barrel runs along x. Everything on the gun is measured from its middle. */
const BREECH = -0.24;
const MUZZLE = 1.14;
/** Each stage is shorter than the last: the slug spends less time in it. */
const STAGES = [
  { x: 0.0, l: 0.25 },
  { x: 0.29, l: 0.22 },
  { x: 0.55, l: 0.19 },
  { x: 0.785, l: 0.17 },
  { x: 1.0, l: 0.15 },
];
const R = 0.165;
const HEIGHT = 0.86;
const TURN = 0.34;
const FULL = 400;

/** One handful: a grip raked back, swelling into the palm, with the frame it hangs off. */
const grip: Field = (x, y, z) => {
  const frame = slab(x + 0.36, y, z + 0.2, 0.42, 0.085, 0.075, 0.035);
  let d = limb(x, y * 1.25, z, [-0.48, 0, -0.26], [-0.62, 0, -0.68], 0.105, 0.098);
  d = melt(d, limb(x, y * 1.25, z, [-0.5, 0, -0.42], [-0.55, 0, -0.52], 0.112, 0.112), 0.08);
  // Finger grooves
  for (let i = 0; i < 3; i++) d = trim(d, -(Math.hypot(x + 0.385 + i * 0.042, z + 0.37 + i * 0.115) - 0.036), 0.05);
  d = trim(d, -(z + 0.735) + 0.0, 0.03);
  return melt(d, frame, 0.07);
};
/** Trigger guard */
const guard = loose([[-0.4, 0, -0.33], [-0.3, 0, -0.44], [-0.16, 0, -0.44], [-0.09, 0, -0.35], [-0.09, 0, -0.25]]);

/** Lightning as a ribbon that always faces you. Two strands to a bolt, redrawn many times a second. */
class Bolts {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private from: Float32Array;
  private to: Float32Array;
  constructor(private count: number, private steps: number) {
    const n = count * steps * 6;
    this.from = new Float32Array(n * 3);
    this.to = new Float32Array(n * 3);
    const side = new Float32Array(n * 2);
    for (let i = 0; i < count * steps; i++) [[-1, 0], [1, 0], [1, 1], [-1, 0], [1, 1], [-1, 1]].forEach(([s, e], k) => side.set([s, e], (i * 6 + k) * 2));
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(this.from, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute("aTo", new THREE.BufferAttribute(this.to, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute("aSide", new THREE.BufferAttribute(side, 2));
    this.mesh = new THREE.Mesh(
      g,
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        uniforms: { uPower: { value: 0 } },
        vertexShader: `attribute vec3 aTo; attribute vec2 aSide; varying float vAcross;
          void main() {
            vec4 a = modelViewMatrix * vec4(position, 1.0);
            vec4 b = modelViewMatrix * vec4(aTo, 1.0);
            vec3 along = b.xyz - a.xyz;
            vec3 out_ = normalize(cross(along, a.xyz) + 1e-6);
            vAcross = aSide.x;
            gl_Position = projectionMatrix * vec4(mix(a.xyz, b.xyz, aSide.y) + out_ * aSide.x * 0.016, 1.0);
          }`,
        fragmentShader: `varying float vAcross; uniform float uPower;
          void main() { float c = 1.0 - abs(vAcross); gl_FragColor = vec4((vec3(0.32, 0.5, 1.0) * c * 1.5 + vec3(1.0) * smoothstep(0.55, 0.9, c) * 6.0) * uPower, 1.0); }`,
      })
    );
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }
  strike(i: number, a: V3, b: V3, wild: number) {
    let last = a;
    const drift: V3 = [0, 0, 0];
    for (let s = 1; s <= this.steps; s++) {
      const t = s / this.steps;
      const loose_ = Math.sin(t * Math.PI) * wild;
      for (let k = 0; k < 3; k++) drift[k] = drift[k] * 0.72 + (Math.random() - 0.5) * loose_;
      const p: V3 = [0, 1, 2].map((k) => lerp(a[k], b[k], t) + (s < this.steps ? drift[k] : 0)) as V3;
      for (let k = 0; k < 6; k++) {
        this.from.set(last, ((i * this.steps + s - 1) * 6 + k) * 3);
        this.to.set(p, ((i * this.steps + s - 1) * 6 + k) * 3);
      }
      last = p;
    }
    this.mesh.geometry.attributes.position.needsUpdate = this.mesh.geometry.attributes.aTo.needsUpdate = true;
  }
}

/** U5: a five-stage coil gun, and the resonant transformer that feeds it. Hold to charge, let go to fire. */
export class Coil implements Part {
  /** Slows and darkens the world while the slug is in the barrel. */
  hush = 0;
  recoil = 0;
  /** Light the arcs throw, for whoever has a lamp to spare. */
  readonly spark = { at: new THREE.Vector3(), power: 0 };

  private gun = new THREE.Group();
  private slug = new THREE.Group();
  private stages: { x: number; glow: THREE.MeshStandardMaterial; lamp: THREE.MeshStandardMaterial }[] = [];
  private meter = new Little(48, 16, 0.3, 4);
  private bolts = new Bolts(4, 15);
  private streak: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private puff: THREE.Mesh<THREE.RingGeometry, THREE.ShaderMaterial>;
  private holding = false;
  private want = false;
  private volts = 0;
  /** Seconds since the switch closed; negative when nothing is happening. */
  private shot = -1;
  private power = 0;
  private long = 1;
  private left = false;
  private told = -1;
  private struck = 0;
  private kick = 0;
  private top: V3 = [-0.44, 0.86, 1.32];

  constructor(private site: Site) {
    const { root, mats, fine } = site;
    const { gun } = this;
    const kit = new Kit();

    /* Stages: flanged bobbins, wound in layers, on a clear tube */
    const flange = (x: number) => kit.add("paint", new THREE.CylinderGeometry(R + 0.036, R + 0.036, 0.022, 40).rotateZ(Math.PI / 2), x, 0, 0, undefined, "#34393c");
    STAGES.forEach((s) => {
      flange(s.x - s.l / 2 - 0.011);
      flange(s.x + s.l / 2 + 0.011);
      const glow = weather(new THREE.MeshStandardMaterial({ color: "#c9652c", metalness: 1, roughness: 0.27, emissive: "#ff6a22", emissiveIntensity: 0 }), { smudge: 0.2 });
      const turns = Math.round(s.l / 0.0215);
      const coil = new THREE.Mesh(winding(R, s.l - 0.012, turns, 0.0118, fine ? 34 : 20, 6), glow);
      coil.castShadow = coil.receiveShadow = true;
      coil.position.x = s.x;
      gun.add(coil);
      kit.add("copper", new THREE.CylinderGeometry(R - 0.004, R - 0.004, s.l, 32).rotateZ(Math.PI / 2), s.x, 0, 0);
      /* Its switch, its fins, its light, and the leads between */
      kit.add("epoxy", box(0.1, 0.05, 0.14, 0.008), s.x, 0, -0.32);
      for (let f = 0; f < 4; f++) kit.add("metal", box(0.014, 0.2, 0.12, 0.003), s.x - 0.042 + f * 0.028, 0, -0.42);
      const lamp = weather(new THREE.MeshStandardMaterial({ color: "#1c120c", emissive: "#ffb46a", emissiveIntensity: 0 }));
      const bead = new THREE.Mesh(new THREE.SphereGeometry(0.018, 14, 10), lamp);
      bead.position.set(s.x, -0.098, -0.235);
      gun.add(bead);
      for (const y of [-1, 1]) {
        const red = y < 0;
        kit.add("paint", hose(loose([[s.x - 0.03, y * (R - 0.01), -0.05], [s.x - 0.05, y * 0.2, -0.16], [s.x - 0.02, y * 0.13, -0.27], [s.x, y * 0.03, -0.3]]), 0.0125, 20, 7), 0, 0, 0, undefined, red ? "#b3271c" : "#111315");
      }
      this.stages.push({ x: s.x, glow, lamp });
    });
    /* Brass rods through every flange keep the stack square */
    for (let i = 0; i < 4; i++) {
      const a = Math.PI / 4 + (i * Math.PI) / 2;
      const [y, z] = [Math.cos(a) * (R + 0.02), Math.sin(a) * (R + 0.02)];
      kit.add("gold", new THREE.CylinderGeometry(0.0105, 0.0105, 1.36, 10).rotateZ(Math.PI / 2), 0.47, y, z);
      for (const x of [-0.19, 1.13]) kit.add("gold", new THREE.CylinderGeometry(0.022, 0.022, 0.024, 6).rotateZ(Math.PI / 2), x, y, z);
    }
    const tube = new THREE.Mesh(
      new THREE.CylinderGeometry(0.066, 0.066, MUZZLE - BREECH + 0.06, 28, 1, true).rotateZ(Math.PI / 2),
      film({ color: "#dff2f8", opacity: 0.26, roughness: 0.05, clearcoat: 1 })
    );
    tube.position.x = (MUZZLE + BREECH) / 2 + 0.03;
    gun.add(tube);
    kit.add("steel", new THREE.TorusGeometry(0.075, 0.016, 12, 32).rotateY(Math.PI / 2), MUZZLE + 0.05, 0, 0);

    /* Spine, receiver, sights */
    kit.add("metal", box(1.5, 0.12, 0.045, 0.012), 0.42, 0, -0.235);
    kit.add("paint", box(0.46, 0.19, 0.3, 0.035), -0.43, 0, -0.03, undefined, "#5b656b");
    kit.add("lid", box(0.4, 0.06, 0.03, 0.008), -0.43, 0, 0.13);
    for (let i = 0; i < 9; i++) kit.add("epoxy", box(0.018, 0.064, 0.014, 0.002), -0.6 + i * 0.042, 0, 0.148);
    kit.add("steel", new THREE.CylinderGeometry(0.075, 0.075, 0.06, 28).rotateZ(Math.PI / 2), BREECH + 0.02, 0, 0);
    const kit2 = new Kit();
    kit2.add("paint", sculpt(grip, [-0.84, -0.16, -0.8], [0.12, 0.16, -0.08], fine ? 0.017 : 0.026), 0, 0, 0, undefined, "#b9ad9b");
    kit2.add("steel", hose(guard, 0.012, 32, 8));
    kit2.add("steel", hose(loose([[-0.24, 0, -0.26], [-0.215, 0, -0.33], [-0.245, 0, -0.4]]), 0.014, 12, 8));
    kit2.build(mats, gun);

    /* The bank: six cans strapped together where a stock would be */
    for (let r = 0; r < 2; r++) for (let c = 0; c < 3; c++) {
      const y = (c - 1) * 0.152;
      const z = 0.05 - r * 0.156;
      kit.add("gloss", new THREE.CylinderGeometry(0.073, 0.073, 0.5, 30).rotateZ(Math.PI / 2), -0.94, y, z, undefined, "#28496e");
      kit.add("lid", new THREE.CylinderGeometry(0.067, 0.067, 0.01, 30).rotateZ(Math.PI / 2), -1.194, y, z);
      kit.add("gold", new THREE.CylinderGeometry(0.02, 0.02, 0.03, 6).rotateZ(Math.PI / 2), -0.675, y, z + 0.024);
      // The stripe that says which end bites
      kit.add("paint", new THREE.CylinderGeometry(0.0742, 0.0742, 0.46, 8, 1, true, 0, 0.7).rotateZ(Math.PI / 2), -0.94, y, z, [r ? 2.4 : 0.2, 0, 0], "#c7ccce");
    }
    for (const x of [-1.1, -0.78]) kit.add("metal", box(0.035, 0.49, 0.335, 0.05), x, 0, -0.028);
    kit.add("copper", box(0.02, 0.4, 0.03, 0.004), -0.665, 0, 0.074);
    kit.add("copper", box(0.02, 0.4, 0.03, 0.004), -0.665, 0, -0.082);
    /* What it is holding, for whoever is holding it */
    kit.add("paint", box(0.36, 0.05, 0.16, 0.02), -0.43, -0.115, 0.0, undefined, "#0d0f10");
    this.meter.mesh.rotation.x = Math.PI / 2;
    this.meter.mesh.position.set(-0.43, -0.1415, 0.0);
    this.meter.material.emissiveIntensity = 2.4;
    gun.add(this.meter.mesh);
    kit.build(mats, gun);

    const slug = new THREE.Mesh(new THREE.CapsuleGeometry(0.044, 0.13, 8, 20).rotateZ(Math.PI / 2), mats.steel);
    slug.castShadow = true;
    this.slug.add(slug);
    this.slug.position.x = BREECH;
    gun.add(this.slug);
    this.streak = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 0.07, 24, 1).translate(0.5, 0, 0),
      air("streak")
    );
    this.streak.rotation.x = Math.PI / 2;
    this.streak.position.x = MUZZLE;
    this.streak.visible = false;
    this.puff = new THREE.Mesh(new THREE.RingGeometry(0.9, 1, 56), air("puff"));
    this.puff.rotation.y = Math.PI / 2;
    this.puff.position.x = MUZZLE + 0.1;
    this.puff.visible = false;
    gun.add(this.streak, this.puff);

    gun.position.set(0, -0.12, HEIGHT);
    gun.rotation.set(0, 0, TURN);
    root.add(gun);

    /* A cradle, turned with it but not fixed to it, so it can kick */
    const base = new Kit();
    base.within([0, -0.12, 0], [0, 0, TURN], () => {
      for (const x of [-0.94, 0.66]) {
        const z = x < 0 ? HEIGHT - 0.235 : HEIGHT - 0.5;
        base.add("steel", cyl(0.018, z, 14), x, 0, z / 2);
        base.add("lid", cyl(0.11, 0.025, 32), x, 0, 0.013);
        base.add("steel", hose(loose([[x, -0.12, z + 0.09], [x, -0.1, z + 0.015], [x, 0, z - 0.008], [x, 0.1, z + 0.015], [x, 0.12, z + 0.09]]), 0.016, 24, 8));
      }
    });

    /* The resonant transformer: few turns below, very many above */
    const [tx, ty] = this.top;
    base.add("paint", cyl(0.3, 0.05, 48), tx, ty, 0.025, undefined, "#17191b");
    for (let i = 0; i < 5; i++) base.add("copper", ring(0.17 + i * 0.024, 0.0095, 56, 8), tx, ty, 0.09 + i * 0.012);
    for (let i = 0; i < 4; i++) base.add("paint", box(0.02, 0.03, 0.13, 0.005), tx + Math.cos(i * 1.571 + 0.6) * 0.22, ty + Math.sin(i * 1.571 + 0.6) * 0.22, 0.1, undefined, "#d8d4ca");
    base.add("gloss", cyl(0.088, 0.98, 36), tx, ty, 0.62, undefined, "#5b2412");
    const fineCoil = winding(0.092, 0.92, fine ? 62 : 40, 0.0066, fine ? 20 : 14, 5).rotateY(-Math.PI / 2);
    base.add("copper", fineCoil, tx, ty, 0.62);
    base.add("steel", turned([[0, 0], [0.05, 0], [0.055, 0.05], [0, 0.06]], 24), tx, ty, 1.1);
    base.add("steel", ring(0.165, 0.062, 56, 18), tx, ty, 1.2);
    base.add("steel", cyl(0.16, 0.02, 40), tx, ty, 1.2);
    base.build(mats, root);
    root.add(this.bolts.mesh);
  }

  trigger(value?: number | boolean) {
    if (value === undefined) {
      this.holding = false;
      this.want = true;
    } else {
      if (value && !this.holding) this.struck = 0;
      if (!value && this.holding) this.want = true;
      this.holding = Boolean(value);
    }
  }

  update(dt: number, time: number, near: number) {
    if (near < 0.02) {
      this.holding = this.want = false;
      this.volts = this.hush = this.recoil = this.spark.power = 0;
      this.shot = -1;
      this.bolts.mesh.visible = this.streak.visible = this.puff.visible = false;
      return false;
    }
    const idle = this.shot < 0;
    const charging = idle && (this.holding || (this.want && this.volts < 0.34));
    if (charging) this.volts = Math.min(1, this.volts + dt / 1.5);
    else if (idle && this.want) {
      this.want = false;
      this.shot = 0;
      this.left = false;
      this.power = this.volts;
      this.long = lerp(0.3, 1.35, smooth(clamp((this.power - 0.3) / 0.7)));
      this.site.tell("shot", { kind: "switch", power: this.power, long: this.long });
    }

    /* Inside the barrel. Even push, so distance goes with the square of time */
    let s = 0;
    if (!idle) {
      const before = this.shot;
      this.shot += dt;
      s = clamp(this.shot / this.long);
      this.slug.position.x = lerp(BREECH, MUZZLE + 0.12, s * s);
      if (!this.left) this.volts = this.power * (1 - s * 0.96);
      if (this.shot >= this.long && before < this.long) {
        this.left = true;
        this.kick = this.recoil = this.power;
        this.volts = 0;
        this.site.tell("shot", { kind: "out", power: this.power, long: this.long });
      }
      const flown = this.shot - this.long;
      if (this.left) {
        this.slug.visible = false;
        const reach = Math.min(16, flown * 90);
        this.streak.visible = flown < 0.42;
        this.streak.scale.set(Math.max(0.01, reach), 1 + flown * 5, 1);
        this.streak.material.uniforms.uFade.value = Math.pow(clamp(1 - flown / 0.42), 2) * (0.4 + this.power);
        this.puff.visible = flown < 0.55;
        this.puff.scale.setScalar(0.08 + (1 - Math.pow(1 - clamp(flown / 0.55), 3)) * 0.75 * (0.4 + this.power));
        this.puff.material.uniforms.uFade.value = Math.pow(1 - clamp(flown / 0.55), 2) * 0.9;
      }
      if (flown > 1) {
        // Another one drops in
        this.shot = -1;
        this.slug.visible = true;
        this.slug.position.x = BREECH - 0.1;
      }
    } else this.slug.position.x = damp(this.slug.position.x, BREECH, 9, dt);
    this.hush = damp(this.hush, !idle && !this.left ? smooth(clamp((this.power - 0.35) / 0.5)) : 0, this.left ? 16 : 9, dt);
    this.recoil = this.left ? this.recoil * Math.exp(-6.5 * dt) : 0;
    this.kick = damp(this.kick, 0, 5, dt);
    this.gun.position.set(-Math.cos(TURN) * this.kick * 0.13, -0.12 - Math.sin(TURN) * this.kick * 0.13, HEIGHT + this.kick * 0.02);
    this.gun.rotation.y = -this.kick * 0.07;

    /* A coil pulls until the slug reaches its middle. Any longer and it would pull it back */
    const at = this.slug.position.x;
    this.stages.forEach((g, i) => {
      const from = i ? this.stages[i - 1].x + 0.03 : BREECH - 1;
      const live = !idle && !this.left && at > from && at < g.x + 0.02;
      g.glow.emissiveIntensity = live ? 3.2 * (0.35 + this.power) : damp(g.glow.emissiveIntensity, charging ? this.volts * 0.1 : 0, 7, dt);
      const full = this.volts > (i + 0.5) / this.stages.length;
      g.lamp.emissiveIntensity = damp(g.lamp.emissiveIntensity, live ? 16 : full ? 6 : 0.15, 24, dt);
    });

    /* Arcs, for as long as it is being fed */
    if (charging || (this.volts > 0.02 && idle && this.holding)) {
      if (time - this.struck > 0.045) {
        this.struck = time;
        const [x, y, z] = this.top;
        const terminal = new THREE.Vector3(-0.66, 0, 0.09).applyMatrix4(this.gun.matrix);
        for (let i = 0; i < 4; i++) {
          const a = Math.random() * Math.PI * 2;
          const from: V3 = [x + Math.cos(a) * 0.21, y + Math.sin(a) * 0.21, z - 0.12];
          const hot = i === 0 || Math.random() < 0.3 + this.volts * 0.4;
          const r = 0.25 + Math.random() * 0.5 * (0.5 + this.volts);
          this.bolts.strike(i, i === 0 ? [x, y - 0.21, z - 0.12] : from, i === 0 ? [terminal.x, terminal.y, terminal.z] : hot ? [from[0] + Math.cos(a) * r, from[1] + Math.sin(a) * r, from[2] + (Math.random() - 0.35) * r] : from, i === 0 ? 0.14 : 0.18);
        }
        this.spark.power = 0.35 + Math.random() * 0.65;
      }
    } else this.spark.power = damp(this.spark.power, 0, 30, dt);
    this.bolts.mesh.visible = this.spark.power > 0.05 && idle;
    this.bolts.mesh.material.uniforms.uPower.value = this.spark.power * (0.4 + this.volts * 0.6);
    this.spark.at.set(this.top[0] + 0.1, this.top[1] - 0.5, this.top[2] + 0.1);

    const v = Math.round((this.volts * FULL) / 5) * 5;
    if (v !== this.told) {
      this.told = v;
      this.site.tell("volts", v);
      this.meter.draw("#ff8a3d", (ctx) => {
        const text = `${v}V`;
        drawText(ctx, text, 24 - textWidth(text) / 2, 2);
        ctx.fillRect(2, 12, Math.round((v / FULL) * 44), 2);
      });
    }
    return !idle || this.kick > 0.002;
  }
}
