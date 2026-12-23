import * as THREE from "three";
import { clamp } from "./math";

/**
 * Clay. Things made for hands have no flat sides, so they are described as
 * distances to a surface, melted together, and skinned once at load.
 */
export type Field = (x: number, y: number, z: number) => number;
type V3 = [number, number, number];

/** Union and intersection that leave a fillet of about `k` where two shapes meet. */
export const melt = (a: number, b: number, k: number) => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
};
export const trim = (a: number, b: number, k: number) => -melt(-a, -b, k);

export const slab = (x: number, y: number, z: number, w: number, h: number, d: number, r: number) => {
  const a = Math.abs(x) - w + r;
  const b = Math.abs(y) - h + r;
  const c = Math.abs(z) - d + r;
  return Math.hypot(Math.max(a, 0), Math.max(b, 0), Math.max(c, 0)) + Math.min(Math.max(a, b, c), 0) - r;
};
export const egg = (x: number, y: number, z: number, a: number, b: number, c: number) => {
  const k0 = Math.hypot(x / a, y / b, z / c);
  const k1 = Math.hypot(x / (a * a), y / (b * b), z / (c * c));
  return k1 < 1e-6 ? -Math.min(a, b, c) : (k0 * (k0 - 1)) / k1;
};
/** A limb: from one point to another, changing thickness on the way. */
export const limb = (x: number, y: number, z: number, a: V3, b: V3, ra: number, rb: number) => {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const dz = b[2] - a[2];
  const t = clamp(((x - a[0]) * dx + (y - a[1]) * dy + (z - a[2]) * dz) / (dx * dx + dy * dy + dz * dz));
  return Math.hypot(x - a[0] - dx * t, y - a[1] - dy * t, z - a[2] - dz * t) - (ra + (rb - ra) * t);
};

/** A slab whose plan is any shape at all: `edge` is the distance to its outline. */
export const pillow = (edge: number, z: number, h: number, r: number) => {
  const c = Math.abs(z) - h + r;
  return Math.hypot(Math.max(edge + r, 0), Math.max(c, 0)) + Math.min(Math.max(edge + r, c), 0) - r;
};

/**
 * Distance to a symmetrical outline, from half of its points, top middle to bottom middle.
 * Worked out once on a grid and read back through a smooth spline, or every
 * corner of the polygon underneath would show up in the highlights.
 */
export function outline(half: [number, number][], cell = 0.03) {
  const right = half.map(([x, y]) => new THREE.Vector3(x, y, 0));
  const left = right.slice(1, -1).reverse().map((p) => new THREE.Vector3(-p.x, p.y, 0));
  const line = new THREE.CatmullRomCurve3([...right, ...left], true, "centripetal").getPoints(150);
  const box = new THREE.Box3().setFromPoints(line).expandByScalar(cell * 9);
  const nx = Math.ceil((box.max.x - box.min.x) / cell) + 1;
  const ny = Math.ceil((box.max.y - box.min.y) / cell) + 1;
  const grid = new Float32Array(nx * ny);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const x = box.min.x + i * cell;
    const y = box.min.y + j * cell;
    let near = Infinity;
    let inside = false;
    for (let k = 0; k < line.length - 1; k++) {
      const a = line[k];
      const b = line[k + 1];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const t = clamp(((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy || 1));
      near = Math.min(near, (x - a.x - dx * t) ** 2 + (y - a.y - dy * t) ** 2);
      if (a.y > y !== b.y > y && x < a.x + ((y - a.y) / dy) * dx) inside = !inside;
    }
    grid[j * nx + i] = Math.sqrt(near) * (inside ? -1 : 1);
  }
  // Called a few hundred thousand times, so nothing in here may allocate
  return (x: number, y: number) => {
    const u = clamp((x - box.min.x) / cell, 1, nx - 2);
    const v = clamp((y - box.min.y) / cell, 1, ny - 2);
    const i = Math.round(u);
    const j = Math.round(v);
    const f = u - i;
    const g = v - j;
    const a = 0.5 * (0.5 - f) * (0.5 - f);
    const b = 0.75 - f * f;
    const c = 0.5 * (0.5 + f) * (0.5 + f);
    const m = j * nx + i;
    const row = (o: number) => a * grid[o - 1] + b * grid[o] + c * grid[o + 1];
    return 0.5 * (0.5 - g) * (0.5 - g) * row(m - nx) + (0.75 - g * g) * row(m) + 0.5 * (0.5 + g) * (0.5 + g) * row(m + nx);
  };
}

