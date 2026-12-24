import * as THREE from "three";

const VERT = "varying vec2 vUv; void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }";
const LEVELS = 5;

const pass = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>) =>
  new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader, uniforms, depthTest: false, depthWrite: false, toneMapped: false });

const NOISE = /* glsl */ `
  float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
  float grain(vec2 p, float time) { return hash(p + fract(time) * 517.0) + hash(p * 1.7 + fract(time) * 291.0) - 1.0; }`;
const GRAIN = 0.017;

/**
 * The lens. Bloom for things that really emit, depth of field for scale,
 * a grade with tone mapping and grain, and a last step that takes a picture
 * smaller than the screen up to full size without letting its edges go soft.
 */
export class Lens {
  private scene = new THREE.Scene();
  private camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private quad: THREE.Mesh;
  private format: { type: THREE.TextureDataType; format?: THREE.PixelFormat } = { type: THREE.HalfFloatType };
  private main: THREE.WebGLRenderTarget;
  private chain: THREE.WebGLRenderTarget[] = [];
  private soft: THREE.WebGLRenderTarget | null = null;
  private softer: THREE.WebGLRenderTarget | null = null;
  private gather;
  private settle;
  private down;
  private upsample;
  private bokeh;
  private grade;
  private finish;
  /** The finished picture, when it is smaller than the canvas. */
  private graded: THREE.WebGLRenderTarget | null = null;
  /** 0 keeps everything sharp. */
  focus = { distance: 5, strength: 0 };
  speed = 0;
  flash = 0;
  /** While rehearsing nobody sees the result, so there is no need to blow it up. */
  blind = false;

