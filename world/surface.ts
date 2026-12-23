import * as THREE from "three";

const noiseGlsl = /* glsl */ `
  float wHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
  float wNoise(vec3 x) {
    vec3 i = floor(x), f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(wHash(i), wHash(i + vec3(1,0,0)), f.x), mix(wHash(i + vec3(0,1,0)), wHash(i + vec3(1,1,0)), f.x), f.y),
               mix(mix(wHash(i + vec3(0,0,1)), wHash(i + vec3(1,0,1)), f.x), mix(wHash(i + vec3(0,1,1)), wHash(i + vec3(1,1,1)), f.x), f.y), f.z);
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
  /** Extra shader edits that need to share the same compile step. */
  extra?: (shader: THREE.WebGLProgramParametersWithUniforms) => void;
};

/** Shader edits seen so far. Two materials can only share a program if they share these too. */
const extras: NonNullable<Wear["extra"]>[] = [];

/**
 * Nothing real is perfectly clean. Adds grain, smudges and scratches to a
 * standard material in object space, so parts need no UVs and no textures.
 */
export function weather<M extends THREE.MeshStandardMaterial>(material: M, w: Wear): M {
  const { bump = 0, bumpScale = 60, smudge = 0, smudgeScale = 2.2, scratch = 0 } = w;
  // The numbers go in as uniforms, so every worn surface can share one program. Drivers charge by the program
  const uWear = { value: new THREE.Vector4(bump, bumpScale, smudge, smudgeScale) };
  const uScratch = { value: scratch };
  const normalMatrix2 = { value: new THREE.Matrix3() };
  material.userData.normalMatrix2 = normalMatrix2;
  material.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vWear;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvWear = position;");
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", `#include <common>\nvarying vec3 vWear;\nuniform vec4 uWear;\nuniform float uScratch;\n${noiseGlsl}`)
      .replace(
        "#include <roughnessmap_fragment>",
        `#include <roughnessmap_fragment>
        {
          float sm = wFbm(vWear * uWear.w);
          roughnessFactor += (smoothstep(0.35, 0.75, sm) - 0.4) * uWear.z;
          if (uScratch > 0.0) {
            vec3 q = vWear * vec3(2.0, 46.0, 2.0) + wNoise(vWear * 1.3) * 9.0;
            float fine = clamp(1.0 - fwidth(q.y) * 1.6, 0.0, 1.0);
            roughnessFactor += smoothstep(0.72, 0.95, wNoise(q)) * uScratch * fine;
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
          vec3 q = vWear * uWear.y;
          float n0 = wNoise(q);
          vec3 g = vec3(wNoise(q + vec3(0.6, 0.0, 0.0)), wNoise(q + vec3(0.0, 0.6, 0.0)), wNoise(q + vec3(0.0, 0.0, 0.6))) - n0;
          normal = normalize(normal - normalMatrix2 * g * uWear.x * fade);
        }`
      )
      .replace("void main() {", "uniform mat3 normalMatrix2;\nvoid main() {");
    Object.assign(s.uniforms, { uWear, uScratch, normalMatrix2 });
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
    const m = mesh.material as THREE.Material;
    if (!m.onBeforeCompile) return;
    mesh.onBeforeRender = function (_r, _s, _c, _g, mat) {
      const u = (mat as THREE.Material).userData.normalMatrix2 as THREE.IUniform<THREE.Matrix3> | undefined;
      if (u) {
        u.value.copy(this.normalMatrix);
        (mat as THREE.ShaderMaterial).uniformsNeedUpdate = true;
      }
    };
  });
}
