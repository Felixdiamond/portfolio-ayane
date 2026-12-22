"use client";

import { useState } from "react";
import { setSound } from "@/lib/sound";

export default function SoundToggle() {
  const [on, setOn] = useState(false);
  return (
    <button
      aria-pressed={on}
      onClick={() => {
        setSound(!on);
        setOn(!on);
      }}
    >
      Sound {on ? "on" : "off"}
    </button>
  );
}
