"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { emit, on } from "@/lib/bus";
import { lockScroll, scrollToStop } from "@/lib/scroll";
import { GOAL } from "@/world/descent";
import styles from "./Play.module.css";

const KEY = "descent-best";
type Mode = "off" | "play" | "over" | "won";

/** The game's front door, and the few words around it while it runs. */
export default function Play() {
  const [mode, setMode] = useState<Mode>("off");
  const [best, setBest] = useState(0);
  const [depth, setDepth] = useState(0);
  const [touch, setTouch] = useState(false);
  const [opened, setOpened] = useState(false);
  const locked = useRef(false);
  const again = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const keep = (v: number) => {
      setBest((b) => {
        const next = Math.max(b, v);
        try {
          localStorage.setItem(KEY, String(next));
        } catch {}
        return next;
      });
    };
    const lock = (v: boolean) => {
      if (locked.current === v) return;
      locked.current = v;
      lockScroll(v);
    };
    const offs = [
      on("play", (go) => {
        if (go) {
          scrollToStop("hero", true);
          setOpened(true);
          setTouch(matchMedia("(pointer: coarse)").matches);
          try {
            setBest(Number(localStorage.getItem(KEY)) || 0);
          } catch {}
        }
        lock(go);
        setMode(go ? "play" : "off");
        document.documentElement.toggleAttribute("data-playing", go);
      }),
      on("game", (e) => {
        if (e.kind === "start") setMode("play");
        if (e.kind === "over" || e.kind === "won") {
          setDepth(e.value);
          keep(e.value);
          setMode(e.kind);
          setTimeout(() => again.current?.focus({ preventScroll: true }), 700);
        }
        if (e.kind === "hit") navigator.vibrate?.(30);
      }),
    ];
    const key = (e: KeyboardEvent) => e.key === "Escape" && locked.current && emit("play", false);
    addEventListener("keydown", key);
    return () => {
      offs.forEach((f) => f());
      removeEventListener("keydown", key);
      lock(false);
    };
  }, []);

  return (
    <>
      <button className={styles.start} data-btn data-needs-world onClick={() => emit("play", true)}>
        <span data-label="Play Descent">Play Descent</span>
      </button>
      {/* On the body, because the hero's scroll animation would otherwise trap anything fixed inside it */}
      {opened && createPortal(<div className={styles.frame} data-mode={mode} inert={mode === "off"}>
        <p className={styles.rules}>
          {touch ? "Drag to steer. Tap to burn through a layer when the bar is full." : "Mouse or arrow keys to steer. Click or space to burn through a layer when the bar is full."}
        </p>
        <div className={styles.end} role="status">
          {(mode === "over" || mode === "won") && (
            <p>
              {mode === "won" ? "You reached copper. That's the whole stack." : `${GOAL - depth} ${GOAL - depth === 1 ? "layer" : "layers"} short of copper.`}{" "}
              {best > depth ? `Your best is ${best}.` : depth > 0 && mode === "over" ? "Your best yet." : ""}
            </p>
          )}
          <button ref={again} data-btn data-tone="solid" disabled={mode === "play" || mode === "off"} onClick={() => emit("press", "a")}>
            <span data-label="Fall again">Fall again</span>
          </button>
        </div>
        <button className={styles.leave} data-btn onClick={() => emit("play", false)}>
          <span data-label="Leave">Leave</span>
        </button>
      </div>, document.body)}
    </>
  );
}
