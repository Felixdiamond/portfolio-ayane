"use client";

import { useEffect, useRef, useState } from "react";
import { emit, on, type PadState, type PartId } from "@/lib/bus";
import styles from "./Lab.module.css";

export function Trigger({ part, toggle, children }: { part: PartId; toggle?: [string, string]; children?: React.ReactNode }) {
  const [active, setActive] = useState(false);
  // Tapping the 3D part flips the same switch
  useEffect(() => {
    if (!toggle) return;
    return on("part", ({ id, value }) => {
      if (id === part) setActive((a) => (typeof value === "boolean" ? value : !a));
    });
  }, [part, toggle]);
  return (
    <button className={styles.button} data-btn data-tone="solid" onClick={() => emit("part", { id: part, value: toggle ? !active : undefined })}>
      <span data-label>{toggle ? toggle[Number(active)] : children}</span>
    </button>
  );
}

export function Water() {
  const [level, setLevel] = useState(60);
  useEffect(
    () => on("part", ({ id, value }) => id === "plant" && typeof value !== "number" && setLevel((l) => (l > 50 ? 5 : 100))),
    []
  );
  const mood = level < 20 ? "Hello? Anyone?" : level < 45 ? "Thirsty." : level < 80 ? "Comfortable." : "Thriving, thank you.";
  return (
    <label className={styles.slider}>
      <span>Soil moisture</span>
      <input
        type="range"
        min={0}
        max={100}
        value={level}
        onChange={(e) => {
          const v = Number(e.target.value);
          setLevel(v);
          emit("part", { id: "plant", value: v / 100 });
        }}
      />
      <output aria-live="polite">{mood}</output>
    </label>
  );
}

const REST: PadState = { held: 0, x: 0, y: 0, rx: 0, ry: 0 };
/** Laid out the way your thumb expects. Numbers are bits of a standard gamepad. */
const FACE = [["Y", 3], ["X", 2], ["B", 1], ["A", 0]] as const;
const here = (id: string) => document.documentElement.dataset.beat === id;

/** The pad's own four buttons. They play the game on the phone, and so does a real controller. */
export function Pad() {
  const [held, setHeld] = useState(0);
  const [own, setOwn] = useState(false);
  const mine = useRef(0);
  const set = (bit: number, down: boolean) => {
    const next = down ? mine.current | (1 << bit) : mine.current & ~(1 << bit);
    if (next === mine.current) return;
    mine.current = next;
    emit("pad", { ...REST, held: next });
  };
  useEffect(() => on("pad", (s) => setHeld(s.held)), []);

  /* Letters on the keyboard are close enough */
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const f = FACE.find(([name]) => name === e.key.toUpperCase());
      if (!f || e.repeat || e.metaKey || e.ctrlKey || e.altKey || (e.target as HTMLElement).closest?.("input, textarea")) return;
      if (e.type === "keyup" || here("bridge")) set(f[1], e.type === "keydown");
    };
    addEventListener("keydown", key);
    addEventListener("keyup", key);
    return () => {
      removeEventListener("keydown", key);
      removeEventListener("keyup", key);
    };
  }, []);

  /* If there is a real one plugged in, get out of its way */
  useEffect(() => {
    let frame = 0;
    let last = "";
    const dead = (v = 0) => (Math.abs(v) < 0.14 ? 0 : Math.round(v * 50) / 50);
    const poll = () => {
      const pad = navigator.getGamepads().find((g) => g?.connected);
      if (!pad) {
        frame = 0;
        return setOwn(false);
      }
      frame = requestAnimationFrame(poll);
      if (!here("bridge")) {
        if (last) emit("pad", REST);
        return void (last = "");
      }
      const state: PadState = {
        held: pad.buttons.reduce((n, b, i) => (b.pressed && i < 17 ? n | (1 << i) : n), 0),
        x: dead(pad.axes[0]),
        y: dead(pad.axes[1]),
        rx: dead(pad.axes[2]),
        ry: dead(pad.axes[3]),
      };
      const now = JSON.stringify(state);
      if (last && now !== last) emit("pad", state);
      last = now;
    };
    const begin = () => {
      setOwn(true);
      if (!frame) frame = requestAnimationFrame(poll);
    };
    addEventListener("gamepadconnected", begin);
    if (navigator.getGamepads?.().some(Boolean)) begin();
    return () => {
      cancelAnimationFrame(frame);
      removeEventListener("gamepadconnected", begin);
    };
  }, []);

  return (
    <div className={styles.pad}>
      <div className={styles.face} role="group" aria-label="Gamepad buttons">
        {FACE.map(([name, bit]) => (
          <button
            key={name}
            className={styles.key}
            data-key={name}
            data-down={held & (1 << bit) ? "" : undefined}
            aria-label={`${name} button`}
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              set(bit, true);
            }}
            onPointerUp={() => set(bit, false)}
            onPointerCancel={() => set(bit, false)}
            onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && !e.repeat && set(bit, true)}
            onKeyUp={() => set(bit, false)}
            onBlur={() => set(bit, false)}
            onContextMenu={(e) => e.preventDefault()}
          >
            {name}
          </button>
        ))}
      </div>
      <output className={styles.hint} aria-live="polite">
        {own ? (
          "Your controller has it now. Sticks work too."
        ) : (
          <>
            A starts the game on the phone. X and B steer. <span className={styles.plug}>Got a real controller? Plug it in.</span>
          </>
        )}
      </output>
    </div>
  );
}

