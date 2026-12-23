import type { PartId } from "@/lib/bus";
import { rng } from "./math";

/**
 * The circuit, worked out with nothing but arithmetic and a seed. The world
 * builds the board from it, and the loading screen draws it flat long before
 * there is a world, so the two are the same circuit down to the last bend.
 */
export const BOARD_W = 11.8;
export const BOARD_H = 5.4;
/** The plated hole the camera falls through at the end of the tour. */
export const VIA = { x: 5.15, y: -1.95, r: 0.36 };

export type V2 = [number, number];
/** A bundle of parallel traces. */
export type Bus = { path: V2[]; lanes: number; seed: number; bare: boolean };
export const LANE = 0.072;
export const TRACE = 0.031;
const TRIES = 520;

/** What is printed on the board. Traces keep out from under it. */
export const LABELS = [
  { text: "U1 ESP32-S3", x: -4.55, y: -0.86, size: 0.15 },
  { text: "U2 TINY ML", x: -2.65, y: -0.66, size: 0.15 },
  { text: "U3 PLANT LINK", x: -0.8, y: -0.5, size: 0.15 },
  { text: "U4 PAD BRIDGE", x: 1.05, y: -0.72, size: 0.15 },
  { text: "U5 COIL GUN", x: 2.85, y: -1.16, size: 0.15 },
  { text: "U6 1-BIT CPU", x: 4.55, y: -0.72, size: 0.15 },
  { text: "AYANE-01", x: -3.4, y: -2.25, size: 0.3 },
  { text: "FELIX DAWODU  LAGOS", x: 0.2, y: -2.27, size: 0.15 },
  { text: "GND", x: 4.35, y: -2.1, size: 0.15 },
];

/** Where each part stands. The tour runs left to right. */
export const PARTS: Record<PartId, V2> = {
  deck: [-4.55, 0.35],
  fan: [-2.65, 0.3],
  plant: [-0.8, 0.35],
  bridge: [1.05, 0.35],
  coil: [2.85, 0.3],
  adder: [4.55, 0.35],
};

export const KEEPOUT: [number, number, number, number][] = [
  [-4.55, 0.35, 1.35, 1.95],
  [-2.65, 0.3, 1.45, 1.3],
  [-0.8, 0.35, 1.0, 1.0],
  [1.05, 0.35, 1.5, 1.5],
  [2.85, 0.3, 1.0, 2.5],
  [4.55, 0.35, 1.5, 1.7],
  [VIA.x, VIA.y, 1.0, 1.0],
  [-5.2, 2.05, 0.8, 0.8],
  [5.2, 2.05, 0.8, 0.8],
  [-5.2, -2.0, 0.8, 0.8],
];

/**
 * Offset a polyline sideways, mitring the corners, so a bus bends like a bus.
 * Sent to the page as text for the loading screen, so it has to stand alone.
 */
export function offset(path: V2[], d: number): V2[] {
  return path.map((p, i) => {
    const a = path[Math.max(0, i - 1)];
    const b = path[Math.min(path.length - 1, i + 1)];
    const inX = i ? p[0] - a[0] : b[0] - p[0];
    const inY = i ? p[1] - a[1] : b[1] - p[1];
    const outX = i < path.length - 1 ? b[0] - p[0] : inX;
    const outY = i < path.length - 1 ? b[1] - p[1] : inY;
    const l1 = Math.hypot(inX, inY) || 1;
    const l2 = Math.hypot(outX, outY) || 1;
    const n1: V2 = [-inY / l1, inX / l1];
    const n2: V2 = [-outY / l2, outX / l2];
    // Clamped, so a hairpin turn cannot throw a spike across the board
    const k = Math.max(0.55, 1 + n1[0] * n2[0] + n1[1] * n2[1]);
    return [p[0] + ((n1[0] + n2[0]) * d) / k, p[1] + ((n1[1] + n2[1]) * d) / k];
  });
}

/** Every lane of a bus, side by side. */
export const lanesOf = (b: Bus) => Array.from({ length: b.lanes }, (_, l) => offset(b.path, (l - (b.lanes - 1) / 2) * LANE));

