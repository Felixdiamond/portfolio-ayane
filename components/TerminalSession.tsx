"use client";

import { type ReactNode, useEffect, useRef, useState } from "react";
import { CAREER, EMAIL, PARTS, PROJECTS, VOICES } from "@/data";
import { emit } from "@/lib/bus";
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

  /* Scrolling prints the session, row by row */
  useEffect(() => {
    const host = section.current!;
    const box = log.current!;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
      host.dataset.done = "true";
      return;
    }
    const rows = Array.from(box.querySelectorAll<HTMLElement>("[data-row]"));
    host.dataset.scripted = "true";
    let shown = -1;
    let frame = 0;
    const update = () => {
      frame = 0;
      const parent = host.parentElement!;
      const r = parent.getBoundingClientRect();
      const p = Math.min(1, Math.max(0, (-r.top + innerHeight * 0.25) / Math.max(1, r.height - innerHeight * 1.45)));
      const n = Math.round(p * rows.length);
      if (n === shown) return;
      shown = n;
      rows.forEach((row, i) => (row.dataset.on = String(i < n)));
      host.dataset.done = String(n >= rows.length);
      const last = rows[Math.max(0, n - 1)];
      const over = last.offsetTop + last.offsetHeight + 72 - box.clientHeight;
      box.scrollTo({ top: Math.max(0, over), behavior: "smooth" });
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    update();
    addEventListener("scroll", onScroll, { passive: true });
    addEventListener("resize", onScroll);
    return () => {
      removeEventListener("scroll", onScroll);
      removeEventListener("resize", onScroll);
      cancelAnimationFrame(frame);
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
