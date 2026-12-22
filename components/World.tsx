"use client";

import { useEffect, useRef } from "react";
import styles from "./World.module.css";

/**
 * Mounts the 3D world behind the page. The page is complete without it: if
 * workers or WebGL are missing, the text, links and layout all still work.
 */
export default function World() {
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    let stage: ReturnType<(typeof import("@/lib/stage"))["startStage"]> | null = null;
    let cancelled = false;
    const el = canvas.current!;
    if (!("transferControlToOffscreen" in el)) {
      document.documentElement.dataset.world = "off";
      return;
    }
    Promise.all([import("@/lib/stage"), document.fonts.ready]).then(([{ startStage }]) => {
      if (cancelled) return;
      stage = startStage(el);
      (window as unknown as { __stage: Worker }).__stage = stage.worker;
    });
    return () => {
      cancelled = true;
      stage?.stop();
    };
  }, []);

  return <canvas ref={canvas} className={styles.canvas} aria-hidden />;
}