  constructor(private renderer: THREE.WebGLRenderer, private quality: "high" | "low", samples: number) {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    this.quad = new THREE.Mesh(g);
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
    // The grade does this by itself, wherever it draws to
    renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    // Four bytes a pixel rather than eight, and just as bright. With several samples each, that is most of the traffic
    if (renderer.extensions.has("EXT_color_buffer_float")) this.format = { type: THREE.UnsignedInt101111Type, format: THREE.RGBFormat };
    this.main = new THREE.WebGLRenderTarget(1, 1, { ...this.format, samples });
    // three draws what shows through glass into a buffer of its own. Unless it matches ours, the driver builds every pipeline twice
    const bind = renderer.setRenderTarget.bind(renderer);
    renderer.setRenderTarget = (target, ...rest) => {
      const t = target?.texture as THREE.Texture | undefined;
      if (t?.generateMipmaps && t.type === THREE.HalfFloatType) Object.assign(t, this.format);
      bind(target, ...rest);
    };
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

    // Colour, and next to it how far out of focus it is, so that everything after this reads one small picture
    this.gather = pass(
      /* glsl */ `
      varying vec2 vUv; uniform sampler2D tMap, tDepth; uniform float uNear, uFar, uFocus, uStrength;
      void main() {
        float z = texture2D(tDepth, vUv).r;
        float d = uNear * uFar / (uFar - z * (uFar - uNear));
        float c = (d - uFocus) / d;
        gl_FragColor = vec4(min(texture2D(tMap, vUv).rgb, vec3(2.6)), clamp((abs(c) - 0.05) * sign(c) * uStrength, -1.0, 1.0));
      }`,
      { tMap: { value: null }, tDepth: { value: null }, uNear: { value: 0 }, uFar: { value: 0 }, uFocus: { value: 1 }, uStrength: { value: 2.1 } }
    );
    this.bokeh = pass(
      /* glsl */ `
      varying vec2 vUv; uniform sampler2D tMap; uniform vec2 uTexel; uniform float uRadius;
      void main() {
        vec4 mid = texture2D(tMap, vUv);
        float here = mid.a;
        vec3 sum = mid.rgb;
        float total = 1.0;
        float wide = abs(here);
        // A different rotation per pixel turns banding into grain, which the next pass melts away
        float turn = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) * 6.2831853;
        for (int i = 1; i < TAPS; i++) {
          float r = sqrt((float(i) - 0.5) / float(TAPS));
          float a = float(i) * 2.399963 + turn;
          vec4 s = texture2D(tMap, vUv + vec2(cos(a), sin(a)) * r * uRadius * uTexel);
          float there = s.a;
          // A sample may only spread as far as its own blur reaches
          float w = smoothstep(r - 0.12, r + 0.12, there < here ? abs(there) : min(abs(there), abs(here) * 1.6));
          w *= 1.0 + dot(s.rgb, vec3(0.3)) * 0.6;
          sum += s.rgb * w;
          total += w;
          wide = max(wide, abs(there) * w);
        }
        gl_FragColor = vec4(sum / total, clamp(wide, 0.0, 1.0));
      }`.replaceAll("TAPS", "22"),
      { tMap: { value: null }, uTexel: { value: new THREE.Vector2() }, uRadius: { value: 14 } }
    );

    this.settle = pass(
      /* glsl */ `
      varying vec2 vUv; uniform sampler2D tMap; uniform vec2 uTexel;
      void main() {
        vec4 near = texture2D(tMap, vUv);
        float total = 0.08 + near.a;
        vec4 sum = near * total;
        // Between two pixels the hardware averages them for nothing, so eight reads cover five by five
        for (int i = 0; i < 8; i++) {
          vec2 o = i < 4 ? vec2(i < 2 ? -1.4 : 1.4, i % 2 == 0 ? -1.4 : 1.4) : i < 6 ? vec2(i == 4 ? -1.4 : 1.4, 0.0) : vec2(0.0, i == 6 ? -1.4 : 1.4);
          vec4 s = texture2D(tMap, vUv + o * uTexel);
          float w = (i < 4 ? 1.25 : 1.6) * (0.08 + s.a);
          sum += s * w;
          total += w;
        }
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
      ${NOISE}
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
        gl_FragColor = vec4(c + grain(gl_FragCoord.xy, uTime) * uGrain, 1.0);
      }`,
      { tMap: { value: null }, tBloom: { value: null }, tSoft: { value: null }, uSoft: { value: 0 }, uTime: { value: 0 }, uSpeed: { value: 0 }, uGrain: { value: GRAIN }, uFlash: { value: 0 } }
    );

    // Stretching a picture evenly blurs across its edges. This finds which way each edge runs and only ever
    // averages along it. After the first half of AMD's FidelityFX Super Resolution 1 (MIT licence)
    this.finish = pass(
      /* glsl */ `
      varying vec2 vUv; uniform sampler2D tMap; uniform vec2 uFrom; uniform float uTime;
      ${NOISE}
      ivec2 last;
      vec3 at(ivec2 p) { return texelFetch(tMap, clamp(p, ivec2(0), last), 0).rgb; }
      float luma(vec3 c) { return c.g + 0.5 * (c.r + c.b); }
      /** Which way brightness changes around one pixel, and how much of a single clean edge that is. */
      void lean(inout vec2 dir, inout float edge, float w, float up, float left, float mid, float right, float down) {
        vec2 d = vec2(right - left, down - up);
        vec2 most = max(max(abs(vec2(right, down) - mid), abs(mid - vec2(left, up))), 1e-5);
        vec2 clean = clamp(abs(d) / most, 0.0, 1.0);
        dir += d * w;
        edge += dot(clean, clean) * w;
      }
      vec3 sum; float total; vec2 dir, reach; float lobe;
      void tap(vec2 off, vec3 c) {
        vec2 v = vec2(dot(off, dir), dot(off, vec2(-dir.y, dir.x))) * reach;
        float d = min(dot(v, v), 1.0 / lobe);
        float b = 0.4 * d - 1.0, a = lobe * d - 1.0;
        float w = (1.5625 * b * b - 0.5625) * a * a;
        sum += c * w;
        total += w;
      }
      void main() {
        last = ivec2(uFrom) - 1;
        vec2 p = vUv * uFrom - 0.5;
        ivec2 o = ivec2(floor(p));
        p -= vec2(o);
        vec3 f = at(o), g = at(o + ivec2(1, 0)), j = at(o + ivec2(0, 1)), k = at(o + ivec2(1, 1));
        vec3 lo = min(min(f, g), min(j, k)), hi = max(max(f, g), max(j, k));
        vec3 even = mix(mix(f, g, p.x), mix(j, k, p.x), p.y);
        vec3 c = even;
        // Most of a frame has no edges in it, and grain in metal does not count as one
        if (luma(hi - lo) > 0.08) {
          vec3 b = at(o + ivec2(0, -1)), cc = at(o + ivec2(1, -1)), e = at(o + ivec2(-1, 0)), h = at(o + ivec2(2, 0));
          vec3 i = at(o + ivec2(-1, 1)), l = at(o + ivec2(2, 1)), n = at(o + ivec2(0, 2)), q = at(o + ivec2(1, 2));
          float fl = luma(f), gl = luma(g), jl = luma(j), kl = luma(k);
          float edge = 0.0;
          dir = vec2(0.0);
          lean(dir, edge, (1.0 - p.x) * (1.0 - p.y), luma(b), luma(e), fl, gl, jl);
          lean(dir, edge, p.x * (1.0 - p.y), luma(cc), fl, gl, luma(h), kl);
          lean(dir, edge, (1.0 - p.x) * p.y, fl, luma(i), jl, kl, luma(n));
          lean(dir, edge, p.x * p.y, gl, jl, kl, luma(l), luma(q));
          dir = dot(dir, dir) < 3e-5 ? vec2(1.0, 0.0) : normalize(dir);
          edge *= 0.5;
          edge *= edge;
          float slant = 1.0 / max(abs(dir.x), abs(dir.y));
          reach = vec2(1.0 + (slant - 1.0) * edge, 1.0 - 0.5 * edge);
          lobe = 0.5 - 0.29 * edge;
          sum = vec3(0.0);
          total = 0.0;
          tap(vec2(0.0, -1.0) - p, b); tap(vec2(1.0, -1.0) - p, cc);
          tap(vec2(-1.0, 0.0) - p, e); tap(-p, f); tap(vec2(1.0, 0.0) - p, g); tap(vec2(2.0, 0.0) - p, h);
          tap(vec2(-1.0, 1.0) - p, i); tap(vec2(0.0, 1.0) - p, j); tap(vec2(1.0, 1.0) - p, k); tap(vec2(2.0, 1.0) - p, l);
          tap(vec2(0.0, 2.0) - p, n); tap(vec2(1.0, 2.0) - p, q);
          c = sum / total;
          c = clamp(c + (c - even) * SHARPEN, lo, hi);
        }
        gl_FragColor = vec4(c + grain(gl_FragCoord.xy, uTime) * GRAIN, 1.0);
      }`
        .replace("SHARPEN", "0.6")
        .replace("GRAIN", String(GRAIN)),
      { tMap: { value: null }, uFrom: { value: new THREE.Vector2() }, uTime: { value: 0 } }
    );
  }

