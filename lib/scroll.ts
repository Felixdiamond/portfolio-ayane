import type Lenis from "lenis";

let lenis: Lenis | null = null;
export const setLenis = (l: Lenis | null) => void (lenis = l);

let locks = 0;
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
    lenis.scrollTo(y, { duration: Math.min(4.2, 1.1 + far * 0.22), easing: (t) => (t < 0.5 ? 8 * t ** 4 : 1 - (-2 * t + 2) ** 4 / 2), force: true });
  } else window.scrollTo({ top: y, behavior: "auto" });
}
