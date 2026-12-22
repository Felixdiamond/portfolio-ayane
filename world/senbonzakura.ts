import * as THREE from "three";
import { clamp, damp, lerp, ramp, rng } from "./math";

export type ReleasePhase = "sword" | "sink" | "rise" | "scatter" | "control" | "strike" | "gather" | "end";

const ROWS = 13;
const BLADES = ROWS * 2;
const TRAIL = 16;
const NIGHT = "#07060c";

/* ------------------------------------------------------------- geometry */

/** A katana blade, tip up: curved spine, bevelled flats, a real edge. */
function bladeGeometry(length: number, width: number) {
  const steps = 40;
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  // Cross-section, spine to edge. The ridge line (shinogi) sits a third of the way in
  const section: [number, number][] = [[-0.5, 0.09], [-0.18, 0.13], [0.5, 0], [-0.18, -0.13], [-0.5, -0.09]];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const tip = clamp((t - 0.93) / 0.07);
    const w = width * lerp(1, 0.78, t) * (1 - tip * tip * 0.96);
    const curve = Math.sin(t * Math.PI * 0.5) ** 2 * -0.055 * length;
    for (const [x, z] of section) {
      // The point sweeps toward the spine
      pos.push(curve + (x - tip * 0.42) * w, t * length, z * w * (1 - tip * 0.8));
      uv.push(x + 0.5, t);
    }
  }
  const n = section.length;
  for (let i = 0; i < steps; i++) for (let j = 0; j < n; j++) {
    const a = i * n + j;
    const b = i * n + ((j + 1) % n);
    idx.push(a, b, a + n, b, b + n, a + n);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  const flat = g.toNonIndexed();
  flat.computeVertexNormals();
  return flat;
}

const noise = /* glsl */ `
  float h3(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
  float n3(vec3 x) {
    vec3 i = floor(x), f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(h3(i), h3(i + vec3(1,0,0)), f.x), mix(h3(i + vec3(0,1,0)), h3(i + vec3(1,1,0)), f.x), f.y),
               mix(mix(h3(i + vec3(0,0,1)), h3(i + vec3(1,0,1)), f.x), mix(h3(i + vec3(0,1,1)), h3(i + vec3(1,1,1)), f.x), f.y), f.z);
  }
`;

/* ----------------------------------------------------------------- scene */

/**
 * Senbonzakura Kageyoshi. The sword is let go and sinks into still water;
 * two rows of blades rise; they come apart into petals; and the petals
 * answer to whoever is holding the pointer.
 */
export class Senbonzakura {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(42, 1, 0.05, 160);
  active = false;
  /** White-out, for the way back. */
  flash = 0;
  focus = 9;
  onPhase: (p: ReleasePhase) => void = () => {};

  private time = 0;
  private phase: ReleasePhase = "end";
  private lastInput = 0;
  private leaving = -1;
  private strike = 0;
  private side: number;
  private sim = new THREE.Scene();
  private simCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private quad: THREE.Mesh;
  private pos: THREE.WebGLRenderTarget[];
  private vel: THREE.WebGLRenderTarget[];
  private flip = 0;
  private seedMaterial;
  private posMaterial;
  private velMaterial;
  private petals: THREE.Mesh;
  private mirror: THREE.Mesh | null = null;
  private petalUniforms;
  private bladeUniforms;
  private water;
  private sky;
  private sword = new THREE.Group();
  private target = new THREE.Vector3(0, 2.4, -4);
  private trail = Array.from({ length: TRAIL }, () => new THREE.Vector3(0, 2.4, -4));
  private pointer = { x: 0, y: 0, moved: false };