  /** How large to draw the scene. The canvas keeps the size it has. */
  resize(w: number, h: number) {
    this.main.setSize(w, h);
    this.graded?.dispose();
    this.graded = w < this.renderer.domElement.width ? new THREE.WebGLRenderTarget(w, h, { depthBuffer: false }) : null;
    this.chain.forEach((t) => t.dispose());
    this.chain = Array.from({ length: LEVELS }, (_, i) => {
      const s = 2 ** (i + 1);
      return new THREE.WebGLRenderTarget(Math.max(2, Math.round(w / s)), Math.max(2, Math.round(h / s)), { ...this.format, depthBuffer: false });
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
    for (const m of [this.down, this.upsample, this.gather, this.bokeh, this.settle]) {
      this.quad.material = m;
      jobs.push(renderer.compileAsync(this.scene, this.camera));
    }
    renderer.setRenderTarget(null);
    for (const m of [this.grade, this.finish]) {
      this.quad.material = m;
      jobs.push(renderer.compileAsync(this.scene, this.camera));
    }
    await Promise.all(jobs);
  }

  /** Each pass once, on its own, for the driver to get ready. */
  passes() {
    const { chain, soft, softer, graded } = this;
    const list: [THREE.ShaderMaterial, THREE.WebGLRenderTarget | null][] = [[this.down, chain[1]], [this.upsample, chain[0]], [this.grade, graded], [this.grade, null], [this.finish, null]];
    if (soft && softer) list.push([this.gather, soft], [this.bokeh, softer], [this.settle, soft]);
    return list.map(([material, to]) => () => this.draw(material, to));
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
      const f = this.gather.uniforms;
      f.tMap.value = main.texture;
      f.tDepth.value = main.depthTexture;
      f.uNear.value = camera.near;
      f.uFar.value = camera.far;
      f.uFocus.value = this.focus.distance;
      this.draw(this.gather, this.soft);
      const u = this.bokeh.uniforms;
      u.tMap.value = this.soft!.texture;
      u.uTexel.value.set(1 / this.soft!.width, 1 / this.soft!.height);
      u.uRadius.value = this.soft!.height * 0.021;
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
    // Too small to be grain, and just enough to hide the steps between one shade and the next
    g.uGrain.value = this.graded ? 0.003 : GRAIN;
    this.draw(this.grade, this.graded);
    if (!this.graded || this.blind) return;
    const f = this.finish.uniforms;
    f.tMap.value = this.graded.texture;
    f.uFrom.value.set(this.graded.width, this.graded.height);
    f.uTime.value = time;
    this.draw(this.finish, null);
  }
}