/** Random-walk autorouter: 45 degree bends, real clearance, ends in vias. */
export function routeBoard() {
  const random = rng(20);
  const cell = 0.05;
  const gw = Math.ceil(BOARD_W / cell);
  const gh = Math.ceil(BOARD_H / cell);
  const taken = new Uint8Array(gw * gh);
  const at = (x: number, y: number) => {
    const i = Math.floor((x + BOARD_W / 2) / cell);
    const j = Math.floor((y + BOARD_H / 2) / cell);
    return i < 3 || j < 3 || i >= gw - 3 || j >= gh - 3 ? -1 : j * gw + i;
  };
  for (const [x, y, w, h] of KEEPOUT) {
    for (let u = x - w / 2; u <= x + w / 2; u += cell) {
      for (let v = y - h / 2; v <= y + h / 2; v += cell) {
        const i = at(u, v);
        if (i >= 0) taken[i] = 1;
      }
    }
  }
  const free = (x: number, y: number, r: number, own: Set<number>) => {
    for (let u = -r; u <= r + 1e-6; u += cell) {
      for (let v = -r; v <= r + 1e-6; v += cell) {
        const i = at(x + u, y + v);
        if (i < 0 || (taken[i] && !own.has(i))) return false;
      }
    }
    return true;
  };

  const buses: Bus[] = [];
  const spots: V2[] = [];
  for (let n = 0; n < TRIES; n++) {
    const lanes = random() < 0.35 ? 1 : 2 + Math.floor(random() * 5);
    const reach = (lanes * LANE) / 2 + 0.045;
    let x = (random() - 0.5) * BOARD_W;
    let y = (random() - 0.5) * BOARD_H;
    // Most buses leave from a part
    if (random() < 0.6) {
      const k = KEEPOUT[Math.floor(random() * 6)];
      const side = random() < 0.5 ? -1 : 1;
      if (random() < 0.5) {
        x = k[0] + side * (k[2] / 2 + reach + 0.05);
        y = k[1] + (random() - 0.5) * k[3] * 0.7;
      } else {
        x = k[0] + (random() - 0.5) * k[2] * 0.7;
        y = k[1] + side * (k[3] / 2 + reach + 0.05);
      }
    }
    let dir = Math.floor(random() * 8);
    let heading = dir;
    const own = new Set<number>();
    if (!free(x, y, reach, own)) continue;
    const path: V2[] = [[x, y]];
    const cells: number[] = [];
    let total = 0;
    for (let seg = 0; seg < 9; seg++) {
      const want = 0.35 + random() * 1.9;
      const a = (dir * Math.PI) / 4;
      let went = 0;
      while (went < want) {
        const nx = x + Math.cos(a) * cell;
        const ny = y + Math.sin(a) * cell;
        if (!free(nx, ny, reach, own)) break;
        x = nx;
        y = ny;
        went += cell;
        for (let u = -reach; u <= reach; u += cell) {
          for (let v = -reach; v <= reach; v += cell) {
            const i = at(x + u, y + v);
            if (i >= 0) {
              own.add(i);
              cells.push(i);
            }
          }
        }
      }
      if (went > lanes * LANE * 0.6 + 0.08) {
        path.push([x, y]);
        total += went;
        heading = dir;
      } else if (went > 0) [x, y] = path[path.length - 1];
      // Only ever 45 degrees off the last real segment: hairpins do not exist on a board
      dir = (heading + (random() < 0.5 ? 1 : 7)) % 8;
    }
    if (path.length < 2 || total < 0.7) continue;
    for (const i of cells) taken[i] = 1;
    // Some copper is left bare; the rest runs under the mask
    buses.push({ path, lanes, seed: random(), bare: random() < 0.5 });
  }
  // Leftover room is where the small parts go, but not on top of the print
  for (const l of LABELS) {
    const half = l.text.length * l.size * 0.31;
    for (let u = -half; u <= half; u += cell) for (let v = -l.size * 0.6; v <= l.size * 0.6; v += cell) {
      const i = at(l.x + u, l.y + v);
      if (i >= 0) taken[i] = 1;
    }
  }
  for (let n = 0; n < 900 && spots.length < 120; n++) {
    const x = (random() - 0.5) * (BOARD_W - 0.6);
    const y = (random() - 0.5) * (BOARD_H - 0.6);
    if (!free(x, y, 0.13, new Set())) continue;
    spots.push([x, y]);
    for (let u = -0.2; u <= 0.2; u += cell) {
      for (let v = -0.2; v <= 0.2; v += cell) {
        const i = at(x + u, y + v);
        if (i >= 0) taken[i] = 1;
      }
    }
  }
  threads(buses, spots);
  return { buses, spots };
}

/**
 * The fine signals. Everything sits on one shared pitch, runs straight until
 * something is in the way, then slips past it at 45 degrees. Neighbours end
 * up hugging each other for no better reason than that there is room.
 */
