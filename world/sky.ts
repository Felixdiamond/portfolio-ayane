import * as THREE from "three";

/** Shared by everything that needs to dissolve into the background. */
export const skyGlsl = /* glsl */ `
  uniform vec3 uSkyA;
  uniform vec3 uSkyB;
  uniform vec2 uRes;
  // Undo the lift the tone mapper takes out, so a sky lands on screen as the colour it was picked
  vec3 pre(vec3 c) {
    float m = min(c.r, min(c.g, c.b));
    return c + (m >= 0.04 ? 0.04 : 0.4 * sqrt(max(m, 0.0)) - m);
  }
  vec3 skyAt(vec2 frag) { return pre(mix(uSkyB, uSkyA, frag.y / uRes.y)); }
`;

export class Sky {
  readonly mesh: THREE.Mesh;
  readonly uniforms = {
    uSkyA: { value: new THREE.Color() },
    uSkyB: { value: new THREE.Color() },
    uRes: { value: new THREE.Vector2(1, 1) },
    uSun: { value: new THREE.Vector3(0, 0, 0) },
    uHalo: { value: 0 },
    uLampA: { value: new THREE.Color() },
    uLampB: { value: new THREE.Color() },
    uTime: { value: 0 },
  };

  constructor() {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    this.mesh = new THREE.Mesh(
      g,
      new THREE.ShaderMaterial({
        uniforms: this.uniforms,
        depthTest: false,
        depthWrite: false,
        vertexShader: "void main() { gl_Position = vec4(position.xy, 1.0, 1.0); }",
        fragmentShader: /* glsl */ `
          ${skyGlsl}
          uniform vec3 uSun; // xy in pixels, z = strength
          uniform float uHalo, uTime;
          uniform vec3 uLampA, uLampB;
          float h2(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
          float n2(vec2 p) {
            vec2 i = floor(p), f = fract(p);
            f = f * f * (3.0 - 2.0 * f);
            return mix(mix(h2(i), h2(i + vec2(1, 0)), f.x), mix(h2(i + vec2(0, 1)), h2(i + vec2(1, 1)), f.x), f.y);
          }
          float smoke(vec2 p) { float a = 0.0, s = 0.5; for (int i = 0; i < 5; i++) { a += n2(p) * s; p = p * 2.05 + vec2(3.7, 1.9); s *= 0.5; } return a; }
          void main() {
            vec3 c = skyAt(gl_FragCoord.xy);
            if (uHalo > 0.0) {
              // Cold light through slow smoke, from above and behind
              vec2 q = (gl_FragCoord.xy - uRes * vec2(0.43, 0.66)) / uRes.y;
              float drift = smoke(q * 1.5 + vec2(uTime * 0.018, -uTime * 0.012) + smoke(q * 2.2 - uTime * 0.02) * 1.1);
              float lamp = exp(-dot(q * vec2(0.85, 1.25), q * vec2(0.85, 1.25)) * 3.1);
              float wisps = smoothstep(0.28, 0.95, drift);
              c += uLampA * lamp * (0.22 + wisps * 1.25) * uHalo;
              c += uLampA * 0.14 * wisps * uHalo;
              vec2 w = (gl_FragCoord.xy - uRes * vec2(0.8, 0.02)) / uRes.y;
              c += uLampB * exp(-dot(w, w) * 4.6) * (0.1 + wisps * 0.95) * uHalo * 0.8;
            }
            if (uSun.z > 0.0) {
              float d = length(gl_FragCoord.xy - uSun.xy) / uRes.y;
              float disc = smoothstep(0.092, 0.089, d);
              // Haze: wide and low, brighter close in
              c += vec3(1.0, 0.42, 0.16) * exp(-d * 3.4) * 0.5 * uSun.z;
              c += vec3(1.0, 0.6, 0.3) * exp(-d * 11.0) * 0.45 * uSun.z;
              float limb = sqrt(max(0.0, 1.0 - pow(d / 0.092, 2.0)));
              c = mix(c, mix(vec3(3.4, 1.15, 0.36), vec3(6.4, 3.9, 2.1), limb), disc * uSun.z);
            }
            gl_FragColor = vec4(c, 1.0);
          }`,
      })
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -1000;
  }
}
