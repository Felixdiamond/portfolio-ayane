import type { StepId } from "@/world/boot";
import { lockScroll } from "./scroll";

/**
 * The loading screen starts from an inline script, long before this bundle
 * exists. This is the page's end of the line to it.
 */
export type Boot = {
  /** A step has really started. `part` is how far through it is, 0 to 1. */
  to(step: StepId, part?: number): void;
  /** "swap" when the world is showing the same picture underneath; "fall" when it is not. */
  leave(how: "swap" | "fall"): void;
  /** The page is live from here. */
  end(): void;
  /** Called once, when the last trace is down. */
  full: (() => void) | null;
  /** Called when it is over for any reason, including someone skipping it. */
  over: (() => void) | null;
  gone: boolean;
  /** They have watched it once already this visit. */
  seen: boolean;
};

declare global {
  interface Window {
    __boot?: Boot;
  }
}

/** Hold the page still until the console has landed or the visitor has had enough. */
export function holdForBoot() {
  const boot = window.__boot;
  if (!boot || boot.gone) return () => {};
  let held = true;
  lockScroll(true);
  const free = () => {
    if (held) lockScroll(false);
    held = false;
  };
  boot.over = free;
  return free;
}
