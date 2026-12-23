"use client";

import Lenis from "lenis";
import { useEffect } from "react";
import { emit, on, type Button } from "@/lib/bus";
import { scrollToStop, setLenis, settlePoint, trip } from "@/lib/scroll";

const KEYS: Record<string, Button> = { ArrowLeft: "left", ArrowRight: "right", " ": "a", ArrowDown: "a", Enter: "a" };

/** How long to wait after the last input before deciding they let go, in ms. A clicky wheel has gaps in it. */
const QUIET = { glide: 90, notch: 210 };

/** Smooth wheel scrolling that comes to rest on scenes, in-page links, and the console's keyboard. */
export default function Scroll() {
  useEffect(() => {
    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    let frame = 0;
    let lenis: Lenis | null = null;
    if (!calm) {
      lenis = new Lenis({ lerp: 0.085, wheelMultiplier: 0.9 });
      setLenis(lenis);
      const raf = (t: number) => {
        lenis!.raf(t);
        frame = requestAnimationFrame(raf);
      };
      frame = requestAnimationFrame(raf);
    }

    /* Settling: once nobody is scrolling, finish the camera move they left half done */
    let last = scrollY;
    let direction = 0;
    let timer = 0;
    let pause = QUIET.glide;
    let holding = false;
    let settling = false;
    const settle = () => {
      if (!lenis || holding || settling || trip.on || lenis.isStopped || document.hidden) return;
      // Phone momentum and keyboard jumps belong to the browser, so wait those out
      if (lenis.isScrolling === "native") return stir();
      // A wheel glide is ours, and we know where it would land. Bend it, don't wait for it to die
      const gliding = lenis.isScrolling === "smooth";
      const to = settlePoint(gliding ? lenis.targetScroll : scrollY, direction);
      direction = 0;
      if (to === null || Math.abs(to - scrollY) < 3) return;
      settling = true;
      const far = Math.abs(to - scrollY) / innerHeight;
      lenis.scrollTo(to, {
        duration: Math.min(2.2, 0.8 + far * 0.6),
        // Already moving: carry straight on and slow down. Standing still: pull away gently first
        easing: gliding ? (t) => 1 - Math.pow(1 - t, 3) : (t) => (t < 0.35 ? 2.9 * t * t : 1 - Math.pow((1 - t) / 0.65, 2.6) * 0.645),
        onComplete: () => (settling = false),
      });
    };
    const stir = () => {
      clearTimeout(timer);
      if (!holding) timer = window.setTimeout(settle, pause);
    };
    const moved = () => {
      const by = scrollY - last;
      last = scrollY;
      if (settling) return;
      if (Math.abs(by) > 0.5) direction = Math.sign(by);
      // While a wheel glide runs, only the wheel resets the clock; otherwise it would never be up
      if (lenis?.isScrolling !== "smooth") stir();
    };
    // Any hand on the page outranks the glide
    const wheel = (e: WheelEvent) => {
      if (e.ctrlKey) return;
      settling = trip.on = false;
      direction = Math.sign(e.deltaY) || direction;
      pause = e.deltaMode || (Math.abs(e.deltaY) >= 100 && Number.isInteger(e.deltaY)) ? QUIET.notch : QUIET.glide;
      stir();
    };
    const grab = () => {
      holding = true;
      settling = trip.on = false;
      pause = QUIET.glide;
      clearTimeout(timer);
    };
    const drop = (e: TouchEvent) => {
      if (e.touches.length) return;
      holding = false;
      stir();
    };
    addEventListener("scroll", moved, { passive: true });
    addEventListener("wheel", wheel, { passive: true });
    addEventListener("touchstart", grab, { passive: true });
    addEventListener("touchend", drop, { passive: true });
    addEventListener("touchcancel", drop, { passive: true });

    const click = (e: MouseEvent) => {
      const a = (e.target as HTMLElement).closest<HTMLAnchorElement>("a[data-to]");
      if (!a) return;
      e.preventDefault();
      scrollToStop(a.dataset.to!);
    };
    let inGame = false;
    let before = "";
    const offPlay = on("play", (go) => void (inGame = go));
    const typing = (e: KeyboardEvent) => (e.target as HTMLElement).closest?.("input, textarea, [contenteditable]");
    const down = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || typing(e) || document.documentElement.dataset.boot) return;
      if (!inGame) {
        // At the surface, A means A, whatever happens to have focus
        const key = e.key.toLowerCase();
        // Unless it is the A in the middle of a certain word
        if (key === "a" && !e.repeat && !/[bk]/.test(before) && scrollY < innerHeight * 0.5) emit("play", true);
        before = key;
        return;
      }
      const b = KEYS[e.key];
      if (!b) return;
      // Focused buttons still work with Enter; everything else belongs to the game
      if (e.key === "Enter" && (e.target as HTMLElement).closest?.("button, a")) return;
      e.preventDefault();
      if (!e.repeat) emit("press", b);
    };
    const up = (e: KeyboardEvent) => inGame && KEYS[e.key] && emit("release", KEYS[e.key]);
    document.addEventListener("click", click);
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    if (location.hash.length > 1) scrollToStop(location.hash.slice(1), true);

    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
      removeEventListener("scroll", moved);
      removeEventListener("wheel", wheel);
      removeEventListener("touchstart", grab);
      removeEventListener("touchend", drop);
      removeEventListener("touchcancel", drop);
      offPlay();
      lenis?.destroy();
      setLenis(null);
      document.removeEventListener("click", click);
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
    };
  }, []);

  return null;
}
