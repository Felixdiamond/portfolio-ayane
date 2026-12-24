import type { GameEvent } from "@/world/descent";
import type { ReleasePhase } from "@/world/senbonzakura";

/**
 * A tiny typed event bus. The DOM (React) and the 3D world (plain three.js)
 * never import each other; they only talk through these events.
 */
type Events = {
  /** Console buttons, from the keyboard, the 3D model or the on-screen pad. */
  press: Button;
  release: Button;
  /** VideoTranslator: which language the display is speaking. */
  language: number;
  /** Free AI Gateway: which provider gets the request. */
  provider: number;
  /** Chromaflow: a wallpaper index, or an image the visitor dropped in. */
  wallpaper: number | ImageBitmap;
  /** Chromaflow: palette extracted from the current wallpaper. */
  palette: string[];
  /** Something on the board was triggered from its caption. */
  part: { id: PartId; value?: number | boolean };
  /** What the thumbs are doing on the wired pad, from the page, the 3D model or a real one. */
  pad: PadState;
  /** The coil gun's capacitors, in volts. */
  volts: number;
  /** Its switch closing, and the slug leaving `long` seconds later. Power is 0 to 1. */
  shot: { kind: "switch" | "out"; power: number; long: number };
  /** In or out of the game. */
  play: boolean;
  game: GameEvent;
  /** Senbonzakura, step by step. */
  senbon: ReleasePhase;
  sheathe: void;
  /** Which beat the camera is at, and how hot it is there. */
  beat: { id: string; heat: number };
  /** Small interface sounds. */
  touch: "hover" | "tap";
  /** The glass took a hit. */
  crack: number;
  sound: boolean;
  bankai: void;
  ready: void;
  /** Somebody typed `top`, and what the 3D world has to say for itself. */
  top: void;
  vitals: Vitals;
};

/** `scene` is what gets drawn, `canvas` what that is brought up to. `late` is a share of the last few seconds. */
export type Vitals = { gpu: string; hz: number; fps: number; late: number; scene: [number, number]; canvas: [number, number] };

export type Button = "up" | "down" | "left" | "right" | "a" | "b";
/** Bits of `held` are in the order browsers number a standard gamepad. Sticks run -1 to 1, up is negative. */
export type PadState = { held: number; x: number; y: number; rx: number; ry: number };
export type PartId = "deck" | "fan" | "plant" | "bridge" | "coil" | "adder";

type Handler<K extends keyof Events> = (payload: Events[K]) => void;
const handlers = new Map<keyof Events, Set<Handler<never>>>();

export function on<K extends keyof Events>(event: K, handler: Handler<K>) {
  let set = handlers.get(event);
  if (!set) handlers.set(event, (set = new Set()));
  set.add(handler as Handler<never>);
  return () => void set.delete(handler as Handler<never>);
}

export function emit<K extends keyof Events>(event: K, ...args: Events[K] extends void ? [] : [Events[K]]) {
  handlers.get(event)?.forEach((h) => (h as Handler<K>)(args[0] as Events[K]));
}
