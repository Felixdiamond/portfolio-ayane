import * as THREE from "three";

const VERT = "varying vec2 vUv; void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }";
const LEVELS = 5;

const pass = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>) =>
  new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader, uniforms, depthTest: false, depthWrite: false, toneMapped: false });

/**
 * The lens. Bloom for things that really emit, depth of field for scale,
 * and a final grade with tone mapping, grain and dithering.
 */
export class Lens {
  private scene = new THREE.Scene();
  private camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private quad: THREE.Mesh;
  private main: THREE.WebGLRenderTarget;
  private chain: THREE.WebGLRenderTarget[] = [];
  private soft: THREE.WebGLRenderTarget | null = null;
  private softer: THREE.WebGLRenderTarget | null = null;
  private settle;
  private down;
  private upsample;
  private bokeh;
  private grade;
  /** 0 keeps everything sharp. */
  focus = { distance: 5, strength: 0 };
  speed = 0;
  flash = 0;

  constructor(private renderer: THREE.WebGLRenderer, private quality: "high" | "low", samples: number) {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    this.quad = new THREE.Mesh(g);
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
    this.main = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples });
    if (quality === "high") this.main.depthTexture = new THREE.DepthTexture(1, 1, THREE.UnsignedIntType);

    this.down = pass(
      /* glsl */ `
      varying vec2 vUv; uniform sampler2D tMap; uniform vec2 uTexel; uniform float uFirst;
      vec3 tap(vec2 o) {
        vec3 c = min(texture2D(tMap, vUv + o * uTexel).rgb, vec3(12.0));
        if (uFirst > 0.5) {
          float l = max(c.r, max(c.g, c.b));
          c *= smoothstep(0.95, 1.5, l);
          c /= 1.0 + l * 0.35;
        }
        return c;
      }
      void main() {
        vec3 c = tap(vec2(0.0)) * 0.25;
        c += (tap(vec2(-1.0, -1.0)) + tap(vec2(1.0, -1.0)) + tap(vec2(-1.0, 1.0)) + tap(vec2(1.0, 1.0))) * 0.125;
        c += (tap(vec2(-2.0, 0.0)) + tap(vec2(2.0, 0.0)) + tap(vec2(0.0, -2.0)) + tap(vec2(0.0, 2.0))) * 0.0625;
        gl_FragColor = vec4(c, 1.0);
      }`,
      { tMap: { value: null }, uTexel: { value: new THREE.Vector2() }, uFirst: { value: 0 } }
    );
    this.upsample = pass(
      /* glsl */ `
      varying vec2 vUv; uniform sampler2D tMap; uniform vec2 uTexel;
      void main() {
        vec3 c = texture2D(tMap, vUv).rgb * 4.0;
        for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) {
          if (x == 0 && y == 0) continue;
          c += texture2D(tMap, vUv + vec2(x, y) * uTexel).rgb * (x == 0 || y == 0 ? 2.0 : 1.0);
        }
        gl_FragColor = vec4(c / 16.0, 1.0);
      }`,
      { tMap: { value: null }, uTexel: { value: new THREE.Vector2() } }
    );
    this.upsample.blending = THREE.AdditiveBlending;
    this.upsample.transparent = true;

    const coc = /* glsl */ `
      uniform sampler2D tDepth; uniform float uNear, uFar, uFocus, uStrength;
      float coc(vec2 uv) {
        float z = texture2D(tDepth, uv).r;
        float d = uNear * uFar / (uFar - z * (uFar - uNear));
        float c = (d - uFocus) / d;
        return clamp((abs(c) - 0.05) * sign(c) * uStrength, -1.0, 1.0);
      }`;
    this.bokeh = pass(
      /* glsl */ `
      varying vec2 vUv; uniform sampler2D tMap; uniform vec2 uTexel; uniform float uRadius;
      ${coc}
      void main() {
        float here = coc(vUv);
        vec3 sum = min(texture2D(tMap, vUv).rgb, vec3(2.6));
        float total = 1.0;
        float wide = abs(here);
        // A different rotation per pixel turns banding into grain, which the next pass melts away
        float turn = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) * 6.2831853;
        for (int i = 1; i < 32; i++) {
          float r = sqrt((float(i) - 0.5) / 32.0);
          float a = float(i) * 2.399963 + turn;
          vec2 uv = vUv + vec2(cos(a), sin(a)) * r * uRadius * uTexel;
          float there = coc(uv);
          // A sample may only spread as far as its own blur reaches
          float w = smoothstep(r - 0.12, r + 0.12, there < here ? abs(there) : min(abs(there), abs(here) * 1.6));
          vec3 c = min(texture2D(tMap, uv).rgb, vec3(2.6));
          w *= 1.0 + dot(c, vec3(0.3)) * 0.6;
          sum += c * w;
          total += w;
          wide = max(wide, abs(there) * w);
        }
        gl_FragColor = vec4(sum / total, clamp(wide, 0.0, 1.0));
      }`,
      { tMap: { value: null }, tDepth: { value: null }, uTexel: { value: new THREE.Vector2() }, uRadius: { value: 14 }, uNear: { value: 0 }, uFar: { value: 0 }, uFocus: { value: 1 }, uStrength: { value: 0 } }
    );

    this.settle = pass(
      /* glsl */ `
      varying vec2 vUv; uniform sampler2D tMap; uniform vec2 uTexel;
      void main() {
        vec4 sum = vec4(0.0);
        float total = 0.0;
        for (int x = -2; x <= 2; x++) for (int y = -2; y <= 2; y++) {
          vec4 s = texture2D(tMap, vUv + vec2(x, y) * uTexel);
          float w = exp(-float(x * x + y * y) * 0.28) * (0.08 + s.a);
          sum += s * w;
          total += w;
        }
        vec4 near = texture2D(tMap, vUv);
        gl_FragColor = mix(near, sum / total, smoothstep(0.02, 0.4, sum.a / total));
      }`,
      { tMap: { value: null }, uTexel: { value: new THREE.Vector2() } }
    );

    this.grade = pass(
      /* glsl */ `
      varying vec2 vUv;
      uniform sampler2D tMap, tBloom, tSoft;
      uniform float uSoft, uTime, uSpeed, uGrain, uFlash;
      vec3 neutral(vec3 c) {
        float x = min(c.r, min(c.g, c.b));
        c -= x < 0.08 ? x - 6.25 * x * x : 0.04;
        float peak = max(c.r, max(c.g, c.b));
        if (peak < 0.76) return c;
        float n = 1.0 - 0.0576 / (peak - 0.52);
        c *= n / peak;
        return mix(c, vec3(n), 1.0 - 1.0 / (0.15 * (peak - n) + 1.0));
      }
      float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
      vec3 look(vec2 uv) {
        vec3 c = texture2D(tMap, uv).rgb;
        if (uSoft > 0.0) { vec4 s = texture2D(tSoft, uv); c = mix(c, s.rgb, smoothstep(0.04, 0.3, s.a) * uSoft); }
        return c;
      }
      void main() {
        vec2 off = (vUv - 0.5) * dot(vUv - 0.5, vUv - 0.5) * (0.006 + uSpeed * 0.05);
        vec3 c = uSpeed > 0.004 ? vec3(look(vUv + off).r, look(vUv).g, look(vUv - off).b) : look(vUv);
        c += texture2D(tBloom, vUv).rgb * 0.34;
        c = mix(c, vec3(1.5, 1.3, 1.38), uFlash);
        c = clamp(neutral(c), 0.0, 1.0);
        c = mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
        float n = hash(gl_FragCoord.xy + fract(uTime) * 517.0) + hash(gl_FragCoord.xy * 1.7 + fract(uTime) * 291.0) - 1.0;
        c += n * uGrain;
        gl_FragColor = vec4(c, 1.0);
      }`,
      { tMap: { value: null }, tBloom: { value: null }, tSoft: { value: null }, uSoft: { value: 0 }, uTime: { value: 0 }, uSpeed: { value: 0 }, uGrain: { value: 0.017 }, uFlash: { value: 0 } }
    );
  }

  resize(w: number, h: number) {
    this.main.setSize(w, h);
    this.chain.forEach((t) => t.dispose());
    this.chain = Array.from({ length: LEVELS }, (_, i) => {
      const s = 2 ** (i + 1);
      return new THREE.WebGLRenderTarget(Math.max(2, Math.round(w / s)), Math.max(2, Math.round(h / s)), { type: THREE.HalfFloatType, depthBuffer: false });
    });
    this.soft?.dispose();
    this.softer?.dispose();
    const half = () => new THREE.WebGLRenderTarget(Math.round(w / 2), Math.round(h / 2), { type: THREE.HalfFloatType, depthBuffer: false });
    this.softer = this.quality === "high" ? half() : null;
    this.soft = this.quality === "high" ? half() : null;
  }

  /**
   * Shaders differ by what they are drawn into, so a scene has to be compiled
   * against our own buffer. Without that it builds a full set nobody uses.
   */
  async compile(scene: THREE.Scene, camera: THREE.Camera) {
    const { renderer } = this;
    renderer.setRenderTarget(this.main);
    const jobs = [renderer.compileAsync(scene, camera)];
    for (const m of [this.down, this.upsample, this.bokeh, this.settle]) {
      this.quad.material = m;
      jobs.push(renderer.compileAsync(this.scene, this.camera));
    }
    renderer.setRenderTarget(null);
    this.quad.material = this.grade;
    jobs.push(renderer.compileAsync(this.scene, this.camera));
    await Promise.all(jobs);
  }

  private draw(material: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget | null) {
    this.quad.material = material;
    this.renderer.setRenderTarget(to);
    this.renderer.render(this.scene, this.camera);
  }

  render(scene: THREE.Scene, camera: THREE.PerspectiveCamera, time: number) {
    const { renderer, main, chain } = this;
    renderer.setRenderTarget(main);
    renderer.clear();
    renderer.render(scene, camera);

    let from = main;
    chain.forEach((to, i) => {
      this.down.uniforms.tMap.value = from.texture;
      this.down.uniforms.uTexel.value.set(1 / from.width, 1 / from.height);
      this.down.uniforms.uFirst.value = Number(i === 0);
      this.draw(this.down, to);
      from = to;
    });
    renderer.autoClear = false;
    for (let i = chain.length - 1; i > 0; i--) {
      this.upsample.uniforms.tMap.value = chain[i].texture;
      this.upsample.uniforms.uTexel.value.set(1 / chain[i].width, 1 / chain[i].height);
      this.draw(this.upsample, chain[i - 1]);
    }
    renderer.autoClear = true;

    const useSoft = this.soft && this.focus.strength > 0.01;
    if (useSoft) {
      const u = this.bokeh.uniforms;
      u.tMap.value = main.texture;
      u.tDepth.value = main.depthTexture;
      u.uTexel.value.set(1 / this.soft!.width, 1 / this.soft!.height);
      u.uRadius.value = this.soft!.height * 0.021;
      u.uNear.value = camera.near;
      u.uFar.value = camera.far;
      u.uFocus.value = this.focus.distance;
      u.uStrength.value = 2.1;
      this.draw(this.bokeh, this.softer);
      this.settle.uniforms.tMap.value = this.softer!.texture;
      this.settle.uniforms.uTexel.value.copy(u.uTexel.value);
      this.draw(this.settle, this.soft);
    }
    const g = this.grade.uniforms;
    g.tMap.value = main.texture;
    g.tBloom.value = chain[0].texture;
    g.tSoft.value = this.soft?.texture ?? null;
    g.uSoft.value = useSoft ? this.focus.strength : 0;
    g.uTime.value = time;
    g.uSpeed.value = this.speed;
    g.uFlash.value = this.flash;
    this.draw(this.grade, null);
  }

}
