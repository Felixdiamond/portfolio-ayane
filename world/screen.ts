import { on, type Button } from "@/lib/bus";
import { clamp, lerp, ramp } from "./math";
import { drawText, textWidth } from "./font5x7";
import { makeCanvas, type Ctx } from "./canvas";
import { Descent } from "./descent";
import { WALLPAPERS, extractPalette, paletteLayout } from "./wallpaper";

export const COLS = 128;
export const ROWS = 64;

export type ProgramId =
  | "console"
  | "biometrics"
  | "dubber"
  | "gateway"
  | "chromaflow"
  | "phone"
  | "voices"
  | "off";

/**
 * Everything the display can show. Each program paints a 128x64 canvas:
 * colour is the block's colour, alpha is how far it stands up.
 */
export class Screen {
  readonly canvas = makeCanvas(COLS, ROWS);
  private ctx: Ctx;
  private program: ProgramId = "console";
  private since = 0;
  private time = 0;
  readonly game = new Descent();
  private language = 0;
  private languageAt = 0;
  private languagePinned = false;
  private provider = 0;
  private providerAt = -10;
  private wallpaper = 0;
  private wallpaperAt = 0;
  private image = makeCanvas(COLS, ROWS);
  private imageData: Uint8ClampedArray | null = null;
  private sorted: Uint8ClampedArray | null = null;
  private off: (() => void)[] = [];
  /** Pointer position in cells, or null when it is off the display. */
  pointer: { x: number; y: number } | null = null;
  onPalette?: (palette: string[]) => void;

  constructor() {
    this.ctx = this.canvas.getContext("2d", { willReadFrequently: true })!;
    this.off.push(
      on("press", (b) => this.program === "console" && this.game.press(b)),
      on("release", (b) => this.game.release(b)),
      on("language", (i) => {
        this.language = i;
        this.languageAt = this.time;
        this.languagePinned = true;
      }),
      on("provider", (i) => {
        this.provider = i;
        this.providerAt = this.time;
      }),
      on("wallpaper", (w) => this.setWallpaper(w))
    );
  }

  dispose() {
    this.off.forEach((f) => f());
  }

  get playing() {
    return this.game.playing;
  }

  show(id: ProgramId) {
    if (id === this.program) return;
    this.program = id;
    this.since = this.time;
    if (id === "chromaflow") {
      this.wallpaperAt = this.time;
      if (!this.imageData) this.setWallpaper(0);
    }
    if (id === "dubber") this.languagePinned = false;
    if (id === "gateway") this.providerAt = this.time;
  }

  private setWallpaper(w: number | ImageBitmap) {
    const ctx = this.image.getContext("2d", { willReadFrequently: true })!;
    ctx.clearRect(0, 0, COLS, ROWS);
    if (typeof w === "number") {
      this.wallpaper = w;
      WALLPAPERS[w].paint(ctx, COLS, ROWS);
    } else {
      const s = Math.max(COLS / w.width, ROWS / w.height);
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(w, (COLS - w.width * s) / 2, (ROWS - w.height * s) / 2, w.width * s, w.height * s);
    }
    this.imageData = ctx.getImageData(0, 0, COLS, ROWS).data;
    const palette = extractPalette(this.imageData, 6);
    this.sorted = paletteLayout(palette, COLS, ROWS);
    this.wallpaperAt = this.time;
    this.onPalette?.(palette.map((c) => c.hex));
  }

  /** Paint the current program and return its pixels. */
  tick(dt: number): Uint8ClampedArray {
    this.time += dt;
    const { ctx } = this;
    const t = this.time - this.since;
    ctx.clearRect(0, 0, COLS, ROWS);
    ctx.globalAlpha = 1;
    ctx.fillStyle = "#fff";

    switch (this.program) {
      case "console":
        this.game.tick(dt);
        this.game.paint(ctx);
        break;
      case "biometrics":
        this.biometrics(t);
        break;
      case "dubber":
        this.dubber(t);
        break;
      case "gateway":
        this.gateway();
        break;
      case "phone":
        this.phone(t);
        break;
      case "voices":
        this.voices(t);
        break;
      case "chromaflow":
        return this.chromaflow();
      case "off":
        this.powerOff(t);
        break;
    }
    return ctx.getImageData(0, 0, COLS, ROWS).data;
  }

