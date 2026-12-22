"use client";

import { useEffect } from "react";
import { emit } from "@/lib/bus";
import { holdOf } from "@/lib/scroll";

const HEAT = ["#c6eaf7", "#f3e8d2", "#ffcb8d", "#ffa559", "#ff8137", "#ff5c1a"];

/**
 * One listener for every small reaction on the page: which beat the text
 * belongs to, where a button was entered, how it leans, what flies off it
 * when it is pressed. Components only need a `data-btn` or a `data-stop`.
 */
export default function Micro() {
  useEffect(() => {
    const root = document.documentElement;

    /* For whoever opens the hood */
    console.log(
      "%c AYANE-01, rev 6.0 %c glass to copper, built by hand\n%cThe 3D runs in a worker. There is a word that cuts the page in half. You could just type it.",
      "background:#ff8137;color:#0b0d10;font-weight:bold;padding:2px 6px;border-radius:2px",
      "color:#ffb27a;padding:2px 0",
      "color:#8a9296"
    );
    /* The tab keeps working while you're away */
    const title = document.title;
    const away = () => void (document.title = document.hidden ? "still building… | FD" : title);
    document.addEventListener("visibilitychange", away);
    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const fine = matchMedia("(pointer: fine)").matches;
    const beats = Array.from(document.querySelectorAll<HTMLElement>("[data-stop]"));
    let frame = 0;

    /* Beats: text plays in when the camera settles, and out when it leaves */
    const update = () => {
      frame = 0;
      const h = innerHeight;
      for (const el of beats) {
        const r = el.getBoundingClientRect();
        if (r.bottom < -h || r.top > h * 2) {
          if (el.dataset.on) el.dataset.on = r.top > 0 ? "" : "past";
          continue;
        }
        const off = r.top + r.height / 2 - h / 2;
        // Pinned beats: speak as the camera lands, not while it is still on its way
        const reach = holdOf(el.dataset.stop!, r.height, h) + h * 0.085;
        const pinned = r.height > h * 1.05 && el.dataset.stop !== "metal";
        const state = pinned ? (Math.abs(off) <= reach ? "in" : off > 0 ? "" : "past") : r.top < h * 0.55 ? "in" : "";
        if (el.dataset.on !== state) el.dataset.on = state;
      }
      root.style.setProperty("--depth", (scrollY / Math.max(1, root.scrollHeight - h)).toFixed(4));
    };
    const queue = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    update();
    addEventListener("scroll", queue, { passive: true });
    addEventListener("resize", queue);

    /* Buttons */
    let over: HTMLElement | null = null;
    const place = (el: HTMLElement, e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      el.style.setProperty("--mx", `${e.clientX - r.left}px`);
      el.style.setProperty("--my", `${e.clientY - r.top}px`);
      return r;
    };
    const move = (e: PointerEvent) => {
      const el = (e.target as HTMLElement).closest?.<HTMLElement>("[data-btn]") ?? null;
      if (el !== over) {
        if (over) {
          // The fill drains toward wherever the pointer went out
          place(over, e);
          over.style.removeProperty("--tx");
          over.style.removeProperty("--ty");
        }
        if (el) {
          place(el, e);
          if (fine) emit("touch", "hover");
        }
        over = el;
      }
      if (!el || calm || !fine) return;
      const r = el.getBoundingClientRect();
      el.style.setProperty("--tx", `${((e.clientX - r.left - r.width / 2) * 0.16).toFixed(1)}px`);
      el.style.setProperty("--ty", `${((e.clientY - r.top - r.height / 2) * 0.24).toFixed(1)}px`);
    };

    /* Pressing one knocks a few hot pixels loose */
    const down = (e: PointerEvent) => {
      const el = (e.target as HTMLElement).closest?.<HTMLElement>("[data-btn]");
      if (!el || (el as HTMLButtonElement).disabled) return;
      emit("touch", "tap");
      if (calm) return;
      for (let i = 0; i < 11; i++) {
        const px = document.createElement("i");
        const size = 3 + Math.round(Math.random() * 2) * 2;
        px.style.cssText = `position:fixed;z-index:90;pointer-events:none;left:${e.clientX - size / 2}px;top:${e.clientY - size / 2}px;width:${size}px;height:${size}px;background:${HEAT[Math.floor(Math.random() * HEAT.length)]}`;
        document.body.append(px);
        const a = Math.random() * Math.PI * 2;
        const d = 26 + Math.random() * 60;
        const x = Math.cos(a) * d;
        const y = Math.sin(a) * d - 18;
        px.animate(
          [
            { transform: "none", opacity: 1 },
            { transform: `translate(${x * 0.8}px, ${y}px)`, opacity: 1, offset: 0.45, easing: "ease-in" },
            { transform: `translate(${x}px, ${y + 54}px) scale(0.3)`, opacity: 0 },
          ],
          { duration: 480 + Math.random() * 380, easing: "cubic-bezier(0.1, 0.8, 0.3, 1)" }
        ).onfinish = () => px.remove();
      }
    };
    addEventListener("pointerover", move as EventListener);
    addEventListener("pointermove", move, { passive: true });
    addEventListener("pointerdown", down);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("visibilitychange", away);
      removeEventListener("scroll", queue);
      removeEventListener("resize", queue);
      removeEventListener("pointerover", move as EventListener);
      removeEventListener("pointermove", move);
      removeEventListener("pointerdown", down);
    };
  }, []);
  return null;
}
