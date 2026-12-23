import type { Boot } from "@/lib/boot";
import type { BootData } from "@/world/boot";
import type { V2 } from "@/world/route";

type Lane = { at: V2[]; sum: number[]; len: number; grown: number; speed: number; bare: boolean; ink: string; out: boolean; done: number };

/**
 * Sent to the browser as text and run on the spot, so it must not use
 * anything from outside its own braces, apart from the two helpers it is
 * handed.
 *
 * A circuit routes itself. Every bit of real progress lets go of the next
 * few traces, nearest the middle first, and they run until they are home.
 */
export function runBoot(s: BootData, offset: (path: V2[], d: number) => V2[], scale: (w: number, h: number) => number) {
  const root = document.documentElement;
  const el = document.getElementById("boot")!;
  const canvas = el.querySelector("canvas")!;
  const skip = el.querySelector("button")!;
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const pad = () => {
    const c = document.createElement("canvas");
    return [c, c.getContext("2d")!] as const;
  };
  const ctx = canvas.getContext("2d")!;
  // Finished traces are drawn once and kept. The other two are for light: a blur, and the pointer's lamp
  const [copper, keep] = pad();
  const [small, glow] = pad();
  const [spot, lamp] = pad();
  let seen = false;
  try {
    seen = !!sessionStorage.getItem("boot");
    sessionStorage.setItem("boot", "1");
  } catch {}

  const fill = (row: number[], from = 0, k = 1): V2[] => {
    const out: V2[] = [];
    for (let i = from; i < row.length; i += 2) out.push([row[i] * k, row[i + 1] * k]);
    return out;
  };
  const far = (p: V2) => Math.hypot(p[0] - s.x, p[1] - s.y);

  const view = scale(innerWidth, innerHeight) * 2;
  const seenAt = (q: V2) => Math.abs(q[0] - s.x) < innerWidth / view && Math.abs(q[1] - s.y) < innerHeight / view;
  const sorted = s.buses
    .map((b) => {
      const path = fill(b, 3, 0.001);
      if (far(path[path.length - 1]) < far(path[0])) path.reverse();
      return { b, path, d: far(path[0]), on: path.some(seenAt) };
    })
    .sort((a, b) => a.d - b.d);
  // The ones past the edge of the screen are dealt in among the rest, so the picture and the number finish together
  const [on, off] = [sorted.filter((r) => r.on), sorted.filter((r) => !r.on)];
  const rank = new Map([...on.map((r, i) => [r, i / on.length] as const), ...off.map((r, i) => [r, i / off.length] as const)]);
  const lanes: Lane[][] = sorted
    .sort((a, b) => rank.get(a)! - rank.get(b)!)
    .map(({ b, path }) =>
      Array.from({ length: b[0] }, (_, l) => {
        const at = offset(path, (l - (b[0] - 1) / 2) * s.lane);
        const sum = [0];
        for (let i = 1; i < at.length; i++) sum.push(sum[i - 1] + Math.hypot(at[i][0] - at[i - 1][0], at[i][1] - at[i - 1][1]));
        // The same spread of tones the world gives its copper
        const tone = 0.5 + 0.5 * ((((b[2] / 1000 + l * 0.037) * 13.7) % 1 + 1) % 1);
        const ink = b[1] ? `rgb(${[214, 98, 38].map((c) => Math.round(c * Math.sqrt(tone)))})` : "#182126";
        return { at, sum, len: sum[sum.length - 1], grown: 0, speed: 0, bare: !!b[1], ink, out: false, done: 0 };
      })
    );
  const all = lanes.flat();
  const total = all.reduce((n, l) => n + l.len, 0);

  let w = 0;
  let h = 0;
  let p = 0;
  let dpr = 1;
  const place = (c: CanvasRenderingContext2D) => c.setTransform(p * dpr, 0, 0, -p * dpr, (w / 2 - s.x * p) * dpr, (h / 2 + s.y * p) * dpr);
  /** The stretch of a lane between two distances along it. */
  const stretch = (c: CanvasRenderingContext2D, l: Lane, a: number, b: number) => {
    const spotAt = (d: number): V2 => {
      let i = 1;
      while (i < l.sum.length - 1 && l.sum[i] < d) i++;
      const t = Math.min(1, Math.max(0, (d - l.sum[i - 1]) / (l.sum[i] - l.sum[i - 1] || 1)));
      return [l.at[i - 1][0] + (l.at[i][0] - l.at[i - 1][0]) * t, l.at[i - 1][1] + (l.at[i][1] - l.at[i - 1][1]) * t];
    };
    const from = spotAt(a);
    c.moveTo(from[0], from[1]);
    for (let i = 1; i < l.sum.length; i++) if (l.sum[i] > a && l.sum[i] < b) c.lineTo(l.at[i][0], l.at[i][1]);
    const to = spotAt(b);
    c.lineTo(to[0], to[1]);
    return to;
  };
  /** Where a trace goes through to the other side. Copper whichever side it runs on. */
  const via = (c: CanvasRenderingContext2D, q: V2, l: Lane) => {
    for (const [r, ink] of [[l.bare ? 0.033 : 0.03, l.bare ? l.ink : "#ad4f1f"], [0.013, "#000"]] as const) {
      c.fillStyle = ink;
      c.beginPath();
      c.arc(q[0], q[1], r, 0, 7);
      c.fill();
    }
  };
  /** A ripple, where one has just gone through. */
  const hole = (c: CanvasRenderingContext2D, q: V2, r: number, ink: string) => {
    c.strokeStyle = ink;
    c.lineWidth = 0.02;
    c.beginPath();
    c.arc(q[0], q[1], r, 0, 7);
    c.stroke();
  };
  const lay = (c: CanvasRenderingContext2D, l: Lane) => {
    c.strokeStyle = l.ink;
    c.lineWidth = s.trace;
    c.lineCap = c.lineJoin = "round";
    c.beginPath();
    stretch(c, l, 0, l.grown);
    c.stroke();
    via(c, l.at[0], l);
    if (l.done) via(c, l.at[l.at.length - 1], l);
  };
  const fit = () => {
    dpr = Math.min(devicePixelRatio || 1, 2);
    w = canvas.clientWidth;
    h = canvas.clientHeight;
    p = scale(w, h);
    for (const c of [canvas, copper]) {
      c.width = Math.round(w * dpr);
      c.height = Math.round(h * dpr);
    }
    small.width = Math.ceil(w / 7);
    small.height = Math.ceil(h / 7);
    spot.width = spot.height = Math.round(p * 2.4 * dpr);
    place(keep);
    /* Where the parts will stand */
    keep.strokeStyle = "#2c3a41";
    keep.lineWidth = 0.014;
    keep.beginPath();
    for (const [x, y, fw, fh] of s.sites)
      for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        keep.moveTo(x + (a * fw) / 2, y + (b * fh) / 2 - b * 0.16);
        keep.lineTo(x + (a * fw) / 2, y + (b * fh) / 2);
        keep.lineTo(x + (a * fw) / 2 - a * 0.16, y + (b * fh) / 2);
      }
    keep.stroke();
    for (const l of all) if (l.done) lay(keep, l);
  };

  let step = 0;
  let part = 0;
  let since = performance.now();
  let shown = 0;
  let loose = 0;
  let full = 0;
  let out = "";
  let left = 0;
  let last = since;
  let stop = false;
  let hand: V2 | null = null;
  let pulses: { l: Lane; at: number }[] = [];

  const boot: Boot = {
    full: null,
    over: null,
    gone: false,
    seen,
    to(id, f = 0) {
      const i = s.steps.findIndex((x) => x[0] === id);
      if (i < step || (i === step && f <= part)) return;
      step = i;
      part = f;
      since = performance.now();
    },
    end() {
      if (boot.gone) return;
      boot.gone = true;
      root.removeAttribute("data-boot");
      boot.over?.();
    },
    leave(how) {
      if (out) return;
      out = el.dataset.out = how;
      left = performance.now();
      skip.hidden = true;
      if (how === "fall") {
        boot.end();
        // The world may be ready and waiting for a circuit that is not going to be finished
        boot.full?.();
        boot.full = null;
      } else setTimeout(boot.end, 6000);
      setTimeout(() => {
        stop = el.hidden = true;
      }, how === "fall" ? 1000 : 400);
    },
  };
  window.__boot = boot;

  /** The count, in copper: three lanes to a stroke. */
  const count = (n: number, dim: number) => {
    const k = 0.15;
    const text = String(n);
    const wide = (text.length * 2 + (text.length - 1) * 1.25) * k;
    ctx.strokeStyle = "#dff1f8";
    ctx.lineWidth = s.trace * 0.86;
    ctx.lineCap = "butt";
    ctx.lineJoin = "miter";
    ctx.globalAlpha = dim;
    ctx.beginPath();
    Array.from(text).forEach((ch, i) => {
      for (const row of s.digits[+ch]) {
        const path = fill(row).map(([x, y]) => [s.x - wide / 2 + (i * 3.25 + x) * k, s.y + (y - 2) * k] as V2);
        for (const d of [-0.052, 0, 0.052]) offset(path, d).forEach((q, j) => (j ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1])));
      }
    });
    ctx.stroke();
    ctx.globalAlpha = 1;
  };

  const frame = (now: number) => {
    if (stop) return;
    requestAnimationFrame(frame);
    // While the driver builds shaders, frames come late. Late is bad enough, so at least it is never slow too
    const dt = Math.max(0, Math.min(0.25, (now - last) / 1000));
    last = now;
    if (canvas.clientWidth !== w || canvas.clientHeight !== h) fit();

    /* Between two milestones it creeps, but it never claims the next one early */
    const from = s.steps[step][1];
    const next = s.steps[step + 1]?.[1] ?? 1;
    const base = from + (next - from) * part;
    const goal = base + (next - base) * 0.75 * (1 - Math.exp(-Math.max(0, now - since) / 1400));
    // Fast enough to watch at first; once everything is in, nobody should wait for the show
    shown = Math.max(shown, Math.min(goal, shown + dt / (seen ? 0.5 : from === 1 ? 0.6 : 1.3)));
    const due = shown > 0.999 ? lanes.length : Math.floor(shown * lanes.length);
    for (; loose < due; loose++)
      lanes[loose].forEach((l) => {
        l.out = true;
        l.speed = 2.5;
      });

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = "source-over";
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    let sum = 0;
    const running: Lane[] = [];
    for (const l of all) {
      if (l.out && !l.done) {
        // Long ones have further to go, so they are allowed to hurry
        l.speed += dt * (9 + l.len * 5);
        l.grown = calm ? l.len : Math.min(l.len, l.grown + l.speed * dt);
        if (l.grown === l.len) {
          l.done = now;
          lay(keep, l);
        }
      }
      if (l.out && (!l.done || now - l.done < 420)) running.push(l);
      sum += l.grown;
    }
    ctx.drawImage(copper, 0, 0);

    /* Fresh copper is still hot */
    place(ctx);
    ctx.lineCap = ctx.lineJoin = "round";
    if (!calm)
      for (const l of running) {
        if (!l.done) lay(ctx, l);
        const cool = l.done ? 1 - (now - l.done) / 420 : 1;
        const hot = (long: number, ink: string, k: number) => {
          ctx.strokeStyle = ink;
          ctx.globalAlpha = cool * k;
          ctx.lineWidth = s.trace * (l.bare ? 1 : 0.8);
          ctx.beginPath();
          const q = stretch(ctx, l, Math.max(0, l.grown - long * (l.done ? cool : 1)), l.grown);
          ctx.stroke();
          return q;
        };
        hot(1.1, l.bare ? "#ff8137" : "#5d7f8c", l.bare ? 0.6 : 0.35);
        hot(0.5, l.bare ? "#ffcb8d" : "#9cc3d2", l.bare ? 0.8 : 0.5);
        const q = hot(0.12, "#f4fbff", l.bare ? 1 : 0.7);
        if (l.done) hole(ctx, q, 0.026 + (1 - cool) * 0.09, "#f4fbff");
      }
    /* On a slow line there is time to test what has been laid so far */
    if (!calm && !full && running.length < 5 && pulses.length < 4 && Math.random() < dt * 5) {
      const ready = all.filter((l) => l.done && l.bare && l.len > 0.5 && l.at.some(seenAt));
      if (ready.length) pulses.push({ l: ready[Math.floor(Math.random() * ready.length)], at: 0 });
    }
    pulses = pulses.filter((q) => (q.at += dt * 4.5) < q.l.len + 0.6);
    for (const { l, at } of pulses)
      for (const [long, ink] of [[0.6, "#ff9a55"], [0.16, "#ffe9d2"]] as const) {
        if (at - long >= l.len) continue;
        ctx.strokeStyle = ink;
        ctx.globalAlpha = 0.9;
        ctx.lineWidth = s.trace;
        ctx.beginPath();
        stretch(ctx, l, Math.max(0, at - long), Math.min(l.len, at));
        ctx.stroke();
      }
    ctx.globalAlpha = 1;

    const done = sum >= total * 0.9999;
    if (done && !full) full = now;
    // Once it is home the number has nothing left to say
    const dim = full ? Math.max(0, 1 - (now - full) / 170) : 1;
    if (dim > 0) count(done ? 100 : Math.floor((sum / total) * 100), dim);
    if (done && now - full > 170 && boot.full) {
      boot.full();
      boot.full = null;
    }

    /* A lamp under the pointer */
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = "lighter";
    if (hand && !out) {
      const r = spot.width / 2;
      const x = hand[0] * dpr - r;
      const y = hand[1] * dpr - r;
      lamp.globalCompositeOperation = "copy";
      lamp.drawImage(copper, -x, -y);
      const g = lamp.createRadialGradient(r, r, 0, r, r, r);
      g.addColorStop(0, "rgba(223,241,248,0.95)");
      g.addColorStop(1, "rgba(156,195,210,0)");
      lamp.globalCompositeOperation = "source-in";
      lamp.fillStyle = g;
      lamp.fillRect(0, 0, r * 2, r * 2);
      ctx.drawImage(spot, x, y);
    }
    glow.globalCompositeOperation = "copy";
    glow.imageSmoothingQuality = "medium";
    glow.drawImage(canvas, 0, 0, small.width, small.height);
    ctx.globalAlpha = 0.5;
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(small, 0, 0, canvas.width, canvas.height);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";

    /* Leaving without a world to hand over to: the current burns a way through from the middle */
    if (out === "fall" && !calm) {
      const t = Math.min(1, (now - left) / 850);
      const r = Math.pow(t, 2.2) * Math.hypot(w, h) * 0.62 * dpr;
      const [x, y] = [(w / 2) * dpr, (h / 2) * dpr];
      ctx.globalCompositeOperation = "destination-out";
      ctx.beginPath();
      ctx.arc(x, y, r, 0, 7);
      ctx.fill();
      ctx.globalCompositeOperation = "source-over";
      ctx.lineWidth = (2 + 26 * t) * dpr;
      ctx.strokeStyle = `rgba(255,129,55,${0.5 * (1 - t)})`;
      ctx.stroke();
      ctx.lineWidth = 2.5 * dpr;
      ctx.strokeStyle = `rgba(255,236,214,${1 - t * t})`;
      ctx.stroke();
    }
  };

  addEventListener("pointermove", (e) => void (hand = [e.clientX, e.clientY]), { passive: true });

  root.dataset.boot = "on";
  // On a very bad line, reading beats watching
  setTimeout(() => !out && (skip.dataset.on = ""), 5000);
  skip.onclick = () => boot.leave("fall");
  const enough = () => {
    // Nothing moves in a background tab. Whoever opened it there has not started waiting yet
    if (document.hidden) return void setTimeout(enough, 4000);
    // The scripts never came. Text that waits for them would wait forever
    if (!out && !step) root.removeAttribute("data-js");
    boot.leave("fall");
  };
  setTimeout(() => step || enough(), 9000);
  setTimeout(enough, 15000);
  fit();
  frame(last);
}
