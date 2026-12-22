import * as THREE from "three";

/** Motes in the light. They live in a box that travels with the camera and wraps at its walls. */
export class Dust {
  readonly points: THREE.Points;
  readonly uniforms = {
    uTime: { value: 0 },
    uBox: { value: 9 },
    uSize: { value: 1 },
    uEye: { value: new THREE.Vector3() },
    uColor: { value: new THREE.Color("#ffffff") },
    uAmount: { value: 0.6 },
    /** 0 dust, 1 a storm of petals. */
    uStorm: { value: 0 },
  };

  constructor(count: number) {
    const g = new THREE.BufferGeometry();
    const p = new Float32Array(count * 3);
    const s = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      for (let k = 0; k < 3; k++) p[i * 3 + k] = Math.random();
      s[i] = Math.random();
    }
    g.setAttribute("position", new THREE.BufferAttribute(p, 3));
    g.setAttribute("aSeed", new THREE.BufferAttribute(s, 1));
    this.points = new THREE.Points(
      g,
      new THREE.ShaderMaterial({
        uniforms: this.uniforms,
        transparent: true,
        depthWrite: false,
        vertexShader: /* glsl */ `
          attribute float aSeed;
          uniform float uTime, uBox, uSize, uStorm;
          uniform vec3 uEye;
          varying float vA;
          varying float vTurn;
          void main() {
            vTurn = aSeed * 40.0 + uTime * (1.0 + aSeed * 3.0);
            vec3 drift = vec3(sin(uTime * 0.13 + aSeed * 40.0), cos(uTime * 0.11 + aSeed * 70.0), sin(uTime * 0.09 + aSeed * 90.0)) * 0.25;
            vec3 w = position * uBox + drift + vec3(0.0, uTime * 0.03, uTime * -0.05);
            w = mod(w - uEye, uBox) - uBox * 0.5 + uEye;
            vec4 mv = viewMatrix * vec4(w, 1.0);
            float d = -mv.z;
            vA = smoothstep(mix(0.35, 0.05, uStorm), mix(1.4, 0.3, uStorm), d) * smoothstep(uBox * 0.5, uBox * 0.28, d) * (0.35 + 0.65 * aSeed);
            gl_PointSize = min(uSize * (0.012 + aSeed * aSeed * 0.03) / d * (1.0 + uStorm * 2.4), 90.0);
            gl_Position = projectionMatrix * mv;
          }`,
        fragmentShader: /* glsl */ `
          uniform vec3 uColor;
          uniform float uAmount, uStorm;
          varying float vA;
          varying float vTurn;
          void main() {
            vec2 q = gl_PointCoord - 0.5;
            float c = cos(vTurn), s = sin(vTurn);
            q = mat2(c, -s, s, c) * q;
            // A petal is a circle that got squashed and is tumbling
            vec2 leaf = vec2(q.x * (1.6 + 1.2 * abs(sin(vTurn * 0.7))), q.y + q.x * q.x * 1.4);
            float r = length(mix(q, leaf, uStorm)) * 2.0;
            float a = smoothstep(1.0, mix(0.2, 0.86, uStorm), r) * vA * uAmount;
            if (a < 0.004) discard;
            gl_FragColor = vec4(uColor, a);
          }`,
      })
    );
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
  }

  update(time: number, camera: THREE.PerspectiveCamera, pixels: number, reach: number, color: THREE.Color, amount: number) {
    const u = this.uniforms;
    u.uTime.value = time;
    u.uEye.value.copy(camera.position);
    u.uBox.value = Math.max(4, reach * 2.2);
    u.uSize.value = (pixels / (2 * Math.tan((camera.fov * Math.PI) / 360))) * Math.max(1, reach / 5);
    u.uColor.value.copy(color);
    u.uAmount.value = amount;
  }
}
