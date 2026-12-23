import { clamp, ramp, smoother } from "./math";

/**
 * How the console arrives. Scrolling will take it apart from glass to copper,
 * so it goes together the other way: the circuit you just watched being drawn
 * gets its power, turns out to be a thing, and everything else closes over it.
 */
export const ARRIVAL = 3.8;
/** The moment the shell shuts. */
export const CLAP = 0.55;

/** Falling into place: slow to leave, quickest at the end, and then it simply stops. */
const drop = (t: number, from: number, to: number, power = 2.2) => 1 - Math.pow(clamp((t - from) / (to - from)), power);
const bump = (t: number, a: number, b: number, c: number, d: number) => ramp(t, a, b) * (1 - ramp(t, c, d));

/** t runs 0 to 1. Everything is 0 when it no longer has a say, except `dawn` and `lit`, which fade things up. */
export function arrival(t: number) {
  return {
    /** The camera, still where the loading screen was. */
    close: 1 - smoother(clamp((t - 0.17) / 0.66)),
    /** Down off the zenith, to look across the board while there is a board to look at. */
    pitch: bump(t, 0.03, 0.3, 0.32, 0.58),
    /** Copper glowing evenly, the way it was drawn, before the current starts to run in pulses. */
    charge: 1 - ramp(t, 0.1, 0.34),
    /** The surge: how far out it is, and how bright. */
    wave: Math.pow(clamp(t / 0.27), 1.5) * 9,
    surge: bump(t, 0, 0.03, 0.12, 0.27),
    /** Parts coming up out of the board, the nearest first. `far` is 0 to 1. */
    stand: (far: number) => {
      const k = clamp((t - 0.07 - far * 0.1) / 0.13) - 1;
      return t >= 1 ? 1 : clamp(1 + 2.4 * k * k * k + 1.4 * k * k, 0, 1.2);
    },
    /** Room for them to stand at full height. They duck before the lid comes down. */
    room: 1 - ramp(t, 0.31, CLAP - 0.13),
    /** Pixels, still loose. */
    swarm: 1 - ramp(t, 0.24, CLAP - 0.02),
    /** The black glass they settle on, 0 shut to 1 open. */
    plate: ramp(t, CLAP - 0.13, CLAP - 0.01),
    /** Distance left to travel, 1 to 0. */
    front: drop(t, 0.3, CLAP, 1.7),
    back: drop(t, 0.3, CLAP),
    glass: 1 - ramp(t, CLAP + 0.1, CLAP + 0.3),
    /** The name closes like the door it later opens as. */
    name: Math.pow(1 - clamp((t - 0.36) / (CLAP - 0.36)), 2),
    /** The room, and then the lamp inside the case. */
    dawn: ramp(t, 0.05, 0.4),
    lit: ramp(t, CLAP, CLAP + 0.18),
  };
}

export type Arrival = ReturnType<typeof arrival>;
