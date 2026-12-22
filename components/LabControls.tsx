"use client";

import { useEffect, useState } from "react";
import { emit, on, type PartId } from "@/lib/bus";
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
  const [level, setLevel] = useState(25);
  useEffect(
    () => on("part", ({ id, value }) => id === "plant" && typeof value !== "number" && setLevel((l) => (l > 50 ? 5 : 100))),
    []
  );
  const mood = level < 20 ? "Hello? Anyone?" : level < 45 ? "Thirsty." : level < 80 ? "Better. Keep going." : "Thriving, thank you.";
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

export function Adder() {
  const [bits, setBits] = useState([true, false, true]);
  const n = bits.filter(Boolean).length;
  const flip = (i: number) => {
    const next = bits.map((b, j) => (i === j ? !b : b));
    setBits(next);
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
