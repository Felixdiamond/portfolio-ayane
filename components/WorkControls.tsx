"use client";

import { useEffect, useRef, useState } from "react";
import { emit, on } from "@/lib/bus";
import styles from "./Work.module.css";

const LANGUAGES = [
  ["en", "English"],
  ["es", "Español"],
  ["fr", "Français"],
  ["zh", "中文"],
  ["ja", "日本語"],
  ["ko", "한국어"],
  ["de", "Deutsch"],
  ["pt", "Português"],
];

export function Languages() {
  const [picked, setPicked] = useState(-1);
  return (
    <div className={styles.row} role="group" aria-label="Dub the display into">
      {LANGUAGES.map(([code, name], i) => (
        <button
          key={code}
          lang={code}
          className={styles.chip}
          data-btn
          aria-pressed={picked === i}
          onClick={() => {
            setPicked(i);
            emit("language", i);
          }}
        >
          {name}
        </button>
      ))}
    </div>
  );
}

export function Providers() {
  const [picked, setPicked] = useState(-1);
  return (
    <div className={styles.row} role="group" aria-label="Send the request to">
      {["ChatGPT", "Gemini", "Grok"].map((name, i) => (
        <button
          key={name}
          className={styles.chip}
          data-btn
          aria-pressed={picked === i}
          onClick={() => {
            setPicked(i);
            emit("provider", i);
          }}
        >
          Ask {name}
        </button>
      ))}
    </div>
  );
}

export function Wallpapers() {
  const [picked, setPicked] = useState(0);
  const [palette, setPalette] = useState<string[]>([]);
  const file = useRef<HTMLInputElement>(null);
  useEffect(() => on("palette", setPalette), []);

  return (
    <>
      <div className={styles.row} role="group" aria-label="Wallpaper">
        {["Blossom", "Harmattan", "Lagoon"].map((name, i) => (
          <button
            key={name}
            className={styles.chip}
          data-btn
            aria-pressed={picked === i}
            onClick={() => {
              setPicked(i);
              emit("wallpaper", i);
            }}
          >
            {name}
          </button>
        ))}
        <label className={styles.chip} data-btn data-on={picked === 3 || undefined}>
          Use my own
          <input
            ref={file}
            type="file"
            accept="image/*"
            className="sr"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              setPicked(3);
              // Stays on this device: the palette is computed in the page
              emit("wallpaper", await createImageBitmap(f));
            }}
          />
        </label>
      </div>
      {palette.length > 0 && (
        <ul className={styles.swatches} aria-label={`Extracted palette: ${palette.join(", ")}`}>
          {palette.map((c, i) => (
            <li key={i} style={{ backgroundColor: c }} />
          ))}
        </ul>
      )}
    </>
  );
}

const INSTALL = "curl -sSL https://raw.githubusercontent.com/Felixdiamond/deepseek-on-android/main/install.sh | bash";

export function CopyInstall() {
  const [copied, setCopied] = useState(false);
  return (
    <button
      className={styles.chip}
          data-btn
      onClick={async () => {
        await navigator.clipboard.writeText(INSTALL).catch(() => {});
        setCopied(true);
        setTimeout(() => setCopied(false), 1800);
      }}
    >
      <span aria-live="polite">{copied ? "Copied. Good luck, little phone" : "Copy the one-line installer"}</span>
    </button>
  );
}