  /* ---------- School Biometrics: a fingerprint, then a face, then a match ---------- */

  private biometrics(t: number) {
    const { ctx } = this;
    const cycle = t % 11;
    const img = ctx.createImageData(COLS, ROWS);
    const d = img.data;
    const finger = 1 - ramp(cycle, 5.2, 5.9) + ramp(cycle, 10.4, 11);
    const scan = clamp((cycle - 0.8) / 3.2) * 74 - 5;

    if (finger > 0.01) {
      const cx = 64;
      const cy = 31;
      for (let y = 0; y < ROWS; y++) {
        for (let x = 0; x < COLS; x++) {
          const dx = (x - cx) / 27;
          const dy = (y - cy) / 34;
          const edge = dx * dx + dy * dy;
          if (edge > 1) continue;
          // Ridge field: a tilted whorl, bent into a loop further down the finger
          const ux = x - cx + 2.5;
          const uy = (y - cy + 5) * (y > cy - 5 ? 0.74 : 1.05);
          const r = Math.hypot(ux * (1.12 - uy * 0.006), uy);
          const warp = Math.sin(ux * 0.13 + uy * 0.21) * 1.7 + Math.sin(uy * 0.33 - ux * 0.08) * 0.9;
          let ridge = Math.sin((r + warp) * 1.42 + Math.atan2(uy, ux) * 1);
          // A finger pressed harder has fatter ridges
          if (this.pointer) {
            const p = Math.hypot(x - this.pointer.x, y - this.pointer.y);
            ridge += clamp(1 - p / 16) * 0.9;
          }
          const lit = clamp(ridge * 2.2 + 0.25) * clamp((1 - edge) * 7);
          const seen = y < scan ? 1 : 0.34;
          const line = Math.abs(y - scan) < 1.2 ? 0.6 : 0;
          const o = (y * COLS + x) * 4;
          d[o] = d[o + 1] = d[o + 2] = 255;
          d[o + 3] = clamp(lit * seen + line) * finger * 255;
        }
      }
      ctx.putImageData(img, 0, 0);
      if (cycle > 0.8 && cycle < 4) {
        ctx.globalAlpha = finger;
        ctx.fillRect(28, scan, 72, 1);
      }
    }

    const face = ramp(cycle, 5.6, 6.3) * (1 - ramp(cycle, 10.2, 10.6));
    if (face > 0.01) {
      ctx.globalAlpha = face;
      ctx.strokeStyle = "#fff";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(64, 30, 17, 22, 0, 0, 7);
      ctx.stroke();
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(53, 23);
      ctx.quadraticCurveTo(57, 20.5, 60, 23);
      ctx.moveTo(68, 23);
      ctx.quadraticCurveTo(71, 20.5, 75, 23);
      ctx.moveTo(64, 26);
      ctx.lineTo(62.5, 34);
      ctx.lineTo(65.5, 34.5);
      ctx.moveTo(56, 41);
      ctx.quadraticCurveTo(64, 46, 72, 41);
      ctx.stroke();
      const blink = cycle % 2.6 > 2.45 ? 1 : 3;
      ctx.fillRect(55, 28 - blink / 2, 4, blink);
      ctx.fillRect(69, 28 - blink / 2, 4, blink);
      // Detector box, closing in
      const g = lerp(12, 0, ramp(cycle, 6, 7.2));
      for (const [x, y, sx, sy] of [[40 - g, 3 - g / 4, 1, 1], [88 + g, 3 - g / 4, -1, 1], [40 - g, 57 + g / 4, 1, -1], [88 + g, 57 + g / 4, -1, -1]]) {
        ctx.fillRect(Math.min(x, x + sx * 8), y, 8, 2);
        ctx.fillRect(x - (sx < 0 ? 2 : 0), Math.min(y, y + sy * 8), 2, 8);
      }
    }
    const matched = (cycle > 4.1 && cycle < 5.4) || (cycle > 7.6 && cycle < 10.2);
    if (matched) {
      ctx.globalAlpha = 1;
      const x = 104;
      for (let i = 0; i < 5; i++) ctx.fillRect(x + i, 30 + i, 3, 3);
      for (let i = 0; i < 9; i++) ctx.fillRect(x + 4 + i, 34 - i, 3, 3);
    }
  }

  /* ---------- VideoTranslator: the words change, the music does not ---------- */

