import { emit, on } from "./bus";
import { lockScroll } from "./scroll";

const root = document.documentElement;
let running = false;

/**
 * Cuts the page open and hands the screen to the blades. The view
 * transition keeps a photograph of the page, and the photograph is what
 * gets cut: the slit widens along the stroke, and the night is behind it.
 */
export function bankai() {
  if (running || root.dataset.boot) return;
  running = true;
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches || root.dataset.world !== "on";
  navigator.vibrate?.([14, 60, 30]);
  if (calm) {
    root.dataset.senbon = "still";
    emit("bankai");
    setTimeout(finish, 2600);
    return;
  }
  lockScroll(true);
  const enter = () => {
    root.dataset.senbon = "sword";
    emit("bankai");
  };
  if ("startViewTransition" in document) {
    root.classList.add("cut");
    const t = document.startViewTransition(enter);
    t.finished.finally(() => root.classList.remove("cut"));
  } else enter();
}

function finish() {
  delete root.dataset.senbon;
  running = false;
}

on("senbon", (phase) => {
  if (phase === "strike") {
    navigator.vibrate?.(12);
    return;
  }
  if (phase === "end") {
    lockScroll(false);
    finish();
  } else root.dataset.senbon = phase;
});

/** Say the word anywhere on the page and it answers. */
let typed = "";
addEventListener("keydown", (e) => {
  if (running && e.key === "Escape") return emit("sheathe");
  if (e.key.length !== 1 || (e.target as HTMLElement).closest?.("input, textarea")) return;
  typed = (typed + e.key.toLowerCase()).slice(-6);
  if (typed === "bankai") {
    typed = "";
    emit("play", false);
    bankai();
  }
});
