import * as THREE from "three";
import { COLS, ROWS } from "./screen";
import { clamp } from "./math";

export const PITCH = 0.04;
export const FIELD_W = COLS * PITCH;
export const FIELD_H = ROWS * PITCH;
const COUNT = COLS * ROWS;

const vertex = /* glsl */ `
  attribute vec2 aCell;
  attribute vec4 aSeed;
  uniform sampler2D uField;
  uniform float uLift;
  uniform float uOpen;
  uniform float uTime;
  uniform float uShy;
  varying vec3 vN;
  varying vec3 vP;
  varying vec4 vCell;
  varying vec2 vGrid;
  varying vec3 vView;
  varying vec3 vLocal;

  mat3 spin(vec3 a, float t) {
    float c = cos(t), s = sin(t), k = 1.0 - c;
    return mat3(a.x*a.x*k + c, a.x*a.y*k + a.z*s, a.x*a.z*k - a.y*s,
                a.x*a.y*k - a.z*s, a.y*a.y*k + c, a.y*a.z*k + a.x*s,
                a.x*a.z*k + a.y*s, a.y*a.z*k - a.x*s, a.z*a.z*k + c);
  }

  void main() {
    vCell = texelFetch(uField, ivec2(aCell), 0);
    float h = 0.012 + vCell.a * uLift;
    vec3 p = position;
    vLocal = position;
    p.xy *= ${(PITCH * 0.9).toFixed(4)};
    p.z = (p.z + 0.5) * h;
    vec2 at = (aCell + 0.5 - vec2(${COLS / 2}.0, ${ROWS / 2}.0)) * ${PITCH};
    at.y = -at.y;
    vP = vec3(at + p.xy, p.z);
    vN = normal;
    vGrid = aCell;

    // Opening: every pixel leaves the panel on its own tumbling path
    if (uOpen > 0.0) {
      float r = length(at) + 0.001;
      float o = clamp(uOpen * 1.5 - r * 0.16 - aSeed.w * 0.12, 0.0, 1.4);
      o = o * o;
      vec3 axis = normalize(aSeed.xyz - 0.5);
      p = spin(axis, o * (5.0 + aSeed.x * 7.0) + uTime * 0.4 * min(o, 1.0)) * (p * (1.0 + o * 0.6));
      // While the screen is still arriving, only the lit ones are there to be seen
      p *= mix(1.0, smoothstep(0.3, 0.7, vCell.a), uShy);
      vN = spin(axis, o * (5.0 + aSeed.x * 7.0) + uTime * 0.4 * min(o, 1.0)) * normal;
      p.xy += at / r * o * (1.6 + aSeed.y * 3.4);
      p.z += o * (aSeed.z * 4.0 - 0.6);
      // Fully loose, they come down like blossom
      float loose = smoothstep(0.55, 1.0, uOpen);
      float fall = fract(aSeed.y + uTime * (0.03 + aSeed.x * 0.03));
      p.z -= loose * fall * 2.6;
      p.x += loose * sin(uTime * 0.7 + aSeed.x * 20.0) * 0.12;

    }
    vec4 mv = modelViewMatrix * vec4(vec3(at, 0.0) + p, 1.0);
    vView = -mv.xyz;
    vN = normalMatrix * vN;
    gl_Position = projectionMatrix * mv;
  }
`;

