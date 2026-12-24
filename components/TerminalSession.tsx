"use client";

import { type ReactNode, useEffect, useRef, useState } from "react";
import { CAREER, EMAIL, PARTS, PROJECTS, VOICES } from "@/data";
import { emit, on, type Vitals } from "@/lib/bus";
import { scrollToStop } from "@/lib/scroll";
import styles from "./Terminal.module.css";

type Entry = { cmd: string; out: ReactNode };

const HELP: [string, string][] = [
  ["projects", "list what I've shipped"],
  ["open <name>", "open one of them"],
  ["career", "print the log again"],
  ["clients", "what people said"],
  ["lab", "list the hardware"],
  ["contact", "how to reach me"],
  ["cd <layer>", "glass, pixels, copper, metal"],
  ["play", "the game on the console"],
  ["top", "how the 3D is running here"],
  ["clear", "wipe the screen"],
];

const LAYERS: Record<string, string> = {
  "/": "hero", "~": "hero", "..": "phone", glass: "hero", pixels: "biometrics", work: "biometrics",
  copper: "lab", hardware: "lab", "/hardware": "lab", lab: "lab", metal: "metal",
};

const table = (rows: [string, string][]) => (
  <dl className={styles.table}>
    {rows.map(([a, b]) => (
      <div key={a}>
        <dt>{a}</dt>
        <dd>{b}</dd>
      </div>
    ))}
  </dl>
);

/** Asks the 3D world how it is doing. It lives on another thread, so the answer takes a moment. */
function Top() {
  const [v, setV] = useState<Vitals | null>(null);
  useEffect(() => {
    const off = on("vitals", (seen) => {
      setV(seen);
      off();
    });
    emit("top");
    return off;
  }, []);
  if (document.documentElement.dataset.world !== "on") return "nothing. This browser is showing the page without the 3D.";
  const size = ([w, h]: [number, number]) => `${w} x ${h}`;
  return table([
    ["gpu", v?.gpu ?? "..."],
    ["display", v ? `${size(v.canvas)}, ${v.hz} Hz` : "..."],
    ["drawing", v ? `${size(v.scene)}, ${Math.round((100 * v.scene[0]) / v.canvas[0])}%` : "..."],
    ["frames", v ? `${v.fps} a second, ${(v.late * 100).toFixed(1)}% late` : "..."],
  ]);
}

function run(line: string): ReactNode {
  const [name, ...args] = line.trim().split(/\s+/);
  const arg = args.join(" ").toLowerCase();
  switch (name.toLowerCase()) {
    case "help":
    case "man":
      return table(HELP);
    case "whoami":
      return "you, hopefully about to hire someone.";
    case "ls":
      return "projects/  career.log  clients.log  hardware/  contact.txt";
    case "projects":
      return table(PROJECTS.map((p) => [p.bin, p.title]));
    case "open": {
      const p = PROJECTS.find((x) => x.bin === arg || x.title.toLowerCase() === arg);
      if (!p) return `open: ${arg || "nothing"}: no such project. Try: ${PROJECTS.map((x) => x.bin).join(", ")}`;
      if (!p.href) return `${p.title} runs in production for real schools, so the repo stays private.`;
      window.open(p.href, "_blank", "noreferrer");
      return `opening ${p.href}`;
    }
    case "career":
    case "journalctl":
      return table(CAREER.map((c) => [c.when, c.title]));
    case "clients":
      return VOICES.map((v) => <p key={v.name}>{`"${v.quote}" ${v.name}, ${v.role}`}</p>);
    case "lab":
      return table(PARTS.map((p) => [p.title, `${p.kind}. ${p.status}.`]));
    case "contact":
    case "mail":
      return <a href={`mailto:${EMAIL}`}>{EMAIL}</a>;
    case "cat":
      if (arg.startsWith("career")) return run("career");
      if (arg.startsWith("clients")) return run("clients");
      if (arg.startsWith("contact")) return run("contact");
      return `cat: ${arg || "nothing"}: no such file`;
    case "cd": {
      const to = LAYERS[arg || "~"];
      if (!to) return `cd: ${arg}: no such layer in the stack`;
      setTimeout(() => scrollToStop(to), 250);
      return `moving to ${arg || "the surface"}`;
    }
    case "fan":
      emit("part", { id: "fan", value: arg !== "off" });
      return `fan ${arg !== "off" ? "on" : "off"}. It's at U2, two parts down.`;
    case "sudo":
      return /hire/.test(arg) ? <a href={`mailto:${EMAIL}?subject=sudo%20hire%20felix`}>permission granted. Write to {EMAIL}</a> : "you are not in the sudoers file. Try: sudo hire felix";
    case "bankai":
      setTimeout(() => void import("@/lib/bankai").then((m) => m.bankai()), 120);
      return "scatter.";
    case "play":
    case "descent":
      setTimeout(() => emit("play", true), 300);
      return "falling.";
    case "top":
    case "htop":
      return <Top />;
    case "exit":
    case "logout":
      setTimeout(() => scrollToStop("lab"), 250);
      return "descending to L0 ...";
    case "rm":
      return "nice try.";
    case "echo":
      return args.join(" ");
    default:
      return `${name}: command not found. Type help.`;
  }
}

