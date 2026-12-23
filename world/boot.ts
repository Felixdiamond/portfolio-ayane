import { LANE, PARTS, TRACE, KEEPOUT, routeBoard } from "./route";

/**
 * The loading screen, as data: the console's own circuit, seen from straight
 * above. The page draws it flat before any script has loaded; the world has
 * the same copper in the same places, and takes over from there.
 */

/** The empty footprint it all grows out of, dead centre on any screen. */
export const CENTRE = { x: PARTS.bridge[0], y: PARTS.bridge[1] };

/**
 * Screen pixels to one board unit. Close enough that the edges of the board
 * stay out of sight. Sent to the page as text, so it has to stand alone.
 */
export function bootScale(w: number, h: number) {
  return Math.max(h / 4.6, w / 9.2);
}

/** Real milestones: how far along the load is when each one starts. */
export const STEPS = [
  ["wake", 0],
  ["page", 0.2],
  ["type", 0.5],
  ["board", 0.54],
  ["shell", 0.62],
  ["light", 0.66],
  ["rehearse", 0.74],
  ["ready", 1],
] as const;

export type StepId = (typeof STEPS)[number][0];

/** Digits as an autorouter would draw them: 45 degree corners on a 2 by 4 grid. */
const DIGITS = [
  [[1, 0, 1.5, 0, 2, 0.5, 2, 3.5, 1.5, 4, 0.5, 4, 0, 3.5, 0, 0.5, 0.5, 0, 1, 0]],
  [[0.2, 4, 0.7, 4, 1.2, 3.5, 1.2, 0]],
  [[0, 3.5, 0.5, 4, 1.5, 4, 2, 3.5, 2, 2.4, 0, 0.4, 0, 0, 2, 0]],
  [[0, 3.5, 0.5, 4, 1.5, 4, 2, 3.5, 2, 2.6, 1.4, 2, 2, 1.4, 2, 0.5, 1.5, 0, 0.5, 0, 0, 0.5]],
  [[2, 0, 2, 4], [0, 4, 0, 2.1, 0.5, 1.6, 2, 1.6]],
  [[2, 4, 0, 4, 0, 2.4, 1.5, 2.4, 2, 1.9, 2, 0.5, 1.5, 0, 0.5, 0, 0, 0.5]],
  [[2, 3.5, 1.5, 4, 0.5, 4, 0, 3.5, 0, 0.5, 0.5, 0, 1.5, 0, 2, 0.5, 2, 1.8, 1.5, 2.3, 0, 2.3]],
  [[0, 4, 2, 4, 2, 3.2, 0.9, 2.1, 0.9, 0]],
  [[1, 2.1, 0.5, 2.1, 0, 2.6, 0, 3.5, 0.5, 4, 1.5, 4, 2, 3.5, 2, 2.6, 1.5, 2.1, 0.5, 2.1, 0, 1.6, 0, 0.5, 0.5, 0, 1.5, 0, 2, 0.5, 2, 1.6, 1.5, 2.1]],
  [[0, 0.5, 0.5, 0, 1.5, 0, 2, 0.5, 2, 3.5, 1.5, 4, 0.5, 4, 0, 3.5, 0, 2.2, 0.5, 1.7, 2, 1.7]],
];

/** Everything the inline script needs, as plain JSON. */
export const bootData = () => ({
  ...CENTRE,
  lane: LANE,
  trace: TRACE,
  steps: STEPS,
  digits: DIGITS,
  sites: KEEPOUT.slice(0, 6),
  // [lanes, bare, seed, x, y, x, y, ...] in thousandths
  buses: routeBoard().buses.map((b) => [b.lanes, Number(b.bare), Math.round(b.seed * 1000), ...b.path.flat().map((v) => Math.round(v * 1000))]),
});

export type BootData = ReturnType<typeof bootData>;
