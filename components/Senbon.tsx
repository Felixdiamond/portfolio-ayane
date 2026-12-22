"use client";

import { useEffect } from "react";
import { emit } from "@/lib/bus";
import styles from "./Senbon.module.css";

/** Everything the page has to say while the blades are out. Almost nothing. */
export default function Senbon() {
  // Listens for the word itself, so it has to be loaded even if nobody presses the seal
  useEffect(() => void import("@/lib/bankai"), []);
  return (
    <div className={styles.veil}>
      <p className={styles.name} lang="ja" aria-hidden>
        千本桜景厳
      </p>
      <p className={styles.call} lang="ja" aria-hidden>
        <span>散</span>
        <span>れ</span>
      </p>
      <p className={styles.hint}>
        <span>They follow your hand. Press to strike.</span>
        <button data-btn data-solid onClick={() => emit("sheathe")}>
          Sheathe
        </button>
      </p>
    </div>
  );
}
