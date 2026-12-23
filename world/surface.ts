import * as THREE from "three";
import { rng } from "./math";

// three works out every lamp for every pixel, even one that is off or too far away to matter
THREE.ShaderChunk.lights_fragment_begin = THREE.ShaderChunk.lights_fragment_begin.replaceAll("RE_Direct( directLight,", "if ( directLight.visible ) RE_Direct( directLight,");
THREE.ShaderChunk.lights_pars_begin = THREE.ShaderChunk.lights_pars_begin.replace("light.visible = true;", "light.visible = light.color != vec3( 0.0 );");

const CELLS = 32;

/** A box of random numbers. Worked out per pixel instead, each worn surface would need sixty of them. */
const uNoise = { value: volume() };

function volume() {
  const r = rng(7);
  const data = new Uint8Array(CELLS ** 3).map(() => r() * 256);
  const t = new THREE.Data3DTexture(data, CELLS, CELLS, CELLS);
  t.format = THREE.RedFormat;
  t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping;
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

const noiseGlsl = /* glsl */ `
  uniform sampler3D uNoise;
  float wNoise(vec3 x) {
    vec3 i = floor(x), f = fract(x);
    return textureLod(uNoise, (i + f * f * (3.0 - 2.0 * f) + 0.5) / ${CELLS}.0, 0.0).r;
  }
  float wFbm(vec3 p) { return wNoise(p) * 0.55 + wNoise(p * 2.7 + 3.1) * 0.3 + wNoise(p * 7.3 + 9.2) * 0.15; }
`;

type Wear = {
  /** Fine texture pressed into the surface. */
  bump?: number;
  bumpScale?: number;
  /** Smudges: how much the gloss wanders. */
  smudge?: number;
  smudgeScale?: number;
  /** Hairline scratches. */
  scratch?: number;
  /** Printed, in this many layers per 2 pi. You can count them. */
  layers?: number;
  /** A colour per vertex, in `aTint`. */
  tint?: boolean;
  /** Current running through it. `aRun` says how far along its trace or its wire each vertex is. */
  live?: Copper | Wire;
  /** Extra shader edits that need to share the same compile step. */
  extra?: (shader: THREE.WebGLProgramParametersWithUniforms) => void;
};

/** The board's own copper: always carrying something. */
export type Copper = {
  uTime: THREE.IUniform<number>;
  uPower: THREE.IUniform<number>;
  /** 1 while the copper glows evenly, as the loading screen drew it. */
  uCharge: THREE.IUniform<number>;
  /** The first current: x, y, how far it has got, how strong. */
  uSurge: THREE.IUniform<THREE.Vector4>;
};
/** A wire that carries one thing at a time: how far along each run of light is, or -1 for none. */
export type Wire = { uRuns: THREE.IUniform<number[]>; uGlow: THREE.IUniform<THREE.Color> };

const liveGlsl = /* glsl */ `
  if (uMarks.w > 1.5) {
    for (int i = 0; i < 5; i++) {
      float d = (vRun.x - uRuns[i]) * 13.0;
      totalEmissiveRadiance += uGlow * exp(-d * d) * step(0.0, uRuns[i]);
    }
  } else if (uMarks.w > 0.5) {
    if (vRun.y >= 0.0) {
      float p = fract(vRun.x * 0.16 - uTime * (0.16 + fract(vRun.y * 7.3) * 0.16) + vRun.y * 9.0);
      float head = smoothstep(0.86, 0.995, p) * smoothstep(1.0, 0.995, p);
      float tail = smoothstep(0.35, 0.99, p) * step(p, 0.99);
      totalEmissiveRadiance += vec3(1.0, 0.34, 0.09) * (head * 9.0 + tail * tail * 0.9 + 0.05) * uPower * (1.0 - uCharge);
    }
    if (uCharge > 0.0) totalEmissiveRadiance += vec3(1.18, 0.268, 0.066) * (0.5 + 0.5 * fract(vRun.y * 13.7)) * uCharge;
    if (uSurge.w > 0.0) {
      float gap = distance(vWear.xy, uSurge.xy) - uSurge.z;
      totalEmissiveRadiance += vec3(1.0, 0.62, 0.34) * exp(-gap * gap * (gap > 0.0 ? 40.0 : 1.6)) * uSurge.w * 7.0;
    }
  }`;

/** Shader edits seen so far. Two materials can only share a program if they share these too. */
const extras: NonNullable<Wear["extra"]>[] = [];

/**
 * Nothing real is perfectly clean. Adds grain, smudges and scratches to a
 * standard material in object space, so parts need no UVs and no textures.
 *
 * One program covers every worn surface there is, whatever is printed on it or
 * running through it. Drivers charge by the program, and they charge at the
 * loading screen, so what differs between two surfaces goes in as a uniform.
 */
export function weather<M extends THREE.MeshStandardMaterial>(material: M, w: Wear = {}): M {
  const { bump = 0, bumpScale = 60, smudge = 0, smudgeScale = 2.2, scratch = 0, layers = 0, tint, live } = w;
  const uWear = { value: new THREE.Vector4(bump, bumpScale, smudge, smudgeScale) };
  const uMarks = { value: new THREE.Vector4(scratch, layers, tint ? 1 : 0, live ? ("uRuns" in live ? 2 : 1) : 0) };
  const normalMatrix2 = { value: new THREE.Matrix3() };
  material.userData.normalMatrix2 = normalMatrix2;
  material.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec3 aTint; attribute vec2 aRun;\nvarying vec3 vWear;\nvarying vec3 vTint; varying vec2 vRun;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvWear = position;\nvTint = aTint; vRun = aRun;");
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", `#include <common>
        varying vec3 vWear;
        varying vec3 vTint; varying vec2 vRun;
        uniform vec4 uWear, uMarks, uSurge;
        uniform float uTime, uPower, uCharge, uRuns[5];
        uniform vec3 uGlow;
        ${noiseGlsl}`)
      .replace("#include <color_fragment>", "#include <color_fragment>\nif (uMarks.z > 0.0) diffuseColor.rgb *= vTint;")
      .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>\n${liveGlsl}`)
      .replace(
        "#include <roughnessmap_fragment>",
        `#include <roughnessmap_fragment>
        {
          float sm = wFbm(vWear * uWear.w);
          roughnessFactor += (smoothstep(0.35, 0.75, sm) - 0.4) * uWear.z;
          if (uMarks.x > 0.0) {
            vec3 q = vWear * vec3(2.0, 46.0, 2.0) + wNoise(vWear * 1.3) * 9.0;
            float fine = clamp(1.0 - fwidth(q.y) * 1.6, 0.0, 1.0);
            roughnessFactor += smoothstep(0.72, 0.95, wNoise(q)) * uMarks.x * fine;
          }
          roughnessFactor = clamp(roughnessFactor, 0.03, 1.0);
        }`
      )
      .replace(
        "#include <normal_fragment_maps>",
        `#include <normal_fragment_maps>
        if (uWear.x > 0.0) {
          // Fade the grain with distance before it can shimmer
          float fade = clamp(1.0 - length(fwidth(vWear)) * uWear.y * 0.7, 0.0, 1.0);
          if (fade > 0.0) {
            vec3 q = vWear * uWear.y;
            float n0 = wNoise(q);
            vec3 g = vec3(wNoise(q + vec3(0.6, 0.0, 0.0)), wNoise(q + vec3(0.0, 0.6, 0.0)), wNoise(q + vec3(0.0, 0.0, 0.6))) - n0;
            normal = normalize(normal - normalMatrix2 * g * uWear.x * fade);
          }
        }
        if (uMarks.y > 0.0) {
          float layer = vWear.z * uMarks.y;
          normal = normalize(normal + normalMatrix2 * vec3(0.0, 0.0, cos(layer)) * 0.2 * clamp(1.0 - fwidth(layer) * 0.6, 0.0, 1.0));
        }`
      )
      .replace("void main() {", "uniform mat3 normalMatrix2;\nvoid main() {");
    Object.assign(s.uniforms, { uWear, uMarks, uNoise, normalMatrix2 }, live);
    w.extra?.(s);
  };
  if (w.extra && !extras.includes(w.extra)) extras.push(w.extra);
  const key = `wear${w.extra ? extras.indexOf(w.extra) : ""}`;
  material.customProgramCacheKey = () => key;
  return material;
}

/** Object-space grain has to be turned into view space with each mesh's own matrix. */
export function bindWear(root: THREE.Object3D) {
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    if (![mesh.material].flat().some((m) => m.userData.normalMatrix2)) return;
    mesh.onBeforeRender = function (_r, _s, _c, _g, mat) {
      const u = (mat as THREE.Material).userData.normalMatrix2 as THREE.IUniform<THREE.Matrix3> | undefined;
      if (u) {
        u.value.copy(this.normalMatrix);
        (mat as THREE.ShaderMaterial).uniformsNeedUpdate = true;
      }
    };
  });
}