function threads(buses: Bus[], spots: V2[]) {
  const random = rng(41);
  const nx = Math.floor((BOARD_W - 0.24) / LANE);
  const ny = Math.floor((BOARD_H - 0.24) / LANE);
  const px = (i: number) => (i - (nx - 1) / 2) * LANE;
  const py = (j: number) => (j - (ny - 1) / 2) * LANE;
  const taken = new Uint8Array(nx * ny);
  const block = (x: number, y: number, w: number, h: number) => {
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) if (Math.abs(px(i) - x) < w / 2 && Math.abs(py(j) - y) < h / 2) taken[j * nx + i] = 1;
  };
  for (const [x, y, w, h] of KEEPOUT) block(x, y, w + 0.05, h + 0.05);
  for (const [x, y] of spots) block(x, y, 0.38, 0.34);
  for (const l of LABELS) block(l.x, l.y, l.text.length * l.size * 0.62 + 0.08, l.size + 0.07);
  for (const lane of buses.flatMap(lanesOf)) {
    for (let k = 1; k < lane.length; k++) {
      const [a, b] = [lane[k - 1], lane[k]];
      const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.03);
      for (let m = 0; m <= n; m++) block(a[0] + ((b[0] - a[0]) * m) / n, a[1] + ((b[1] - a[1]) * m) / n, 0.125, 0.125);
    }
  }
  // The laminate has round corners
  const r = 1.1;
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const cx = Math.abs(px(i)) - (BOARD_W / 2 - r);
    const cy = Math.abs(py(j)) - (BOARD_H / 2 - r);
    if (cx > 0 && cy > 0 && Math.hypot(cx, cy) > r - 0.12) taken[j * nx + i] = 1;
  }

  const DX = [1, 1, 0, -1, -1, -1, 0, 1];
  const DY = [0, 1, 1, 1, 0, -1, -1, -1];
  const open = (i: number, j: number) => i >= 0 && j >= 0 && i < nx && j < ny && !taken[j * nx + i];
  /** A diagonal also needs both squares it squeezes between, or it would cross somebody. */
  const can = (i: number, j: number, d: number) => open(i + DX[d], j + DY[d]) && (d % 2 === 0 || (open(i + DX[d], j) && open(i, j + DY[d])));
  /** Lay one trace from here, if it gets far enough to be worth laying. */
  const lay = (i: number, j: number, d: number, least: number, most: number) => {
    if (!open(i, j)) return;
    const path: V2[] = [[px(i), py(j)]];
    const mine = [j * nx + i];
    taken[mine[0]] = 1;
    let straight = 0;
    while (mine.length < most) {
      const lean = random() < 0.5 ? 1 : 7;
      const bored = straight > 4 && random() < 0.1;
      const next = [bored ? (d + lean) % 8 : d, d, (d + lean) % 8, (d + 8 - lean) % 8].find((t) => can(i, j, t));
      if (next === undefined) break;
      if (next !== d && straight) path.push([px(i), py(j)]);
      if (next !== d) straight = 0;
      d = next;
      i += DX[d];
      j += DY[d];
      straight++;
      mine.push(j * nx + i);
      taken[j * nx + i] = 1;
    }
    if (mine.length < least) return mine.forEach((c) => (taken[c] = 0));
    path.push([px(i), py(j)]);
    buses.push({ path, lanes: 1, seed: random(), bare: random() < 0.34 });
  };

  /* Every other pin of every part goes somewhere */
  for (const [x, y, w, h] of KEEPOUT.slice(0, 6)) {
    const near = (v: number, n: number) => Math.round(v / LANE + (n - 1) / 2);
    for (let o = -w / 2 + 0.1; o < w / 2 - 0.05; o += LANE * 2) for (const s of [1, -1]) lay(near(x + o, nx), near(y + s * (h / 2 + 0.07), ny), s > 0 ? 2 : 6, 7, 16 + random() * 50);
    for (let o = -h / 2 + 0.1; o < h / 2 - 0.05; o += LANE * 2) for (const s of [1, -1]) lay(near(x + s * (w / 2 + 0.07), nx), near(y + o, ny), s > 0 ? 0 : 4, 7, 16 + random() * 50);
  }
  /* Then long runs while there is room for them, and shorter ones after */
  const cells = Array.from({ length: nx * ny }, (_, n) => n);
  for (let n = cells.length - 1; n > 0; n--) {
    const m = Math.floor(random() * (n + 1));
    [cells[n], cells[m]] = [cells[m], cells[n]];
  }
  for (const least of [34, 22, 14, 9]) for (const c of cells) lay(c % nx, Math.floor(c / nx), Math.floor(random() * 8), least, least * 2.4);
}
