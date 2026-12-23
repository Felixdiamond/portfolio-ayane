import type { StepId } from "./boot";
import type { Stop } from "./stops";

/** What the page knows and the world needs. Plain numbers and strings, so it can cross a thread. */
export type WordBox = { text: string; w: number; h: number; size: number; weight: string; family: string; spacing: string };

export type Layout = {
  w: number;
  h: number;
  dpr: number;
  /** Every beat, in page pixels. */
  stops: { id: string; top: number; height: number }[];
  name: WordBox[];
  heading: {
    left: number;
    top: number;
    w: number;
    h: number;
    size: number;
    weight: string;
    family: string;
    lines: { text: string; left: number; top: number; w: number; h: number }[];
  };
};

export type FontFile = { family: string; src: string; weight: string; stretch: string };

export type ToWorld =
  | { t: "init"; canvas: OffscreenCanvas; layout: Layout; fonts: FontFile[]; calm: boolean; quality: "high" | "low"; scroll: number; name: [number, number][] }
  | { t: "layout"; layout: Layout }
  | { t: "scroll"; y: number; name: [number, number][] | null }
  | { t: "move"; x: number; y: number }
  | { t: "down"; x: number; y: number }
  | { t: "up" }
  | { t: "sleep"; asleep: boolean }
  /** The loading screen is full. `pull` out of it, or just be there. `brisk` for those who have seen it. */
  | { t: "go"; pull: boolean; brisk: boolean }
  | { t: "event"; name: string; payload: unknown }
  | { t: "probe" };

export type FromWorld =
  | { t: "step"; step: StepId; part?: number }
  /** Everything is compiled, uploaded and has been drawn once. */
  | { t: "ready" }
  /** The console is in one piece. */
  | { t: "arrived" }
  | { t: "failed"; reason: string }
  | { t: "beat"; id: string; ink: Stop["ink"]; menu: Stop["ink"]; heat: number }
  | { t: "cursor"; pointer: boolean }
  | { t: "event"; name: string; payload: unknown }
  | { t: "probe"; state: Record<string, unknown> };
