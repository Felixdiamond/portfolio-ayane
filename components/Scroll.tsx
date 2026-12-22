"use client";

import Lenis from "lenis";
import { useEffect } from "react";
import { emit, on, type Button } from "@/lib/bus";
import { scrollToStop, setLenis } from "@/lib/scroll";

const KEYS: Record<string, Button> = { ArrowLeft: "left", ArrowRight: "right", " ": "a", ArrowDown: "a", Enter: "a" };

/** Smooth wheel scrolling, in-page links, and the console's keyboard. */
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
      if (e.metaKey || e.ctrlKey || e.altKey || typing(e)) return;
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
