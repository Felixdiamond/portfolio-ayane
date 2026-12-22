import type { Ctx } from "./canvas";
import { rng } from "./math";

type Rgb = [number, number, number];
export type Swatch = { rgb: Rgb; hex: string; share: number };

type Paint = (ctx: Ctx, w: number, h: number) => void;

const sky = (ctx: Ctx, w: number, h: number, stops: string[]) => {
  const g = ctx.createLinearGradient(0, 0, 0, h);
  stops.forEach((c, i) => g.addColorStop(i / (stops.length - 1), c));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
};

const ridge = (ctx: Ctx, w: number, h: number, base: number, amp: number, seed: number, color: string) => {
  const r = rng(seed);
  const a = r() * 6;
  const b = r() * 6;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(0, h);
  for (let x = 0; x <= w; x++) {
    const u = x / w;
    ctx.lineTo(x, h * base - (Math.sin(u * 5 + a) * 0.6 + Math.sin(u * 13 + b) * 0.3 + Math.sin(u * 29 + a) * 0.1) * h * amp);
  }
  ctx.lineTo(w, h);
  ctx.fill();
};

/** Painted in code: the site ships no wallpaper files. */
export const WALLPAPERS: { name: string; paint: Paint }[] = [
  {
    name: "Blossom",
    paint(ctx, w, h) {
      sky(ctx, w, h, ["#2b1c4f", "#8b3f7d", "#f08aa6", "#ffd9c7"]);
      ctx.fillStyle = "#fff3df";
      ctx.beginPath();
      ctx.arc(w * 0.72, h * 0.34, h * 0.17, 0, 7);
      ctx.fill();
      ridge(ctx, w, h, 0.78, 0.12, 3, "#5a2c66");
      ridge(ctx, w, h, 0.92, 0.1, 8, "#23153d");
      const r = rng(4);
      for (let i = 0; i < 70; i++) {
        ctx.fillStyle = r() > 0.4 ? "#ffb3c9" : "#ff6f96";
        ctx.fillRect(r() * w * 0.55, r() * h * 0.55, 1 + r() * 2.4, 1 + r() * 2);
      }
    },
  },
  {
    name: "Harmattan",
    paint(ctx, w, h) {
      sky(ctx, w, h, ["#7fb6c4", "#e8d3a8", "#f0a95c", "#d9683a"]);
      ctx.fillStyle = "#fff1cf";
      ctx.beginPath();
      ctx.arc(w * 0.3, h * 0.46, h * 0.13, 0, 7);
      ctx.fill();
      ridge(ctx, w, h, 0.72, 0.08, 11, "#b8542f");
      ridge(ctx, w, h, 0.85, 0.1, 21, "#74301f");
      ridge(ctx, w, h, 0.97, 0.07, 5, "#2d1713");
    },
  },
  {
    name: "Lagoon",
    paint(ctx, w, h) {
      sky(ctx, w, h, ["#052b3c", "#0c6b74", "#38b89a", "#c9f0c4"]);
      for (let y = Math.floor(h * 0.6); y < h; y += 2) {
        ctx.fillStyle = y % 4 ? "#0a4f63" : "#1f9a93";
        ctx.fillRect(0, y, w, 2);
      }
      ridge(ctx, w, h, 0.62, 0.16, 14, "#0a3a44");
      ctx.fillStyle = "#ffe27a";
      const r = rng(7);
      for (let i = 0; i < 26; i++) ctx.fillRect(r() * w, h * (0.52 + r() * 0.12), 1.5, 1.5);
    },
  },
];

const hex = (c: Rgb) => "#" + c.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");

/** k-means over the wallpaper's own pixels: the same job Chromaflow does on the desktop. */
export function extractPalette(data: Uint8ClampedArray, k: number): Swatch[] {
  const px: Rgb[] = [];
  for (let i = 0; i < data.length; i += 8) px.push([data[i], data[i + 1], data[i + 2]]);
  const dist = (a: Rgb, b: Rgb) => (a[0] - b[0]) ** 2 * 0.6 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2 * 0.7;

  // Seed far apart, so small bright details survive next to big flat areas
  const centers: Rgb[] = [px[Math.floor(px.length / 2)]];
  while (centers.length < k) {
    let best = px[0];
    let far = -1;
    for (const p of px) {
      const d = Math.min(...centers.map((c) => dist(p, c)));
      if (d > far) {
        far = d;
        best = p;
      }
    }
    centers.push([...best]);
  }
  const counts = new Array<number>(k).fill(0);
  for (let step = 0; step < 9; step++) {
    const sums = centers.map(() => [0, 0, 0]);
    counts.fill(0);
    for (const p of px) {
      let j = 0;
      for (let c = 1; c < k; c++) if (dist(p, centers[c]) < dist(p, centers[j])) j = c;
      counts[j]++;
      sums[j][0] += p[0];
      sums[j][1] += p[1];
      sums[j][2] += p[2];
    }
    centers.forEach((c, j) => {
      if (counts[j]) for (let n = 0; n < 3; n++) c[n] = sums[j][n] / counts[j];
    });
  }
  const lum = (c: Rgb) => c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11;
  return centers
    .map((rgb, j) => ({ rgb, hex: hex(rgb), share: counts[j] / px.length }))
    .sort((a, b) => lum(a.rgb) - lum(b.rgb));
}

/** The same pixels, filed by colour: one column per swatch, as tall as its share. */
export function paletteLayout(palette: Swatch[], w: number, h: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(w * h * 4);
  const n = palette.length;
  const top = Math.max(...palette.map((p) => p.share));
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = Math.min(n - 1, Math.floor((x / w) * n));
      const s = palette[i];
      const tall = 0.3 + 0.7 * (s.share / top);
      const o = (y * w + x) * 4;
      const inGap = (x / w) * n - i < 0.06;
      out[o] = s.rgb[0];
      out[o + 1] = s.rgb[1];
      out[o + 2] = s.rgb[2];
      out[o + 3] = inGap ? 0 : 1 - y / h < tall ? 235 : 40;
    }
  }
  return out;
}