export default function TerminalSession({ children }: { children: ReactNode }) {
  const section = useRef<HTMLDivElement>(null);
  const log = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [cleared, setCleared] = useState(false);
  const [value, setValue] = useState("");
  const history = useRef<string[]>([]);
  const cursor = useRef(0);

  /* It types itself out once someone is there to read it, and hands over the prompt */
  useEffect(() => {
    const host = section.current!;
    const box = log.current!;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
      host.dataset.done = "true";
      return;
    }
    const rows = Array.from(box.querySelectorAll<HTMLElement>("[data-row]"));
    host.dataset.scripted = "true";
    let hurry = false;
    let stopped = false;
    let wake: () => void = () => {};
    const pause = (ms: number) =>
      new Promise<void>((done) => {
        if (hurry) return done();
        wake = done;
        setTimeout(done, ms);
      });
    const print = async () => {
      await pause(260);
      for (const [i, row] of rows.entries()) {
        if (stopped) return;
        row.dataset.on = "true";
        const over = row.offsetTop + row.offsetHeight + 72 - box.clientHeight;
        if (over > box.scrollTop) box.scrollTo({ top: over, behavior: hurry ? "auto" : "smooth" });
        if (row.dataset.row === "cmd") {
          const n = row.textContent!.length + 2;
          if (!hurry) row.animate([{ clipPath: "inset(0 100% 0 0)" }, { clipPath: "inset(0 -1ch 0 0)" }], { duration: n * 19, easing: `steps(${n})` });
          await pause(n * 19 + 130);
        } else await pause(rows[i + 1]?.dataset.row === "cmd" ? 230 : 95);
      }
      host.dataset.done = "true";
    };
    // Nobody should have to wait for an animation to use a terminal
    const skip = () => {
      hurry = true;
      wake();
    };
    const seen = new IntersectionObserver(
      ([e]) => {
        if (!e.isIntersecting) return;
        seen.disconnect();
        void print();
        host.addEventListener("pointerdown", skip, { once: true });
      },
      { threshold: 0.55 }
    );
    seen.observe(host);
    return () => {
      stopped = true;
      seen.disconnect();
      host.removeEventListener("pointerdown", skip);
    };
  }, []);

  useEffect(() => {
    if (entries.length || cleared) log.current!.scrollTo({ top: log.current!.scrollHeight });
  }, [entries, cleared]);

  const submit = (line: string) => {
    if (!line.trim()) return;
    history.current.push(line);
    cursor.current = history.current.length;
    setValue("");
    if (line.trim() === "clear") {
      setCleared(true);
      setEntries([]);
      return;
    }
    setEntries((e) => [...e, { cmd: line, out: run(line) }]);
  };

  return (
    <div ref={section} className={styles.tube} data-solid>
      <div ref={log} className={styles.log} onClick={() => !getSelection()?.toString() && input.current?.focus({ preventScroll: true })}>
        <div hidden={cleared}>{children}</div>
        <div role="log" aria-live="polite">
          {entries.map((e, i) => (
            <div key={i}>
              <p className={styles.cmd}>{e.cmd}</p>
              <div className={styles.out}>{e.out}</div>
            </div>
          ))}
        </div>
        <form
          className={styles.prompt}
          onSubmit={(e) => {
            e.preventDefault();
            submit(value);
          }}
        >
          <label className="sr" htmlFor="shell">
            Terminal. Type help for commands
          </label>
          <input
            id="shell"
            ref={input}
            value={value}
            placeholder="your turn. type help"
            autoComplete="off"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="go"
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
              e.preventDefault();
              const h = history.current;
              cursor.current = Math.max(0, Math.min(h.length, cursor.current + (e.key === "ArrowUp" ? -1 : 1)));
              setValue(h[cursor.current] ?? "");
            }}
          />
        </form>
      </div>
      <div className={styles.quick}>
        {["help", "projects", "clients", "sudo hire felix", "cd copper"].map((c) => (
          <button key={c} data-btn onClick={() => submit(c)}>
            {c}
          </button>
        ))}
      </div>
    </div>
  );
}
