import type { ProgramId } from "./screen";
import { PARTS, VIA } from "./route";

type V3 = [number, number, number];

/**
 * The whole film, one row per beat. Scrolling only ever interpolates
 * between neighbouring rows, which is why there are no cuts.
 */
export type Stop = {
  /** Camera, target and up vector, in the console's own units (1 = 1cm). */
  cam: V3;
  look: V3;
  up?: V3;
  fov?: number;
  /** Slide the subject across the frame to make room for text, in viewport fractions. */
  shift?: [number, number];
  /**
   * The squarest window this framing was made for. In anything squarer the
   * camera backs off, so the subject keeps out of the text beside it.
   */
  fits?: number;
  /** Same, for tall screens. */
  tall?: { shift?: [number, number]; back?: number };
  /** Rotation of the console itself. */
  turn?: V3;
  /** 0 assembled, 1 every layer apart. */
  explode?: number;
  /** 0 intact glass, 1 all of it past the camera. */
  shatter?: number;
  /** Pixels: how tall they stand, how much they glow, how far they have scattered. */
  lift?: number;
  glow?: number;
  open?: number;
  pixels?: number;
  shell?: number;
  board?: number;
  /** Strength of the low sun over the board. */
  sun?: number;
  metal?: number;
  /** Temperature, 0 cold glass to 1 molten copper. Lamps, blocks and dust all take their colour from it. */
  heat?: number;
  /** Smoke lit from behind the subject. */
  halo?: number;
  /** Depth of field: 0 sharp everywhere, 1 only the subject. */
  dof?: number;
  program: ProgramId;
  /** Sky, top and bottom. */
  sky: [string, string];
  /** Text colour for this beat, and for the menu where the scene behind it differs. */
  ink: "dark" | "light";
  menu?: "dark" | "light";
  /** Colour of resting and raised blocks. */
  off?: string;
  on?: string;
  /** 1 = blocks take the colour the program painted. */
  tint?: number;
};

/** The display slides forward when the console opens; frame it where it ends up. */
export const PANEL_Z = 1.4;

const field = (program: ProgramId, sky: [string, string], cam: V3, look: V3, more: Partial<Stop> = {}): Stop => ({
  cam: [cam[0], cam[1], cam[2] + PANEL_Z],
  look: [look[0], look[1], look[2] + PANEL_Z],
  fov: 34,
  shift: [0.17, 0],
  tall: { shift: [0, 0.2], back: 1.75 },
  fits: 1.78,
  explode: 1,
  shatter: 1,
  lift: 0.34,
  glow: 0,
  shell: 0,
  board: 0,
  dof: 0.75,
  halo: 0.8,
  program,
  sky,
  ink: "light",
  ...more,
});

/** Low over the board, a little left of the part, looking past it to the horizon. */
const over = (at: [number, number], cam: V3, look: V3, more: Partial<Stop> = {}): Stop => ({
  cam: [at[0] + cam[0], at[1] + cam[1], -0.75 + cam[2]],
  look: [at[0] + look[0], at[1] + look[1], -0.75 + look[2]],
  up: [0, 0, 1],
  fov: 32,
  shift: [0.17, -0.11],
  tall: { shift: [0, -0.2], back: 1.6 },
  explode: 0,
  shatter: 1,
  shell: 0,
  pixels: 0,
  board: 1,
  sun: 1,
  dof: 0.5,
  program: "off",
  heat: 0.95,
  halo: 0.45,
  sky: ["#0c0f14", "#843614"],
  ink: "light",
  ...more,
});