  constructor(private renderer: THREE.WebGLRenderer, high: boolean) {
    this.side = high ? 256 : 128;
    const count = this.side * this.side;

    /* Night, with one low light behind everything */
    this.sky = { uGlow: { value: 0 }, uAspect: { value: 1.6 } };
    const tri = new THREE.BufferGeometry();
    tri.setAttribute("position", new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    const back = new THREE.Mesh(
      tri,
      new THREE.ShaderMaterial({
        uniforms: this.sky,
        depthTest: false,
        depthWrite: false,
        vertexShader: "varying vec2 vUv; void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 1.0, 1.0); }",
        fragmentShader: /* glsl */ `
          varying vec2 vUv; uniform float uGlow, uAspect; ${noise}
          void main() {
            vec2 q = (vUv - vec2(0.5, 0.46)) * vec2(uAspect, 1.0);
            float haze = n3(vec3(q * 2.4, 1.0)) * 0.6 + n3(vec3(q * 5.7, 4.0)) * 0.4;
            float d = length(q * vec2(0.8, 1.35));
            vec3 c = vec3(0.004, 0.0035, 0.008);
            c += vec3(0.05, 0.01, 0.034) * exp(-d * d * 4.2) * (0.25 + haze * 1.1) * uGlow;
            // A moon, low, seen through whatever is in the air
            float m = length(q - vec2(0.0, 0.085));
            c += vec3(1.0, 0.66, 0.78) * smoothstep(0.108, 0.1, m) * (0.55 + 0.5 * haze) * uGlow;
            c += vec3(0.62, 0.17, 0.33) * exp(-m * 10.5) * 0.36 * uGlow;
            gl_FragColor = vec4(c + 0.028, 1.0);
          }`,
      })
    );
    back.frustumCulled = false;
    back.renderOrder = -10;
    this.scene.add(back);

    /* Blades: the real ones, and their reflections */
    this.bladeUniforms = {
      uRise: { value: 0 },
      uGone: { value: 0 },
      uTime: { value: 0 },
      uNight: { value: new THREE.Color(NIGHT) },
    };
    const blade = bladeGeometry(6.4, 0.5);
    const steel = new THREE.ShaderMaterial({
      uniforms: this.bladeUniforms,
      side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
        attribute vec4 aPlace; // x, z, order, mirror
        attribute vec3 aLean;
        uniform float uRise;
        varying vec3 vN, vV, vW;
        varying vec2 vUv;
        varying float vOrder, vMirror;
        void main() {
          vUv = uv;
          vOrder = aPlace.z;
          vMirror = aPlace.w;
          float t = clamp((uRise - aPlace.z * 0.62) / 0.34, 0.0, 1.0);
          float k = t - 1.0;
          float up = 1.0 + 1.9 * k * k * k + 0.9 * k * k; // overshoots, then settles
          vec3 p = position * vec3(1.0, aLean.z, 1.0);
          float c = cos(aLean.y), s = sin(aLean.y);
          p.xz = mat2(c, -s, s, c) * p.xz;
          vec3 n = normal;
          n.xz = mat2(c, -s, s, c) * n.xz;
          p.x += p.y * aLean.x;
          p.y -= (1.0 - up) * 7.4;
          p.y *= aPlace.w;
          n.y *= aPlace.w;
          p += vec3(aPlace.x, 0.0, aPlace.y);
          vW = p;
          vec4 mv = viewMatrix * vec4(p, 1.0);
          vN = normalize((viewMatrix * vec4(n, 0.0)).xyz);
          vV = -mv.xyz;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        uniform float uGone, uTime, uRise; uniform vec3 uNight;
        varying vec3 vN, vV, vW; varying vec2 vUv; varying float vOrder, vMirror;
        ${noise}
        void main() {
          if (vW.y * vMirror < 0.0) discard;
          // Coming apart from the tip down, near blades first
          float eaten = uGone * 1.9 - vOrder * 0.55 - (1.0 - vUv.y) * 0.42;
          float grain = n3(vW * 7.0) * 0.6 + n3(vW * 23.0) * 0.4;
          float gone = eaten - grain * 0.45;
          if (gone > 0.0) discard;
          vec3 n = normalize(vN), v = normalize(vV);
          if (!gl_FrontFacing) n = -n;
          float f = pow(1.0 - max(dot(n, v), 0.0), 3.0);
          vec3 r = reflect(-v, n);
          // Mirror steel: mostly it shows you the dark, and one hard strip of light
          float strip = smoothstep(0.5, 0.56, r.y) * smoothstep(0.78, 0.7, r.y) * 0.9 + smoothstep(0.55, 0.98, -r.z) * 0.8 + pow(max(r.y, 0.0), 6.0) * 0.4;
          // Hamon: the clouded line where the edge was quenched harder than the spine
          float wave = 0.7 + sin(vUv.y * 74.0 + vOrder * 9.0) * 0.011 + (n3(vec3(vUv.y * 110.0, vOrder * 9.0, 0.0)) - 0.5) * 0.05;
          float edge = smoothstep(wave - 0.07, wave + 0.012, vUv.x);
          float polish = 0.9 + 0.1 * n3(vec3(vUv.x * 220.0, vUv.y * 2.0, vOrder));
          float ridge = exp(-pow((vUv.x - 0.32) * 46.0, 2.0));
          vec3 c = mix(vec3(0.016, 0.017, 0.026), vec3(0.15, 0.15, 0.19), edge * (0.6 + 0.4 * vUv.x)) * polish;
          c += vec3(0.9, 0.84, 0.95) * strip * (0.16 + edge * 0.34) * polish;
          c += vec3(0.75, 0.6, 0.72) * ridge * 0.16;
          c += vec3(1.0, 0.45, 0.66) * f * 0.55;
          c += vec3(1.3, 1.15, 1.25) * smoothstep(0.972, 1.0, vUv.x) * 0.9;
          // One glint climbs each blade as it lands
          float g = vUv.y - (uRise - vOrder * 0.62 - 0.3) * 2.6;
          c += vec3(1.6, 1.25, 1.45) * exp(-g * g * 90.0) * (0.3 + edge);
          c += vec3(2.6, 0.7, 1.35) * smoothstep(-0.09, 0.0, gone) * step(0.001, uGone);
          float far = exp(-max(length(vV) - 6.0, 0.0) * 0.032);
          c = mix(vec3(0.075, 0.022, 0.05), c, far);
          c *= 0.35 + 0.65 * smoothstep(0.0, 1.6, abs(vW.y));
          if (vMirror < 0.0) c *= 0.55 * exp(-abs(vW.y) * 0.22);
          gl_FragColor = vec4(c, 1.0);
        }`,
    });
    const random = rng(1000);
    const homes: { x: number; z: number; lean: number; turn: number; tall: number; order: number }[] = [];
    const place: number[] = [];
    const lean: number[] = [];
    for (let i = 0; i < BLADES; i++) {
      const s = i % 2 ? 1 : -1;
      const row = Math.floor(i / 2);
      const h = { x: s * (3.5 + random() * 0.3), z: 2.2 - row * 2.6 + random() * 0.4, lean: s * (0.035 + random() * 0.025), turn: s > 0 ? Math.PI + 0.42 : -0.42, tall: 0.88 + random() * 0.26, order: row / (ROWS - 1) };
      homes.push(h);
      for (const m of high ? [1, -1] : [1]) {
        place.push(h.x, h.z, h.order, m);
        lean.push(h.lean, h.turn, h.tall);
      }
    }
    const many = new THREE.InstancedBufferGeometry();
    many.setAttribute("position", blade.attributes.position);
    many.setAttribute("normal", blade.attributes.normal);
    many.setAttribute("uv", blade.attributes.uv);
    many.setAttribute("aPlace", new THREE.InstancedBufferAttribute(new Float32Array(place), 4));
    many.setAttribute("aLean", new THREE.InstancedBufferAttribute(new Float32Array(lean), 3));
    many.instanceCount = place.length / 4;
    const rows = new THREE.Mesh(many, steel);
    rows.frustumCulled = false;
    this.scene.add(rows);

    /* The sword itself */
    this.buildSword();

    /* Still water */
    this.water = {
      uTime: { value: 0 },
      uHit: { value: -10 },
      uGlow: { value: 0 },
      uAt: { value: new THREE.Vector2(0, -3) },
    };
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(120, 120).rotateX(-Math.PI / 2),
      new THREE.ShaderMaterial({
        uniforms: this.water,
        transparent: true,
        depthWrite: false,
        vertexShader: "varying vec3 vW; varying vec3 vV; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vV = cameraPosition - w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }",
        fragmentShader: /* glsl */ `
          varying vec3 vW, vV; uniform float uTime, uHit, uGlow; uniform vec2 uAt; ${noise}
          void main() {
            float d = length(vW.xz - uAt);
            float age = uTime - uHit;
            float ring = 0.0;
            if (age > 0.0) for (int i = 0; i < 6; i++) {
              float a = age - float(i) * 0.2;
              if (a <= 0.0) continue;
              float r = a * 5.2;
              ring += exp(-pow((d - r) * (8.5 - min(a, 3.0) * 1.9), 2.0)) * exp(-a * 0.75);
            }
            float f = pow(1.0 - normalize(vV).y, 4.0);
            float skim = n3(vec3(vW.xz * vec2(0.5, 1.7), uTime * 0.3));
            vec3 c = vec3(0.028) + vec3(0.17, 0.042, 0.1) * f * uGlow * (0.35 + skim * 0.5) * exp(-max(length(vV) - 18.0, 0.0) * 0.02);
            // The moon's path across it
            float path = exp(-pow(vW.x / (0.5 + max(-vW.z, 0.0) * 0.035), 2.0)) * smoothstep(3.0, -14.0, vW.z) * smoothstep(0.42, 0.8, skim + n3(vec3(vW.x * 3.0, vW.z * 5.0, uTime * 0.6)) * 0.35);
            c += vec3(1.0, 0.6, 0.74) * path * 0.55 * uGlow;
            c += vec3(1.0, 0.7, 0.84) * ring * 1.15;
            gl_FragColor = vec4(c, clamp(0.72 - f * 0.3 + ring * 0.4, 0.0, 1.0));
          }`,
      })
    );
    floor.renderOrder = 2;
    this.scene.add(floor);

    /* Petals: position and velocity live in textures, the GPU does the rest */
    const make = () =>
      new THREE.WebGLRenderTarget(this.side, this.side, { type: THREE.HalfFloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false, generateMipmaps: false });
    this.pos = [make(), make()];
    this.vel = [make(), make()];
    const home = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) {
      const h = homes[Math.floor(random() * homes.length)];
      const y = Math.pow(random(), 0.85) * 6.4 * h.tall;
      home[i * 4] = h.x + y * h.lean + (random() - 0.5) * 0.5;
      home[i * 4 + 1] = y;
      home[i * 4 + 2] = h.z + (random() - 0.5) * 0.36;
      // When this one lets go, matched to the blade dissolving
      home[i * 4 + 3] = (h.order * 0.55 + (1 - y / 7) * 0.42 + random() * 0.4) / 1.9;
    }
    const homeTexture = new THREE.DataTexture(home, this.side, this.side, THREE.RGBAFormat, THREE.FloatType);
    homeTexture.needsUpdate = true;
    const vert = "varying vec2 vUv; void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }";
    const pass = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>) =>
      new THREE.ShaderMaterial({ vertexShader: vert, fragmentShader, uniforms, depthTest: false, depthWrite: false });
    this.seedMaterial = pass("varying vec2 vUv; uniform sampler2D tHome; void main() { gl_FragColor = vec4(texture2D(tHome, vUv).xyz, 0.0); }", { tHome: { value: homeTexture } });
    this.velMaterial = pass(
      /* glsl */ `
      varying vec2 vUv;
      uniform sampler2D tPos, tVel, tHome;
      uniform vec3 uTrail[${TRAIL}];
      uniform vec3 uTarget;
      uniform float uTime, uDt, uGone, uFollow, uGather, uStrike;
      ${noise}
      vec3 swirl(vec3 p) {
        // A cheap divergence-light field: enough to look like air
        return vec3(
          sin(p.y * 1.3 + uTime * 0.7) + cos(p.z * 1.1 - uTime * 0.5),
          sin(p.z * 1.2 + uTime * 0.6) + cos(p.x * 0.9 + uTime * 0.4),
          sin(p.x * 1.1 - uTime * 0.5) + cos(p.y * 1.4 + uTime * 0.3));
      }
      void main() {
        vec3 p = texture2D(tPos, vUv).xyz;
        vec4 was = texture2D(tVel, vUv);
        vec3 v = was.xyz;
        vec4 home = texture2D(tHome, vUv);
        float a = h3(vec3(vUv * 91.7, 1.0)), b = h3(vec3(vUv * 57.3, 2.0)), c = h3(vec3(vUv * 33.1, 3.0));
        if (uGone < home.w) { gl_FragColor = vec4(0.0, 0.0, 0.0, 0.0); return; }
        float age = was.w + uDt;
        if (was.w <= 0.0) v = vec3(-sign(home.x) * (0.6 + a * 2.2), 0.6 + b * 2.4, (c - 0.3) * 2.6);

        vec3 air = swirl(p * 0.42 + a * 0.6) * 1.15 + swirl(p * 1.3 + 4.0) * 0.4;
        vec3 force = air * (1.0 + b) + vec3(0.0, -0.34, 0.0);

        // Each petal chases a different moment of the pointer's past, so the mass moves like a ribbon
        float slot = a * ${TRAIL - 1}.0;
        int i = int(slot);
        vec3 aim = mix(uTrail[i], uTrail[min(i + 1, ${TRAIL - 1})], fract(slot));
        // Even a still hand has them circling it: the tail winds outward into a coil
        float turn = slot * 0.62 - uTime * 2.1;
        float out1 = 0.35 + slot * 0.17;
        aim += vec3(cos(turn) * out1 * 1.35, sin(turn) * out1 * 0.62, sin(turn) * out1 * 0.8);
        float th = b * 6.2831853 + uTime * 1.1;
        float thick = (0.1 + pow(c, 3.0) * 0.85) * (0.55 + slot * 0.05);
        aim += vec3(cos(th), sin(th), sin(th * 0.7 + c * 5.0)) * thick;
        vec3 pull = aim - p;
        float far = length(pull);
        // A third of them never obey completely; they stay in the air
        float loyal = smoothstep(0.34, 0.5, fract(a * 7.0 + b));
        force += normalize(pull + 1e-4) * min(far * 9.0, 40.0) * uFollow * mix(0.05, 1.0, loyal);
        force += cross(normalize(pull + 1e-4), vec3(0.2, 1.0, 0.1)) * 1.1 * uFollow * loyal / (0.6 + far * 0.5);

        // Gokei: a closing sphere
        vec3 dir = normalize(vec3(a, b, c) - 0.5 + 1e-3);
        vec3 shell = uTarget + dir * mix(3.4, 0.05, smoothstep(0.35, 1.0, uGather));
        force += ((shell - p) * 26.0 + cross(dir, vec3(0.0, 1.0, 0.0)) * 15.0) * smoothstep(0.0, 0.2, uGather);

        // The strike goes out from the pointer
        vec3 out_ = p - uTarget;
        force += normalize(out_ + 1e-3) * uStrike * 95.0 * exp(-dot(out_, out_) * 0.12) * (0.4 + a);

        float drag = mix(1.1, mix(1.3, 3.6, loyal), uFollow) + uGather * 4.0;
        v = (v + force * uDt) / (1.0 + drag * uDt);
        if (p.y < 0.03 && v.y < 0.0) v.y *= -0.25;
        gl_FragColor = vec4(v, age);
      }`,
      {
        tPos: { value: null },
        tVel: { value: null },
        tHome: { value: homeTexture },
        uTrail: { value: this.trail },
        uTarget: { value: this.target },
        uTime: { value: 0 },
        uDt: { value: 0.016 },
        uGone: { value: 0 },
        uFollow: { value: 0 },
        uGather: { value: 0 },
        uStrike: { value: 0 },
      }
    );
    this.posMaterial = pass(
      `varying vec2 vUv; uniform sampler2D tPos, tVel; uniform float uDt;
       void main() { vec4 p = texture2D(tPos, vUv); vec4 v = texture2D(tVel, vUv); p.xyz += v.xyz * uDt; p.y = max(p.y, 0.015); gl_FragColor = vec4(p.xyz, v.w); }`,
      { tPos: { value: null }, tVel: { value: null }, uDt: { value: 0.016 } }
    );
    this.quad = new THREE.Mesh(tri, this.seedMaterial);
    this.quad.frustumCulled = false;
    this.sim.add(this.quad);

    const petal = new THREE.InstancedBufferGeometry();
    // Six points: a petal with a notch, cupped along its length
    petal.setAttribute("position", new THREE.Float32BufferAttribute([0, -1, 0.1, 0.62, -0.1, -0.12, 0.34, 0.92, 0.05, 0, 0.66, 0.02, -0.34, 0.92, 0.05, -0.62, -0.1, -0.12], 3));
    petal.setIndex([0, 1, 3, 1, 2, 3, 0, 3, 5, 3, 4, 5]);
    const cell = new Float32Array(count * 2);
    for (let i = 0; i < count; i++) {
      cell[i * 2] = ((i % this.side) + 0.5) / this.side;
      cell[i * 2 + 1] = (Math.floor(i / this.side) + 0.5) / this.side;
    }
    petal.setAttribute("aCell", new THREE.InstancedBufferAttribute(cell, 2));
    petal.instanceCount = count;
    this.petalUniforms = { tPos: { value: null as THREE.Texture | null }, tVel: { value: null as THREE.Texture | null }, uTime: { value: 0 }, uSize: { value: high ? 0.036 : 0.055 } };
    const petalMaterial = (mirrored: boolean) =>
      new THREE.ShaderMaterial({
        uniforms: this.petalUniforms,
        side: THREE.DoubleSide,
        defines: { MIRROR: mirrored ? "-1.0" : "1.0" },
        vertexShader: /* glsl */ `
          attribute vec2 aCell;
          uniform sampler2D tPos, tVel; uniform float uTime, uSize;
          varying vec3 vN, vV; varying float vSeed, vAlong, vFast;
          mat3 spin(vec3 a, float t) {
            float c = cos(t), s = sin(t), k = 1.0 - c;
            return mat3(a.x*a.x*k + c, a.x*a.y*k + a.z*s, a.x*a.z*k - a.y*s, a.x*a.y*k - a.z*s, a.y*a.y*k + c, a.y*a.z*k + a.x*s, a.x*a.z*k + a.y*s, a.y*a.z*k - a.x*s, a.z*a.z*k + c);
          }
          float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
          void main() {
            vec4 q = texture2D(tPos, aCell);
            vec3 v = texture2D(tVel, aCell).xyz;
            vSeed = hash(aCell * 71.0);
            vAlong = position.y;
            float speed = length(v);
            vFast = clamp(speed / 9.0, 0.0, 1.0);
            // Slow, they tumble. Fast, they line up and fly like the blades they are
            vec3 axis = normalize(vec3(hash(aCell * 13.0), hash(aCell * 29.0), hash(aCell * 47.0)) - 0.5);
            mat3 tumble = spin(axis, uTime * (1.4 + vSeed * 3.6) + vSeed * 40.0);
            vec3 f = normalize(v + 1e-4), s = normalize(cross(f, vec3(0.13, 1.0, 0.07))), u = cross(s, f);
            mat3 fly = mat3(s, f, u) * spin(vec3(0.0, 1.0, 0.0), uTime * 7.0 + vSeed * 20.0);
            vec3 local = position * vec3(1.0, 1.0 + vFast * 1.4, 1.0);
            float k = smoothstep(0.15, 0.7, vFast);
            vec3 p = mix(tumble * local, fly * local, k);
            vec3 n = normalize(mix(tumble * vec3(0.0, 0.0, 1.0), fly * vec3(0.0, 0.0, 1.0), k));
            float size = uSize * (0.55 + vSeed * vSeed * 1.5) * smoothstep(0.0, 0.16, q.w);
            vec3 w = q.xyz + p * size;
            w.y *= MIRROR; n.y *= MIRROR;
            vec4 mv = viewMatrix * vec4(w, 1.0);
            vN = (viewMatrix * vec4(n, 0.0)).xyz;
            vV = -mv.xyz;
            gl_Position = projectionMatrix * mv;
          }`,
        fragmentShader: /* glsl */ `
          varying vec3 vN, vV; varying float vSeed, vAlong, vFast;
          void main() {
            vec3 n = normalize(vN), v = normalize(vV);
            float face = abs(dot(n, v));
            vec3 deep = vec3(0.42, 0.035, 0.16), pale = vec3(1.0, 0.5, 0.67);
            float tone = clamp(vAlong * 0.42 + 0.22 + vSeed * vSeed * 0.62, 0.0, 1.0);
            vec3 c = mix(deep, pale, tone);
            // Light comes through from behind as much as off the front
            float through = pow(max(dot(-v, vec3(0.0, 0.0, 1.0)) * 0.5 + 0.5, 0.0), 2.0);
            c *= 0.12 + face * face * 0.78 + (1.0 - face) * 0.2 + through * 0.08;
            // And every so often one catches it flat and flashes steel
            float glint = pow(max(dot(reflect(-v, n), normalize(vec3(0.25, 0.75, 0.6))), 0.0), 46.0);
            c += vec3(2.8, 2.1, 2.5) * glint * (0.35 + vFast);
            float far = exp(-max(length(vV) - 9.0, 0.0) * 0.045);
            c = mix(vec3(0.06, 0.018, 0.04), c, far);
            if (MIRROR < 0.0) c *= 0.4;
            gl_FragColor = vec4(c, 1.0);
          }`,
      });
    this.petals = new THREE.Mesh(petal, petalMaterial(false));
    this.petals.frustumCulled = false;
    this.petals.renderOrder = 3;
    this.scene.add(this.petals);
    if (high) {
      this.mirror = new THREE.Mesh(petal, petalMaterial(true));
      this.mirror.frustumCulled = false;
      this.mirror.renderOrder = 1;
      this.scene.add(this.mirror);
    }
  }

  private buildSword() {
    const steel = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.6, 0.55, 0.62) });
    const shade = (base: string, bright: number) =>
      new THREE.ShaderMaterial({
        uniforms: { uBase: { value: new THREE.Color(base) }, uBright: { value: bright } },
        vertexShader: "varying vec3 vN, vV, vP; void main() { vP = position; vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalMatrix * normal; vV = -mv.xyz; gl_Position = projectionMatrix * mv; }",
        fragmentShader: `varying vec3 vN, vV, vP; uniform vec3 uBase; uniform float uBright;
          void main() {
            vec3 n = normalize(vN), v = normalize(vV);
            float f = pow(1.0 - max(dot(n, v), 0.0), 2.5);
            float wrap = uBright < 0.0 ? 0.55 + 0.45 * step(0.0, sin((vP.y + abs(fract(atan(vP.z, vP.x) / 3.14159) - 0.5) * 0.36) * 34.0)) : 1.0;
            vec3 r = reflect(-v, n);
            vec3 c = uBase * (0.18 + 0.5 * max(n.y * 0.5 + 0.5, 0.0)) * wrap + vec3(1.0, 0.72, 0.84) * (f * 0.7 + smoothstep(0.6, 0.95, r.y) * abs(uBright) * 0.6);
            gl_FragColor = vec4(c, 1.0);
          }`,
      });
    const blade = new THREE.Mesh(bladeGeometry(3.1, 0.17), shade("#c9c4d4", 1.6));
    blade.rotation.z = Math.PI;
    const guard = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.05, 0.34, 1, 1, 1), shade("#c79a5a", 1));
    guard.position.y = 0.02;
    const collar = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.12, 0.08), shade("#d8b070", 1));
    collar.position.y = -0.06;
    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.078, 1.05, 24, 24), shade("#8c7fb5", -0.5));
    grip.position.y = 0.58;
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.083, 20, 12), shade("#c79a5a", 1));
    cap.scale.y = 0.6;
    cap.position.y = 1.12;
    this.sword.add(blade, guard, collar, grip, cap);
    steel.dispose();
    this.scene.add(this.sword);
  }

  resize(aspect: number) {
    this.camera.aspect = aspect;
    this.camera.fov = aspect < 1 ? 62 : 42;
    this.camera.updateProjectionMatrix();
    this.sky.uAspect.value = aspect;
  }

  /** Build every pipeline while nobody is looking. */
  async warm() {
    await this.renderer.compileAsync(this.scene, this.camera);
  }

  start() {
    this.active = true;
    this.time = 0;
    this.phase = "end";
    this.leaving = -1;
    this.flash = 0;
    this.strike = 0;
    this.lastInput = 0;
    this.pointer.moved = false;
    this.water.uHit.value = -10;
    this.trail.forEach((t) => t.set(0, 2.4, -4));
    this.run(this.seedMaterial, this.pos[0]);
    this.run(this.seedMaterial, this.pos[1]);
    const old = this.renderer.getRenderTarget();
    for (const v of this.vel) {
      this.renderer.setRenderTarget(v);
      this.renderer.setClearColor(0x000000, 0);
      this.renderer.clear();
    }
    this.renderer.setClearColor(0x000000, 1);
    this.renderer.setRenderTarget(old);
  }

  aim(x: number, y: number) {
    this.pointer.x = x;
    this.pointer.y = y;
    this.pointer.moved = true;
    this.lastInput = this.time;
  }

  slash() {
    if (this.phase !== "control") return;
    this.strike = 1;
    this.lastInput = this.time;
    this.onPhase("strike");
  }

  sheathe() {
    if (this.leaving < 0) this.leaving = this.time;
  }

  private run(material: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget) {
    this.quad.material = material;
    const old = this.renderer.getRenderTarget();
    this.renderer.setRenderTarget(to);
    this.renderer.render(this.sim, this.simCamera);
    this.renderer.setRenderTarget(old);
  }

  private enter(p: ReleasePhase) {
    if (this.phase === p) return;
    this.phase = p;
    this.onPhase(p);
  }

  private ray = new THREE.Raycaster();
  private want = new THREE.Vector3();

  update(dt: number) {
    this.time += dt;
    const t = this.time;

    /* The order of things */
    if (this.leaving < 0) {
      if (t < 1.5) this.enter("sword");
      else if (t < 2.5) {
        if (this.phase === "sword") this.water.uHit.value = t;
        this.enter("sink");
      } else if (t < 5.1) this.enter("rise");
      else if (t < 7.4) this.enter("scatter");
      else this.enter("control");
      if (this.phase === "control" && t - Math.max(this.lastInput, 7.4) > 13) this.sheathe();
    } else this.enter("gather");
    const out = this.leaving < 0 ? 0 : (t - this.leaving) / 2.1;

    /* Sword: hangs a moment, then goes down through the surface without a splash */
    const fall = Math.pow(clamp((t - 0.45) / 1.75), 2.3);
    this.sword.visible = t < 2.6;
    this.sword.position.set(0, lerp(6.3, -1.9, fall), -3);
    this.sword.rotation.y = 0.5 + t * 0.35;

    const rise = clamp((t - 2.6) / 2.2);
    this.bladeUniforms.uRise.value = rise * 1.0;
    const gone = clamp((t - 5.2) / 2.6);
    this.bladeUniforms.uGone.value = gone;
    this.bladeUniforms.uTime.value = this.water.uTime.value = this.petalUniforms.uTime.value = t;
    const glow = ramp(t, 1.4, 4) * (1 - ramp(out, 0.5, 1) * 0.4);
    this.sky.uGlow.value = 0.25 + glow * 0.9;
    this.water.uGlow.value = glow;

    /* Camera: low and still, then drawn in among them */
    const drift = ramp(t, 2.4, 9);
    const p = this.pointer;
    const cam = this.camera.position;
    cam.x = damp(cam.x, p.x * 0.7 * drift + Math.sin(t * 0.3) * 0.12, 2, dt);
    cam.y = lerp(1.25, 2.35, drift) + p.y * 0.25 * drift;
    cam.z = lerp(9.4, 7.2, drift) - ramp(out, 0, 0.9) * 1.6;
    if (t < 0.1) cam.x = 0;
    this.camera.lookAt(p.x * 0.5 * drift, lerp(1.9, 2.75, drift), -8);
    this.camera.updateMatrixWorld();

    /* Where the hand is: a point on a plane a few metres in */
    if (p.moved && t > 5.6) {
      this.ray.setFromCamera(new THREE.Vector2(p.x, p.y), this.camera);
      const d = this.ray.ray.direction;
      this.want.copy(cam).addScaledVector(d, 9.2 / Math.max(0.3, -d.z));
      this.want.y = Math.max(0.35, this.want.y);
    } else this.want.set(Math.sin(t * 0.9) * 3.4, 2.7 + Math.sin(t * 1.4) * 1.2, -3 + Math.cos(t * 0.7) * 2.2);
    if (out > 0) this.want.set(0, 2.7, -2.6);
    this.target.lerp(this.want, 1 - Math.exp(-9 * dt));
    this.trail[0].copy(this.target);
    for (let i = 1; i < TRAIL; i++) this.trail[i].lerp(this.trail[i - 1], 1 - Math.exp(-13 * dt));
    this.focus = cam.distanceTo(this.target);

    /* Simulate */
    if (gone > 0) {
      this.strike *= Math.exp(-7 * dt);
      const a = this.flip;
      const b = 1 - a;
      const u = this.velMaterial.uniforms;
      u.tPos.value = this.pos[a].texture;
      u.tVel.value = this.vel[a].texture;
      u.uTime.value = t;
      u.uDt.value = dt;
      u.uGone.value = gone * 1.02;
      u.uFollow.value = ramp(t, 6.4, 8.2) * (1 - ramp(out, 0, 0.15));
      u.uGather.value = clamp(out);
      u.uStrike.value = this.strike;
      this.run(this.velMaterial, this.vel[b]);
      this.posMaterial.uniforms.tPos.value = this.pos[a].texture;
      this.posMaterial.uniforms.tVel.value = this.vel[b].texture;
      this.posMaterial.uniforms.uDt.value = dt;
      this.run(this.posMaterial, this.pos[b]);
      this.flip = b;
    }
    this.petals.visible = gone > 0;
    if (this.mirror) this.mirror.visible = gone > 0;
    this.petalUniforms.tPos.value = this.pos[this.flip].texture;
    this.petalUniforms.tVel.value = this.vel[this.flip].texture;

    this.flash = Math.pow(ramp(out, 0.72, 1), 2);
    if (out >= 1) {
      this.active = false;
      this.phase = "end";
      this.onPhase("end");
    }
  }
}