const fragment = /* glsl */ `
  uniform sampler2D uField;
  uniform float uLift;
  uniform float uOpen;
  uniform float uGlow;
  uniform vec3 uOff;
  uniform vec3 uOn;
  uniform float uTint;
  uniform vec3 uLight;
  uniform mat3 uNormalToLocal;
  varying vec3 vN;
  varying vec3 vP;
  varying vec4 vCell;
  varying vec2 vGrid;
  varying vec3 vView;
  varying vec3 vLocal;
  uniform vec3 uKey;

  float heightAt(vec2 p) {
    ivec2 c = ivec2(floor(vec2(p.x, -p.y) / ${PITCH} + vec2(${COLS / 2}.0, ${ROWS / 2}.0)));
    if (c.x < 0 || c.y < 0 || c.x >= ${COLS} || c.y >= ${ROWS}) return 0.0;
    return 0.012 + texelFetch(uField, c, 0).a * uLift;
  }

  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

  void main() {
    vec3 n = normalize(vN);
    vec3 nl = normalize(uNormalToLocal * n);
    vec3 l = normalize(uLight);
    vec3 v = normalize(vView);
    float lit = clamp(vCell.a * 1.35, 0.0, 1.0);
    float grit = hash(vGrid);

    // Worn edges: bend the normal near the border of each face so every block catches a line of light
    vec3 e = abs(vLocal) * 2.0;
    float edge = nl.z > 0.5 ? max(e.x, e.y) : max(nl.x * nl.x > 0.5 ? e.y : e.x, 0.0);
    float bevel = smoothstep(0.8, 1.0, edge);
    vec3 bent = normalize(nl + vec3(sign(vLocal.xy) * step(0.8, e.xy), 0.0) * bevel * 0.7);

    float shade = 1.0;
    float occ = 0.0;
    if (uOpen < 0.05 && uLift > 0.02) {
      // Shadows: walk the heightfield toward the lamp. No shadow map needed.
      vec3 p = vP + nl * 0.004;
      vec3 stepV = l * (${PITCH} * 0.75 / max(length(l.xy), 0.2));
      p += stepV * (0.4 + hash(gl_FragCoord.xy) * 0.6);
      for (int i = 0; i < 14; i++) {
        float over = heightAt(p.xy) - p.z;
        shade = min(shade, 1.0 - clamp(over * 26.0, 0.0, 1.0) * (1.0 - float(i) / 18.0));
        p += stepV;
      }
      for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
        if (x == 0 && y == 0) continue;
        occ += clamp((heightAt(vP.xy + nl.xy * 0.01 + vec2(x, y) * ${PITCH}) - vP.z) * 9.0, 0.0, 1.0);
      }
      occ /= 8.0;
    }

    vec3 own = pow(vCell.rgb, vec3(2.2));
    vec3 on = mix(uOn, own, uTint);

    // What the lit blocks throw onto everything around them: the field's own mip chain is the blur
    vec2 uv = (vGrid + 0.5 + nl.xy * 1.5) / vec2(128.0, 64.0);
    vec4 b2 = textureLod(uField, uv, 1.6), b3 = textureLod(uField, uv, 2.8), b4 = textureLod(uField, uv, 4.0);
    float spill = b2.a * 0.45 + b3.a * 0.35 + b4.a * 0.3;
    vec3 spillC = mix(uOn, pow(b3.rgb, vec3(2.2)), uTint);

    // Resting metal: near-black, satin, no two blocks quite alike
    vec3 metal = uOff * (0.75 + grit * 0.5);
    float diff = max(dot(bent, l), 0.0) * shade;
    vec3 h = normalize(normalize(inverse(uNormalToLocal) * l) + v);
    vec3 nb = normalize(inverse(uNormalToLocal) * bent);
    float spec = pow(max(dot(nb, h), 0.0), 26.0 + grit * 40.0) * shade;
    float rim = pow(1.0 - max(dot(nb, v), 0.0), 4.0);
    vec3 col = metal * (0.5 + 0.5 * bent.z) * (1.0 - occ * 0.8);
    col += metal * diff * 2.2 + uKey * (spec * 0.16 + rim * 0.05) * (1.0 - occ * 0.7);
    float well = nl.z > 0.5 ? 1.0 : 1.0 - smoothstep(0.0, 0.16, vP.z) * 0.6;
    col += spillC * spill * well * (1.0 - lit) * 0.42 * (0.55 + 0.45 * grit);

    // Raised blocks burn from the inside: dim at the root, white-hot at the lip
    float tall = clamp(vP.z / max(0.012 + vCell.a * uLift, 0.001), 0.0, 1.0);
    float heatV = nl.z > 0.5 ? 1.0 : mix(0.05, 0.62, tall * tall);
    vec3 fire = mix(on * on * 0.8, on, tall) * heatV * (0.95 + grit * 0.1);
    // Tops still take light and shadow; only the worn lip goes past white
    if (nl.z > 0.5) fire *= 0.42 + 0.5 * diff + 0.22 * (1.0 - occ);
    fire *= 1.0 + bevel * 0.85 * (nl.z > 0.5 ? 1.0 : 0.35);
    fire *= mix(1.25, 1.05, uTint);
    // Half-raised blocks stay cold metal. They only catch once the program really means it
    col = mix(col, fire + col * 0.25, smoothstep(mix(0.5, 0.05, uTint), mix(0.92, 0.4, uTint), lit));

    // In the console the same blocks are emitters behind glass, not objects
    vec3 glow = mix(uOff * (0.4 + 0.6 * clamp(uOpen * 3.0, 0.0, 1.0)), on * 1.5, lit * lit);
    col = mix(col, glow, uGlow);

    gl_FragColor = vec4(col, 1.0);
  }
`;

