import * as THREE from "three";
import { makeCanvas } from "./canvas";
import type { Layout } from "./protocol";

const fragment = /* glsl */ `
  uniform sampler2D uText;
  uniform sampler2D uRub;
  uniform vec4 uRect;     // engraving rectangle in px: x, y (from top), w, h
  uniform vec2 uSize;
  uniform vec2 uLamp;     // px
  uniform float uScroll;
  uniform float uDpr;

  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }
  float fbm(vec2 p) { float a = 0.0, s = 0.5; for (int i = 0; i < 5; i++) { a += noise(p) * s; p = p * 2.03 + 7.1; s *= 0.5; } return a; }

  float depth(vec2 px) {
    vec2 uv = (px - uRect.xy) / uRect.zw;
    if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) return 0.0;
    return texture2D(uText, vec2(uv.x, 1.0 - uv.y)).r;
  }

  void main() {
    vec2 px = vec2(gl_FragCoord.x, uSize.y * uDpr - gl_FragCoord.y) / uDpr;
    vec2 m = px + vec2(0.0, uScroll);

    // Brushed grain: long in x, tight in y
    float grain = noise(vec2(m.x * 0.012, m.y * 1.7)) * 0.6 + noise(vec2(m.x * 0.05, m.y * 3.3)) * 0.4;
    float scratch = smoothstep(0.985, 1.0, noise(vec2(m.x * 0.004 + m.y * 0.02, m.y * 0.9)));

    // Stamped letters: a blurred mask gives the wall its slope
    float e = 1.4;
    float d = depth(px);
    vec2 g = vec2(depth(px + vec2(e, 0.0)) - depth(px - vec2(e, 0.0)), depth(px + vec2(0.0, e)) - depth(px - vec2(0.0, e)));
    vec3 n = normalize(vec3(g.x * 2.4, g.y * 2.4 + (grain - 0.5) * 0.22, 1.0));

    vec3 lamp = vec3(uLamp - px, 190.0);
    float dist = length(lamp) / uSize.x;
    vec3 l = normalize(lamp);
    vec3 h = normalize(l + vec3(0.0, 0.0, 1.0));
    // Anisotropic: the highlight stretches across the grain
    float ax = dot(h, vec3(1.0, 0.0, 0.0)) / 0.24;
    float ay = dot(vec3(h.x, h.y + n.y * -0.9, h.z), vec3(0.0, 1.0, 0.0)) / 0.72;
    float spec = exp(-(ax * ax + ay * ay)) * (0.75 + grain * 0.5);
    float diff = max(dot(n, l), 0.0) / (1.0 + dist * dist * 5.0);
    float window = pow(max(0.0, 1.0 - abs((px.x / uSize.x) * 0.9 + (px.y / uSize.y) * 0.3 - 0.52 + (grain - 0.5) * 0.05) * 2.1), 2.0);

    // Tarnish, until you rub it off
    float rub = texture2D(uRub, vec2(px.x / uSize.x, 1.0 - px.y / uSize.y)).r;
    float t = smoothstep(0.34, 0.78, fbm(m * 0.0042) + 0.13) * (1.0 - rub * 0.95);
    // Keep it clean where there is copy to read
    t *= smoothstep(0.78, 0.45, px.y / uSize.y) * 0.8;
    vec3 bright = mix(vec3(0.84, 0.44, 0.27), vec3(0.98, 0.66, 0.47), grain);
    vec3 dull = mix(vec3(0.42, 0.17, 0.085), vec3(0.3, 0.12, 0.11), fbm(m * 0.012));
    vec3 base = mix(bright, dull, t * 0.72);

    float wall = clamp(length(g) * 1.6, 0.0, 1.0);
    float lit = dot(normalize(vec3(g, 0.35)), l);
    vec3 col = base * (0.58 + diff * 0.52 + window * 0.34);
    col += vec3(1.0, 0.74, 0.52) * spec * mix(0.34, 0.1, t);
    // Floor of the letters is dark, one wall catches the lamp
    col = mix(col, col * 0.2 + vec3(0.05, 0.014, 0.004), smoothstep(0.25, 0.85, d) * 0.88);
    col += vec3(1.0, 0.76, 0.52) * wall * clamp(lit, 0.0, 1.0) * 0.75;
    col *= 1.0 - wall * clamp(-lit, 0.0, 1.0) * 0.55;
    col += scratch * 0.05;
    float vig = smoothstep(1.25, 0.35, length((px / uSize - 0.5) * vec2(1.0, 0.9)));
    col *= 0.62 + 0.38 * vig;
    gl_FragColor = vec4(pow(pow(col, vec3(0.94)), vec3(2.2)) * 1.02, 1.0);
  }
`;

