"use client";

import { useEffect, useRef } from "react";
import { holdForBoot } from "@/lib/boot";
import { hireWorker, startStage } from "@/lib/stage";
import styles from "./World.module.css";

/**
 * Mounts the 3D world behind the page. The page is complete without it: if
 * workers or WebGL are missing, the text, links and layout all still work.
 */
export default function World() {
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    let stage: ReturnType<typeof startStage> | null = null;
    let cancelled = false;
    const el = canvas.current!;
    const free = holdForBoot();
    window.__boot?.to("page");
    if (!("transferControlToOffscreen" in el)) {
      document.documentElement.dataset.world = "off";
      window.__boot?.leave("fall");
      return free;
    }
    // Its code can be on the way while the page is still waiting for type to measure
    const worker = hireWorker();
    document.fonts.ready.then(() => {
      if (cancelled) return;
      stage = startStage(el, worker);
      (window as unknown as { __stage: Worker }).__stage = worker;
    });
    return () => {
      cancelled = true;
      free();
      stage?.stop();
      worker.terminate();
    };
  }, []);

  return <canvas ref={canvas} className={styles.canvas} aria-hidden />;
}