/** Hold to fill the capacitors, let go to close the switch. */
export function Charge() {
  const [volts, setVolts] = useState(0);
  const [phase, setPhase] = useState<"idle" | "hold" | "away">("idle");
  const [last, setLast] = useState(0);
  const holding = useRef(false);
  const touched = useRef(false);
  const hold = (down: boolean) => {
    if (holding.current === down) return;
    holding.current = down;
    if (down) touched.current = true;
    emit("part", { id: "coil", value: down });
  };
  useEffect(() => {
    let timer = 0;
    const offs = [
      on("volts", setVolts),
      on("part", ({ id, value }) => id === "coil" && value && setPhase("hold")),
      on("shot", ({ kind, power }) => {
        if (kind === "switch") return setPhase("away");
        setLast(power);
        clearTimeout(timer);
        timer = window.setTimeout(() => setPhase("idle"), 900);
      }),
    ];
    return () => {
      clearTimeout(timer);
      offs.forEach((off) => off());
    };
  }, []);
  const note = !last ? "Five stages, 400 volts, one steel slug." : last > 0.9 ? "Each coil lets go as the slug reaches its middle. Any later and it would pull it back." : `${Math.round((last * 400) / 5) * 5} volts. It goes to 400.`;
  return (
    <div className={styles.charge} style={{ "--charge": volts / 400 } as React.CSSProperties}>
      <button
        className={styles.button}
        data-btn
        data-tone="solid"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          hold(true);
        }}
        onPointerUp={() => hold(false)}
        onPointerCancel={() => hold(false)}
        onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && !e.repeat && hold(true)}
        onKeyUp={() => hold(false)}
        onBlur={() => hold(false)}
        onContextMenu={(e) => e.preventDefault()}
        onClick={() => {
          // Voice control and screen readers click without ever pressing
          if (!touched.current) emit("part", { id: "coil" });
          touched.current = false;
        }}
      >
        <span data-label>{phase === "hold" ? "Let go to fire" : "Hold to charge"}</span>
      </button>
      <span className={styles.volts} aria-hidden="true">
        <b>{volts}</b> V
      </span>
      <output className={styles.hint} aria-live="polite">
        {note}
      </output>
    </div>
  );
}

export function Adder() {
  const [bits, setBits] = useState([true, false, true]);
  // The switches in the 3D are the same switches
  useEffect(() => on("part", ({ id, value }) => id === "adder" && typeof value === "number" && setBits([0, 1, 2].map((i) => Boolean(value & (1 << i))))), []);
  const n = bits.filter(Boolean).length;
  const flip = (i: number) => {
    const next = bits.map((b, j) => (i === j ? !b : b));
    emit("part", { id: "adder", value: Number(next[0]) + Number(next[1]) * 2 + Number(next[2]) * 4 });
  };
  return (
    <div className={styles.adder}>
      {["A", "B", "Carry in"].map((name, i) => (
        <button key={name} className={styles.bit} data-btn role="switch" aria-checked={bits[i]} onClick={() => flip(i)}>
          <span>{name}</span>
          <b className={styles.digit} style={{ "--bit": Number(bits[i]) } as React.CSSProperties}>
            <span>0</span>
            <span>1</span>
          </b>
        </button>
      ))}
      <output className={styles.sum} aria-live="polite">
        Carry <b>{Number(n >= 2)}</b>, sum <b>{n % 2}</b>. That&apos;s {n}.
      </output>
    </div>
  );
}