/** The display: 8,192 blocks, one for each pixel of a 128x64 OLED. */
export class PixelField {
  readonly mesh: THREE.InstancedMesh;
  readonly uniforms;
  private data = new Uint8Array(COUNT * 4);
  private current = new Float32Array(COUNT * 4);
  private wave = new Float32Array(COUNT);
  private velocity = new Float32Array(COUNT);
  private texture: THREE.DataTexture;
  private waveEnergy = 0;

  constructor() {
    this.texture = new THREE.DataTexture(this.data, COLS, ROWS, THREE.RGBAFormat);
    this.texture.generateMipmaps = true;
    this.texture.minFilter = THREE.LinearMipmapLinearFilter;
    this.texture.magFilter = THREE.LinearFilter;
    this.texture.needsUpdate = true;
    this.uniforms = {
      uField: { value: this.texture },
      uLift: { value: 0.02 },
      uOpen: { value: 0 },
      uTime: { value: 0 },
      uGlow: { value: 1 },
      uShy: { value: 0 },
      uOff: { value: new THREE.Color("#0b0d10") },
      uOn: { value: new THREE.Color("#eaf6ff") },
      uTint: { value: 0 },
      uKey: { value: new THREE.Color("#cfe4ec") },
      uLight: { value: new THREE.Vector3(-0.55, 0.62, 0.5) },
      uNormalToLocal: { value: new THREE.Matrix3() },
    };

    const box = new THREE.BoxGeometry(1, 1, 1);
    const cells = new Float32Array(COUNT * 2);
    const seeds = new Float32Array(COUNT * 4);
    for (let i = 0; i < COUNT; i++) {
      cells[i * 2] = i % COLS;
      cells[i * 2 + 1] = Math.floor(i / COLS);
      for (let j = 0; j < 4; j++) seeds[i * 4 + j] = Math.random();
    }
    box.setAttribute("aCell", new THREE.InstancedBufferAttribute(cells, 2));
    box.setAttribute("aSeed", new THREE.InstancedBufferAttribute(seeds, 4));
    const material = new THREE.ShaderMaterial({ vertexShader: vertex, fragmentShader: fragment, uniforms: this.uniforms });
    this.mesh = new THREE.InstancedMesh(box, material, COUNT);
    this.mesh.frustumCulled = false;
  }

  /** Drop a stone in the display. */
  splash(cx: number, cy: number, force: number, radius = 3) {
    for (let y = Math.max(1, Math.floor(cy - radius * 2)); y < Math.min(ROWS - 1, cy + radius * 2); y++) {
      for (let x = Math.max(1, Math.floor(cx - radius * 2)); x < Math.min(COLS - 1, cx + radius * 2); x++) {
        const d = ((x - cx) ** 2 + (y - cy) ** 2) / (radius * radius);
        this.velocity[y * COLS + x] += Math.exp(-d) * force;
      }
    }
    this.waveEnergy = 1;
  }

  update(target: Uint8ClampedArray, dt: number, snap: number) {
    const { current, data, wave, velocity } = this;
    if (this.waveEnergy > 0.004) {
      // Discrete wave equation, two sub-steps so fast flicks stay stable
      let energy = 0;
      for (let pass = 0; pass < 2; pass++) {
        for (let y = 1; y < ROWS - 1; y++) {
          for (let x = 1; x < COLS - 1; x++) {
            const i = y * COLS + x;
            const lap = wave[i - 1] + wave[i + 1] + wave[i - COLS] + wave[i + COLS] - 4 * wave[i];
            velocity[i] = (velocity[i] + lap * 0.2) * 0.972;
          }
        }
        for (let i = 0; i < COUNT; i++) {
          wave[i] += velocity[i];
          energy = Math.max(energy, Math.abs(wave[i]));
        }
      }
      this.waveEnergy = energy;
    }
    const k = 1 - Math.exp(-snap * dt);
    for (let i = 0; i < COUNT; i++) {
      const o = i * 4;
      const a = target[o + 3];
      if (a > 0) {
        for (let c = 0; c < 3; c++) current[o + c] += (target[o + c] - current[o + c]) * k;
      }
      current[o + 3] += (a - current[o + 3]) * k;
      data[o] = current[o];
      data[o + 1] = current[o + 1];
      data[o + 2] = current[o + 2];
      data[o + 3] = clamp(current[o + 3] + wave[i] * 90, 0, 255);
    }
    this.texture.needsUpdate = true;
    this.uniforms.uTime.value += dt;
  }

  /** Lighting is done in the panel's own space, so it needs the way back from view space. */
  syncNormals(camera: THREE.Camera) {
    const m = new THREE.Matrix4().multiplyMatrices(camera.matrixWorldInverse, this.mesh.matrixWorld);
    this.uniforms.uNormalToLocal.value.setFromMatrix4(m.invert());
  }
}
