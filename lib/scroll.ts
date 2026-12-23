import type Lenis from "lenis";

let lenis: Lenis | null = null;
let locks = 0;
export function setLenis(l: Lenis | null) {
  lenis = l;
  // Something may have taken hold of the page before there was anything to stop
  if (locks) l?.stop();
}

/** True while a menu link is flying the page somewhere. */
export const trip = { on: false };

/** Hold the page still while something else has the pointer. Counted, so two holders cannot free each other. */
export function lockScroll(on: boolean) {
  locks = Math.max(0, locks + (on ? 1 : -1));
  if (locks) lenis?.stop();
  else lenis?.start();
  document.documentElement.toggleAttribute("data-locked", locks > 0);
}

/** Beats hold in the middle of their own scroll length, so aim there rather than at the top edge. */
export function scrollToStop(id: string, immediate = false) {
  const el = document.querySelector<HTMLElement>(`[data-stop="${id}"]`);
  if (!el) return;
  const r = el.getBoundingClientRect();
  const y = Math.max(0, scrollY + r.top + r.height / 2 - innerHeight / 2);
  const far = Math.abs(y - scrollY) / innerHeight;
  if (lenis && !immediate) {
    trip.on = true;
    lenis.scrollTo(y, { onComplete: () => (trip.on = false), duration: Math.min(4.2, 1.1 + far * 0.22), easing: (t) => (t < 0.5 ? 8 * t ** 4 : 1 - (-2 * t + 2) ** 4 / 2), force: true });
  } else window.scrollTo({ top: y, behavior: "auto" });
}

/**
 * Half the distance a beat holds still for, either side of its middle. The
 * camera and the page both use this, so they agree on what "arrived" means.
 */
export const holdOf = (id: string, height: number, view: number) =>
  // The shell needs nearly all of its length to type in
  Math.max(0, (height - view) / 2) * (id === "shell" ? 0.9 : 0.55);

/** Frames that are only there to be passed through: glass in mid-air, the drop through the hole. */
const PASSING = new Set(["break", "via"]);

/**
 * Where the page should come to rest if it is let go right now, or null if
 * it is already somewhere good.
 */
export function settlePoint(y: number, direction: number) {
  const view = innerHeight;
  const end = document.documentElement.scrollHeight - view;
  const places = Array.from(document.querySelectorAll<HTMLElement>("[data-stop]"))
    .filter((el) => !PASSING.has(el.dataset.stop!))
    .map((el, i, all) => {
      const r = el.getBoundingClientRect();
      const top = r.top + scrollY;
      // The first and last are ordinary pages: anywhere on them will do
      if (i === all.length - 1) return { from: Math.min(top, end), to: end };
      // A little give at the very top, so one stray click does not set the whole thing off
      if (i === 0) return { from: 0, to: view * 0.14 };
      const middle = Math.max(0, top + r.height / 2 - view / 2);
      const hold = holdOf(el.dataset.stop!, r.height, view);
      return { from: middle - hold, to: middle + hold };
    });
  const next = places.findIndex((p) => p.to >= y - 2);
  // On the way back up, the top is the top
  if (next === 0 && direction < 0 && y > 2) return 0;
  if (next < 0 || places[next].from <= y + 2) return null;
  const b = places[next];
  const a = places[next - 1];
  if (!a) return b.from;
  // Leaving a scene is already a decision: scenes have slack of their own, so never pull anyone
  // back against the way they were going. Someone clicking a wheel slowly would be stuck for good
  const slip = 12;
  const onward = direction > 0 ? y - a.to > slip : direction < 0 ? b.from - y < slip : y - a.to > b.from - y;
  // Stop a little inside, so a pixel of drift does not start the camera again
  if (onward) return b.from + (b.to - b.from) * 0.12;
  return next === 1 && direction < 0 ? 0 : Math.max(0, a.to - (a.to - a.from) * 0.12);
}
