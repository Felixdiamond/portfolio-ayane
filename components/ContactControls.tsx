"use client";

import { useState } from "react";
import { EMAIL } from "@/data";
import styles from "./Contact.module.css";

export function CopyEmail() {
  const [copied, setCopied] = useState(false);
  return (
    <button
      className={styles.copy}
      data-btn
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(EMAIL);
          setCopied(true);
          setTimeout(() => setCopied(false), 2000);
        } catch {
          location.href = `mailto:${EMAIL}`;
        }
      }}
    >
      <span data-label aria-live="polite">{copied ? "Copied" : "Copy address"}</span>
    </button>
  );
}

/** A part number, to most people. */
export function Seal() {
  return (
    <button className={styles.seal} onClick={() => void import("@/lib/bankai").then((m) => m.bankai())} aria-label="Board signature AYANE-01. Press to release">
      © {new Date().getFullYear()} Felix Dawodu, AYANE-01
    </button>
  );
}