export const STOPS: Record<string, Stop> = {
  hero: {
    cam: [0, 0, 26.5], look: [0, 0, 0], fov: 30, shift: [0, 0.005], tall: { shift: [0, 0.155], back: 1.62 },
    turn: [-0.2, -0.32, 0.05], lift: 0.02, glow: 1, board: 1, halo: 1, heat: 0, program: "console",
    sky: ["#0d1317", "#07090b"], ink: "light",
  },
  break: {
    cam: [0, 0.1, 9.4], look: [0, 0, 0], fov: 34, shift: [0, 0], turn: [0, 0, 0],
    shatter: 0.5, lift: 0.06, glow: 0.9, board: 1, heat: 0, halo: 0.9, program: "console", sky: ["#0d1317", "#07090b"], ink: "light",
  },
  apart: {
    cam: [-23.2, 7.2, 11.9], look: [0, -0.1, -0.7], fov: 32, fits: 1.86, shift: [0.225, 0.005], tall: { shift: [0, 0.17], back: 1.65 },
    explode: 1, shatter: 1, lift: 0.1, glow: 0.7, board: 1, dof: 0.5, heat: 0.06, halo: 1, program: "console", sky: ["#0d1317", "#07090b"], ink: "light",
  },
  interface: {
    fits: 1.6, cam: [3.6, -2.6, 7.4], look: [0, 0, 1.4], fov: 34, shift: [0.19, 0], tall: { shift: [0, 0.2], back: 1.7 },
    explode: 1, shatter: 1, lift: 0.6, glow: 0, dof: 0.75, shell: 0, board: 0, heat: 0.1, halo: 0.9, program: "voices", sky: ["#0d1317", "#080a0c"], ink: "light",
  },
  infrastructure: {
    fits: 1.6, cam: [9.6, -9.6, 6.6], look: [0, 0.1, -2.9], fov: 34, shift: [0.2, -0.07], tall: { shift: [0, 0.2], back: 1.6 },
    explode: 1, shatter: 1, lift: 0.1, glow: 0.7, shell: 0, pixels: 0, board: 1, dof: 0.9, heat: 0.24, halo: 1, program: "console", sky: ["#0d1215", "#0a0908"], ink: "light",
  },

  bare: {
    fits: 1.6, cam: [-9.4, -2.9, 0.1], look: [-3.6, 0.1, -2.75], fov: 34, shift: [0.2, 0], tall: { shift: [0, 0.18], back: 1.6 },
    explode: 1, shatter: 1, lift: 0.1, glow: 0.7, shell: 0, pixels: 0, board: 1, dof: 1, sun: 0.21, heat: 0.5, halo: 1, program: "console", sky: ["#0d1012", "#1c0f09"], ink: "light",
  },

  biometrics: field("biometrics", ["#0c1317", "#07090b"], [1.7, -3.1, 5.3], [0, 0, 0], { heat: 0.04, shift: [0.2, 0] }),
  dubber: field("dubber", ["#0d1113", "#080808"], [2.1, -3.3, 6.3], [0, 0, 0], { heat: 0.34, lift: 0.25, shift: [0.2, 0] }),
  gateway: field("gateway", ["#0e1011", "#0a0807"], [2.5, -3.8, 6.0], [0, 0, 0], { heat: 0.56, lift: 0.27, shift: [0.2, 0] }),
  chromaflow: field("chromaflow", ["#1a1024", "#2b1530"], [3.4, -4.6, 4.7], [0, 0, 0], { heat: 0.5, tint: 1, lift: 0.55, halo: 0.9, shift: [0.2, 0] }),
  phone: field("phone", ["#0d0c0c", "#120a06"], [2.3, -3.2, 6.1], [0, 0, 0], { heat: 0.8, lift: 0.24, shift: [0.2, 0] }),
  voices: field("voices", ["#0b0a0a", "#160b06"], [0, -6.2, 3.2], [0, 0, 0], { heat: 0.92, fits: 0, shift: [0, -0.24], tall: { shift: [0, -0.3], back: 1.9 }, lift: 0.8 }),
  shell: field("off", ["#030504", "#020302"], [0, -0.2, 4.2], [0, 0, 0], { fits: 0, on: "#39ff7a", off: "#040705", heat: 1, halo: 0, shift: [0, 0], lift: 0.05, glow: 1, dof: 0 }),

  lab: {
    cam: [-1.2, -6.1, 1.5], look: [0.5, 0.2, -0.75], up: [0, 0, 1], fov: 34, shift: [0.02, -0.25], tall: { shift: [0, -0.12], back: 1.7 },
    explode: 0, shatter: 1, shell: 0, pixels: 1, open: 1, lift: 0.03, glow: 0.45, board: 1, dof: 0.8, sun: 1, program: "off",
    sky: ["#0b0e13", "#7c3212"], ink: "light", off: "#ff7a30", on: "#ffb27a",
  },
  deck: over(PARTS.deck, [-1.5, -3.5, 2.0], [0.0, 0.7, 0.42], { shift: [0.19, -0.1] }),
  fan: over(PARTS.fan, [-1.05, -4.0, 1.4], [-0.2, 0, 0.62], { shift: [0.18, -0.08], tall: { shift: [-0.01, -0.2], back: 1.85 }, sky: ["#0f0f13", "#8c3a15"] }),
  plant: over(PARTS.plant, [-1.2, -4.35, 1.35], [-0.12, 0, 0.88], { shift: [0.18, -0.08], tall: { shift: [0.05, -0.19], back: 1.85 }, sky: ["#120f12", "#953e16"] }),
  bridge: over(PARTS.bridge, [-0.85, -4.3, 1.95], [0.08, -0.1, 0.36], { shift: [0.18, -0.09], tall: { shift: [0.02, -0.23], back: 2.1 }, sky: ["#150f0f", "#9d4217"] }),
  coil: over(PARTS.coil, [-1.5, -4.1, 1.35], [0, 0, 0.72], { tall: { shift: [0.05, -0.19], back: 2.1 }, sky: ["#180e0c", "#a64618"] }),
  adder: over(PARTS.adder, [-0.85, -3.5, 2.0], [0, -0.02, 0.32], { shift: [0.18, -0.1], tall: { shift: [0.01, -0.22], back: 1.75 }, sky: ["#1a0d0a", "#ae4a19"] }),
  via: {
    cam: [VIA.x, VIA.y - 0.02, 0.45], look: [VIA.x, VIA.y, -1.6], up: [0, 1, 0.02], fov: 40, shift: [0, 0],
    explode: 0, shatter: 1, shell: 0, pixels: 0, board: 1, dof: 0.4, sun: 0.8, program: "off", sky: ["#1a0c08", "#b04c1c"], ink: "light",
  },
  metal: {
    cam: [VIA.x, VIA.y, -1.27], look: [VIA.x, VIA.y, -3], up: [0, 1, 0], fov: 60, shift: [0, 0],
    explode: 0, shatter: 1, shell: 0, pixels: 0, board: 1, sun: 0.5, metal: 1, program: "off", sky: ["#8a3d1e", "#c9693a"], ink: "dark",
  },
};

export type StopId = keyof typeof STOPS;