/** Skin a field with surface nets: one vertex per cell the surface passes through, pulled onto it. */
export function sculpt(f: Field, min: V3, max: V3, cell: number) {
  const nx = Math.ceil((max[0] - min[0]) / cell) + 1;
  const ny = Math.ceil((max[1] - min[1]) / cell) + 1;
  const nz = Math.ceil((max[2] - min[2]) / cell) + 1;
  const v = new Float32Array(nx * ny * nz);
  const at = (i: number, j: number, k: number) => (k * ny + j) * nx + i;
  /* Most of the box is nowhere near the surface. Ask once per block, and only look closer where it matters */
  const B = 4;
  for (let k = 0; k < nz; k += B) for (let j = 0; j < ny; j += B) for (let i = 0; i < nx; i += B) {
    const m = (B - 1) / 2;
    const d = f(min[0] + (i + m) * cell, min[1] + (j + m) * cell, min[2] + (k + m) * cell);
    const far = Math.abs(d) > cell * B * 1.05;
    for (let c = k; c < Math.min(nz, k + B); c++) for (let b = j; b < Math.min(ny, j + B); b++) for (let a = i; a < Math.min(nx, i + B); a++) {
      v[at(a, b, c)] = far ? d : f(min[0] + a * cell, min[1] + b * cell, min[2] + c * cell);
    }
  }
  const pos: number[] = [];
  const nor: number[] = [];
  const index: number[] = [];
  const id = new Int32Array(nx * ny * nz).fill(-1);
  const corner = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]];
  const edges = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  const e = cell * 0.35;
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    let x = 0;
    let y = 0;
    let z = 0;
    let n = 0;
    for (const [p, q] of edges) {
      const a = corner[p];
      const b = corner[q];
      const u = v[at(i + a[0], j + a[1], k + a[2])];
      const w = v[at(i + b[0], j + b[1], k + b[2])];
      if (u < 0 === w < 0) continue;
      const t = u / (u - w);
      x += a[0] + (b[0] - a[0]) * t;
      y += a[1] + (b[1] - a[1]) * t;
      z += a[2] + (b[2] - a[2]) * t;
      n++;
    }
    if (!n) continue;
    let px = min[0] + (i + x / n) * cell;
    let py = min[1] + (j + y / n) * cell;
    let pz = min[2] + (k + z / n) * cell;
    // Four samples at the corners of a tetrahedron give the slope, and their average the distance
    const a = f(px + e, py - e, pz - e);
    const b = f(px - e, py - e, pz + e);
    const c = f(px - e, py + e, pz - e);
    const d = f(px + e, py + e, pz + e);
    let gx = a - b - c + d;
    let gy = c - a - b + d;
    let gz = b - a - c + d;
    const l = Math.hypot(gx, gy, gz) || 1;
    gx /= l;
    gy /= l;
    gz /= l;
    const off = clamp((a + b + c + d) / 4, -cell / 2, cell / 2);
    px -= gx * off;
    py -= gy * off;
    pz -= gz * off;
    id[at(i, j, k)] = pos.length / 3;
    pos.push(px, py, pz);
    nor.push(gx, gy, gz);
  }
  /* Every grid edge that crosses the surface is shared by four cells: that is a quad */
  const quad = (a: number, b: number, c: number, d: number, flip: boolean) => (flip ? index.push(a, c, b, a, d, c) : index.push(a, b, c, a, c, d));
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const here = v[at(i, j, k)] < 0;
    if (here !== v[at(i + 1, j, k)] < 0) quad(id[at(i, j - 1, k - 1)], id[at(i, j, k - 1)], id[at(i, j, k)], id[at(i, j - 1, k)], !here);
    if (here !== v[at(i, j + 1, k)] < 0) quad(id[at(i - 1, j, k - 1)], id[at(i - 1, j, k)], id[at(i, j, k)], id[at(i, j, k - 1)], !here);
    if (here !== v[at(i, j, k + 1)] < 0) quad(id[at(i - 1, j - 1, k)], id[at(i, j - 1, k)], id[at(i, j, k)], id[at(i - 1, j, k)], !here);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  g.setIndex(index);
  return g;
}