  private dubber(t: number) {
    const { ctx } = this;
    if (!this.languagePinned && this.time - this.languageAt > 2.6) {
      this.language = (this.language + 1) % PHRASES.length;
      this.languageAt = this.time;
    }
    const age = this.time - this.languageAt;
    const phrase = PHRASES[this.language];
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    let size = 24;
    const setFont = () => (ctx.font = `800 ${size}px Archivo, "PingFang SC", "Hiragino Sans", "Apple SD Gothic Neo", "Noto Sans CJK SC", sans-serif`);
    setFont();
    while (ctx.measureText(phrase).width > 122 && size > 9) {
      size -= 1;
      setFont();
    }
    ctx.globalAlpha = ramp(age, 0, 0.35);
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, COLS * ramp(age, 0, 0.7), 34);
    ctx.clip();
    ctx.fillText(phrase, 64, 15);
    ctx.restore();

    // Voice stem: new shape per language, only while it is speaking
    const speak = ramp(age, 0.05, 0.4) * (1 - ramp(age, 1.9, 2.4));
    for (let i = 0; i < 32; i++) {
      const s = Math.abs(Math.sin(i * (0.7 + this.language * 0.37) + t * 7) * Math.sin(i * 0.31 + this.language * 2));
      const h = 1 + s * 8 * speak;
      ctx.globalAlpha = 0.85;
      ctx.fillRect(i * 4, 36 - h / 2, 2, h);
    }
    // Music stem: one unbroken line through every language
    for (let x = 0; x < COLS; x++) {
      const p = x * 0.09 + t * 2.2;
      const h = 5 + Math.sin(p) * 3.5 + Math.sin(p * 2.7) * 2.6 + Math.sin(p * 0.37) * 2.5;
      ctx.globalAlpha = 0.55 + 0.4 * clamp(h / 12);
      ctx.fillRect(x, 53 - h / 2, 1, Math.max(2, h));
    }
  }

  /* ---------- Free AI Gateway: one request in, a browser tab answers ---------- */

  private gateway() {
    const { ctx } = this;
    if (this.time - this.providerAt > 5) {
      this.provider = (this.provider + 1) % 3;
      this.providerAt = this.time;
    }
    const age = this.time - this.providerAt;
    for (let i = 0; i < 3; i++) {
      const active = i === this.provider;
      const lift = active ? ramp(age, 0.7, 1) : 0;
      const x = 3 + i * 42;
      const y = 3;
      ctx.globalAlpha = 0.2 + lift * 0.12;
      ctx.fillRect(x, y, 38, 40);
      ctx.globalAlpha = 0.38 + lift * 0.62;
      ctx.fillRect(x, y, 38, 6);
      ctx.clearRect(x + 2, y + 2, 2, 2);
      ctx.clearRect(x + 5, y + 2, 2, 2);
      ctx.clearRect(x + 8, y + 2, 2, 2);
      const label = ["GPT", "Gemini", "Grok"][i];
      ctx.globalAlpha = 0.42 + lift * 0.58;
      ctx.textAlign = "center";
      ctx.textBaseline = "alphabetic";
      ctx.font = `850 ${i === 1 ? 9.6 : 12}px Archivo, sans-serif`;
      ctx.fillText(label, x + 19, y + 18.5);
      if (active) {
        // Reply streams in, a few characters at a time
        const shown = Math.floor(clamp((age - 1.1) / 2.4) * 74);
        let left = shown;
        for (let row = 0; row < 4; row++) {
          const w = Math.min(left, [30, 26, 31, 14][row]);
          if (w > 0) ctx.fillRect(x + 4, y + 21 + row * 4.5, w, 2);
          left -= 30;
        }
      }
    }
    // The wire: request goes up into the tab, answer comes back down
    const tx = 22 + this.provider * 42;
    ctx.globalAlpha = 0.35;
    ctx.fillRect(4, 57, 120, 2);
    ctx.fillRect(tx - 1, 44, 2, 14);
    const go = clamp(age / 0.8);
    const back = clamp((age - 3.4) / 0.9);
    ctx.globalAlpha = 1;
    const packet = (p: number) => {
      const len = Math.abs(tx - 4) + 14;
      const d = p * len;
      const along = Math.abs(tx - 4);
      if (d < along) ctx.fillRect(4 + d - 2, 55, 6, 6);
      else ctx.fillRect(tx - 3, 57 - (d - along) - 2, 6, 6);
    };
    if (go < 1) packet(go);
    if (back > 0 && back < 1) packet(1 - back);
  }

  /* ---------- Chromaflow: a wallpaper sorts itself into its own palette ---------- */

  private chromaflow(): Uint8ClampedArray {
    if (!this.imageData || !this.sorted) this.setWallpaper(this.wallpaper);
    const age = (this.time - this.wallpaperAt) % 9;
    const out = new Uint8ClampedArray(COLS * ROWS * 4);
    const a = this.imageData!;
    const b = this.sorted!;
    for (let y = 0; y < ROWS; y++) {
      for (let x = 0; x < COLS; x++) {
        const o = (y * COLS + x) * 4;
        const wave = x / COLS * 0.9 + (y / ROWS) * 0.35;
        const k = clamp((age - 2.6 - wave) * 2.2) - clamp((age - 7.2 - wave) * 2.2);
        const src = k > 0.5 ? b : a;
        const lum = (src[o] * 0.3 + src[o + 1] * 0.59 + src[o + 2] * 0.11) / 255;
        const jump = 1 - Math.abs(k * 2 - 1);
        out[o] = src[o];
        out[o + 1] = src[o + 1];
        out[o + 2] = src[o + 2];
        out[o + 3] = clamp((src === a ? 0.2 + lum * 0.55 : 0.2 + b[o + 3] / 255 * 0.7) + jump * 0.5) * 255;
      }
    }
    return out;
  }

  /* ---------- DeepSeek on Android: tokens, one patient character at a time ---------- */

  private phone(t: number) {
    const { ctx } = this;
    // The phone, lying on its side
    ctx.globalAlpha = 0.55;
    ctx.beginPath();
    ctx.roundRect(1, 1, 126, 62, 8);
    ctx.fill();
    ctx.globalCompositeOperation = "destination-out";
    ctx.globalAlpha = 1;
    ctx.beginPath();
    ctx.roundRect(4, 4, 114, 56, 4);
    ctx.fill();
    ctx.globalCompositeOperation = "source-over";
    ctx.globalAlpha = 0.9;
    ctx.fillRect(121, 28, 2, 8);

    const cycle = t % 15;
    const lines = ["> WHY SO SLOW?", "4GB OF RAM AND A", "CHIP THAT HAD", "OTHER PLANS.", "STILL HERE THO."];
    let budget = Math.floor(clamp((cycle - 0.6) / 10) * 74);
    lines.forEach((line, i) => {
      const n = i === 0 ? line.length : clamp(budget, 0, line.length);
      if (i > 0) budget -= line.length;
      ctx.globalAlpha = i === 0 ? 0.55 : 1;
      drawText(ctx, line.slice(0, n), 9, 8 + i * 10);
      if (i > 0 && n > 0 && n < line.length && cycle % 0.6 < 0.4) ctx.fillRect(9 + n * 6, 8 + i * 10, 5, 7);
    });
  }

  /* ---------- Client voices: three people talking, quietly ---------- */

  private voices(t: number) {
    const { ctx } = this;
    for (let x = 0; x < COLS; x += 2) {
      const e = Math.exp(-Math.pow((x - 64) / 44, 2));
      const h = 2 + e * 24 * Math.abs(Math.sin(x * 0.17 + t * 1.6) * Math.cos(x * 0.053 - t * 0.9));
      ctx.globalAlpha = 0.4 + 0.6 * e;
      ctx.fillRect(x, 32 - h, 1, h * 2);
    }
  }

  /* ---------- The tube dies: frame collapses to a line, then a dot ---------- */

  private powerOff(t: number) {
    const { ctx } = this;
    const h = lerp(ROWS, 2, ramp(t, 0, 0.22));
    const w = lerp(COLS, 0, ramp(t, 0.3, 0.75));
    if (w < 1) return;
    ctx.fillRect(64 - w / 2, 32 - h / 2, w, h);
  }
}

/** "The music stays", in the eight languages the real pipeline ships with. */
export const PHRASES = [
  "The music stays",
  "La música se queda",
  "La musique reste",
  "音乐还在",
  "音楽はそのまま",
  "음악은 그대로",
  "Die Musik bleibt",
  "A música fica",
];