/**
 * Bottom of the stack: a sheet of copper with the heading stamped into it.
 * It lies just under the plated hole, but it is shaded in screen space, so
 * the stamping lines up with the real heading in the page.
 */
export class Metal {
  readonly mesh: THREE.Mesh;
  private rub = makeCanvas(320, 200);
  private rubTexture: THREE.CanvasTexture<OffscreenCanvas>;
  private textTexture: THREE.CanvasTexture<OffscreenCanvas> | null = null;
  private last: { x: number; y: number } | null = null;
  readonly uniforms = {
    uText: { value: null as THREE.Texture | null },
    uRub: { value: null as THREE.Texture | null },
    uRect: { value: new THREE.Vector4(0, 0, 1, 1) },
    uSize: { value: new THREE.Vector2(1, 1) },
    uLamp: { value: new THREE.Vector2(0, 0) },
    uScroll: { value: 0 },
    uDpr: { value: 1 },
  };

  constructor() {
    const ctx = this.rub.getContext("2d")!;
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, 320, 200);
    this.rubTexture = new THREE.CanvasTexture(this.rub);
    this.uniforms.uRub.value = this.rubTexture;
    this.uniforms.uText.value = new THREE.CanvasTexture(makeCanvas(2, 2));
    this.mesh = new THREE.Mesh(
      new THREE.CircleGeometry(1.1, 48),
      new THREE.ShaderMaterial({
        vertexShader: "void main() { gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
        fragmentShader: fragment,
        uniforms: this.uniforms,
      })
    );
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  /** Stamp the lines of the real heading, at exactly the size the page sets them. */
  engrave(box: Layout["heading"]) {
    this.box = box;
    if (!box.w) return;
    const pad = (this.pad = box.size * 0.12);
    const scale = Math.min(2, 2048 / (box.w + pad * 2));
    const c = makeCanvas((box.w + pad * 2) * scale, (box.h + pad * 2) * scale);
    const ctx = c.getContext("2d")!;
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.scale(scale, scale);
    ctx.font = `${box.weight} extra-condensed ${box.size}px ${box.family}`;
    ctx.fillStyle = "#fff";
    ctx.filter = `blur(${Math.max(0.8, box.size * 0.006)}px)`;
    for (const line of box.lines) {
      const m = ctx.measureText(line.text);
      const baseline = line.top + (line.h - (m.fontBoundingBoxAscent + m.fontBoundingBoxDescent)) / 2 + m.fontBoundingBoxAscent;
      ctx.save();
      ctx.translate(line.left + pad, baseline + pad);
      ctx.scale(line.w / m.width, 1);
      ctx.fillText(line.text, 0, 0);
      ctx.restore();
    }
    this.textTexture?.dispose();
    this.textTexture = new THREE.CanvasTexture(c);
    this.textTexture.generateMipmaps = false;
    this.textTexture.minFilter = THREE.LinearFilter;
    this.uniforms.uText.value = this.textTexture;
  }
  private pad = 0;
  private box: Layout["heading"] | null = null;

  update(scroll: number, w: number, h: number, dpr: number, lamp: { x: number; y: number }, visible: boolean) {
    this.mesh.visible = visible;
    if (!visible || !this.box) return;
    const top = this.box.top - scroll;
    this.uniforms.uRect.value.set(this.box.left - this.pad, top - this.pad, this.box.w + this.pad * 2, this.box.h + this.pad * 2);
    this.uniforms.uSize.value.set(w, h);
    this.uniforms.uDpr.value = dpr;
    this.uniforms.uScroll.value = -top;
    this.uniforms.uLamp.value.set(lamp.x, lamp.y);
  }

  polish(x: number, y: number) {
    const ctx = this.rub.getContext("2d")!;
    const px = x * 320;
    const py = y * 200;
    const from = this.last ?? { x: px, y: py };
    const g = ctx.createRadialGradient(px, py, 0, px, py, 26);
    g.addColorStop(0, "rgba(255,255,255,0.3)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g;
    const steps = Math.min(8, Math.ceil(Math.hypot(px - from.x, py - from.y) / 8));
    for (let i = 0; i <= steps; i++) {
      ctx.save();
      ctx.translate(((from.x - px) * i) / Math.max(1, steps), ((from.y - py) * i) / Math.max(1, steps));
      ctx.fillRect(px - 26, py - 26, 52, 52);
      ctx.restore();
    }
    this.last = { x: px, y: py };
    this.rubTexture.needsUpdate = true;
  }
}
