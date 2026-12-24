import type { FontFile, FromWorld, Layout, ToWorld } from "@/world/protocol";
import { emit, on } from "./bus";

/** Events the page raises that the world must hear. Everything else flows the other way. */
const FORWARD = ["press", "release", "language", "provider", "wallpaper", "part", "pad", "bankai", "play", "sheathe", "top"] as const;

function measure(): Layout {
  const y = scrollY;
  const heading = document.querySelector<HTMLElement>("[data-engrave]")!;
  const box = heading.getBoundingClientRect();
  const hs = getComputedStyle(heading);
  return {
    w: innerWidth,
    h: document.querySelector("canvas")!.clientHeight || innerHeight,
    dpr: devicePixelRatio || 1,
    stops: Array.from(document.querySelectorAll<HTMLElement>("[data-stop]"), (el) => {
      const r = el.getBoundingClientRect();
      return { id: el.dataset.stop!, top: r.top + y, height: r.height };
    }),
    name: Array.from(document.querySelectorAll<HTMLElement>("[data-word]"), (el) => {
      const s = getComputedStyle(el);
      return { text: el.textContent ?? "", w: el.offsetWidth, h: el.offsetHeight, size: parseFloat(s.fontSize), weight: s.fontWeight, family: s.fontFamily, spacing: s.letterSpacing };
    }),
    heading: {
      left: box.left,
      top: box.top + y,
      w: box.width,
      h: box.height,
      size: parseFloat(hs.fontSize),
      weight: hs.fontWeight,
      family: hs.fontFamily,
      lines: Array.from(heading.querySelectorAll<HTMLElement>("[data-line]"), (el) => {
        const r = el.getBoundingClientRect();
        return { text: el.textContent ?? "", left: r.left - box.left, top: r.top - box.top, w: r.width, h: r.height };
      }),
    },
  };
}

/** The worker has no stylesheets, so hand it the @font-face rules this page already loaded. */
function fontFiles(): FontFile[] {
  const out: FontFile[] = [];
  for (const sheet of Array.from(document.styleSheets)) {
    let rules: CSSRuleList;
    try {
      rules = sheet.cssRules;
    } catch {
      continue;
    }
    for (const rule of Array.from(rules)) {
      if (!(rule instanceof CSSFontFaceRule)) continue;
      const get = (p: string) => rule.style.getPropertyValue(p);
      const url = get("src").match(/url\(["']?([^"')]+)/)?.[1];
      if (!url) continue;
      const src = `url(${new URL(url, sheet.href ?? location.href).href})`;
      out.push({ family: get("font-family").replace(/["']/g, ""), src, weight: get("font-weight") || "400", stretch: get("font-stretch") || "100%" });
    }
  }
  return out;
}

export function hireWorker() {
  const worker = new Worker(new URL("../world/worker.ts", import.meta.url), { type: "module" });
  // From the first moment, because it starts talking (or fails to load) before the page is ready for it
  worker.addEventListener("message", ({ data: m }: MessageEvent<FromWorld>) => m.t === "step" && window.__boot?.to(m.step, m.part));
  worker.addEventListener("error", (e) => document.documentElement.dataset.world !== "on" && giveUp(e.message || "the worker did not load"));
  return worker;
}

function giveUp(reason: string) {
  console.warn("3D world unavailable, showing the page without it.", reason);
  document.documentElement.dataset.world = "off";
  window.__boot?.leave("fall");
  window.__boot?.end();
  emit("play", false);
}

/**
 * Runs the 3D world on its own thread. This side only measures the page and
 * passes along scroll, pointer and events; it never touches three.js.
 */
export function startStage(canvas: HTMLCanvasElement, worker: Worker) {
  const root = document.documentElement;
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const small = matchMedia("(pointer: coarse)").matches || innerWidth < 820;
  const send = (m: ToWorld, transfer: Transferable[] = []) => worker.postMessage(m, transfer);
  const words = Array.from(document.querySelectorAll<HTMLElement>("[data-word]"));
  const nameAt = () => words.map((el) => { const r = el.getBoundingClientRect(); return [r.left, r.top] as [number, number]; });
  const offs: (() => void)[] = [];
  const listen = <K extends keyof WindowEventMap>(type: K, fn: (e: WindowEventMap[K]) => void) => {
    window.addEventListener(type, fn, { passive: true });
    offs.push(() => window.removeEventListener(type, fn));
  };

  const offscreen = canvas.transferControlToOffscreen();
  send({ t: "init", canvas: offscreen, layout: measure(), fonts: fontFiles(), calm, quality: small ? "low" : "high", scroll: scrollY, name: nameAt() }, [offscreen]);

  const boot = window.__boot;
  /** The display is what you were already looking at, so back out of it. Anywhere else on the page, just clear the view. */
  const go = () => {
    const pull = !!boot && !boot.gone && !calm && scrollY < innerHeight * 0.14;
    send({ t: "go", pull, brisk: !!boot?.seen });
    boot?.leave(pull ? "swap" : "fall");
  };

  worker.onmessage = ({ data: m }: MessageEvent<FromWorld>) => {
    if (m.t === "ready") {
      root.dataset.world = "on";
      emit("ready");
      if (!boot || boot.gone) return go();
      boot.full = go;
      boot.to("ready");
    } else if (m.t === "arrived") boot?.end();
    else if (m.t === "failed") giveUp(m.reason);
    else if (m.t === "beat") {
      root.dataset.beat = m.id;
      root.dataset.ink = m.ink;
      root.dataset.menu = m.menu;
      emit("beat", { id: m.id, heat: m.heat });
    } else if (m.t === "cursor") root.style.cursor = m.pointer ? "pointer" : "";
    else if (m.t === "event") (emit as (n: string, p: unknown) => void)(m.name, m.payload);
  };

  listen("scroll", () => send({ t: "scroll", y: scrollY, name: scrollY < innerHeight * 1.5 ? nameAt() : null }));
  listen("pointermove", (e) => send({ t: "move", x: e.clientX, y: e.clientY }));
  listen("pointerdown", (e) => {
    if (!(e.target as HTMLElement).closest("a, button, input, label, [data-solid]")) send({ t: "down", x: e.clientX, y: e.clientY });
  });
  listen("pointerup", () => send({ t: "up" }));
  listen("pointercancel", () => send({ t: "up" }));
  const visibility = () => send({ t: "sleep", asleep: document.hidden });
  document.addEventListener("visibilitychange", visibility);
  offs.push(() => document.removeEventListener("visibilitychange", visibility));

  let pending = 0;
  const relayout = () => {
    cancelAnimationFrame(pending);
    pending = requestAnimationFrame(() => {
      send({ t: "layout", layout: measure() });
      send({ t: "scroll", y: scrollY, name: nameAt() });
    });
  };
  listen("resize", relayout);
  const ro = new ResizeObserver(relayout);
  ro.observe(document.body);

  for (const name of FORWARD) {
    offs.push(
      on(name, (payload?: unknown) => {
        send({ t: "event", name, payload }, payload instanceof ImageBitmap ? [payload] : []);
      })
    );
  }

  return {
    worker,
    stop() {
      offs.forEach((f) => f());
      ro.disconnect();
      cancelAnimationFrame(pending);
      worker.terminate();
    },
  };
}
