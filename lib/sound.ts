import { emit, on } from "./bus";

/**
 * Recorded foley, not synth beeps: real glass, real steel, real switches.
 * One file, cut into clips. Sources are CC0 packs by rubberduck on
 * OpenGameArt; see public/sounds/CREDITS.txt.
 * Times are seconds after the marker click at the head of the file.
 */
const CLIPS = {
  crack1: [0.2001, 0.332],
  crack2: [0.622, 0.389],
  crack3: [1.1012, 0.34],
  shatter1: [1.5317, 0.469],
  shatter2: [2.0902, 0.916],
  shards1: [3.096, 0.304],
  shards2: [3.4905, 0.464],
  shards3: [4.0447, 0.501],
  tick: [4.6354, 0.126],
  click: [4.851, 0.298],
  thock: [5.2391, 0.266],
  gem: [5.5951, 0.21],
  ping: [5.8954, 0.287],
  spring: [6.2722, 0.391],
  slam: [6.753, 0.343],
  thud: [7.186, 0.25],
  boom: [7.5256, 0.925],
  sheet1: [8.5411, 0.322],
  sheet2: [8.9529, 0.435],
  sheet3: [9.478, 0.527],
  blade1: [10.0953, 0.228],
  blade2: [10.4133, 0.275],
  blade3: [10.7782, 0.269],
  fire: [11.1374, 1.165],
  whoosh: [12.3927, 0.503],
  chain: [12.9855, 0.739],
  relay: [13.8142, 0.453],
  bed: [14.3571, 6.224],
} as const;

type Clip = keyof typeof CLIPS;
type Shot = { gain?: number; rate?: number; pan?: number; room?: number; after?: number; cut?: number; low?: number; reverse?: boolean };

let ctx: AudioContext | null = null;
let foley: AudioBuffer | null = null;
let backwards: AudioBuffer | null = null;
let head = 0;
let master: GainNode;
let dry: GainNode;
let room: GainNode;
let on_ = false;
let heat = 0;

const rand = (a: number, b: number) => a + Math.random() * (b - a);
const pick = <T,>(...x: T[]) => x[Math.floor(Math.random() * x.length)];

/* ------------------------------------------------------------- plumbing */

/** A room made of noise: dense, dark in the tail, wider than it is long. */
function impulse(seconds: number) {
  const n = Math.floor(ctx!.sampleRate * seconds);
  const b = ctx!.createBuffer(2, n, ctx!.sampleRate);
  for (let c = 0; c < 2; c++) {
    const d = b.getChannelData(c);
    let low = 0;
    for (let i = 0; i < n; i++) {
      const t = i / n;
      const bright = 0.75 * Math.pow(1 - t, 2.4) + 0.04;
      low += ((Math.random() * 2 - 1) - low) * bright;
      const early = i < ctx!.sampleRate * 0.06 && Math.random() < 0.004 ? rand(-1.6, 1.6) : 0;
      d[i] = (low * Math.pow(1 - t, 3.1) + early * (1 - t)) * Math.min(1, i / 180);
    }
  }
  return b;
}

async function setup() {
  ctx = new AudioContext({ latencyHint: "interactive" });
  master = ctx.createGain();
  master.gain.value = 0;
  const glue = ctx.createDynamicsCompressor();
  glue.threshold.value = -15;
  glue.ratio.value = 3.2;
  glue.attack.value = 0.004;
  glue.release.value = 0.2;
  dry = ctx.createGain();
  room = ctx.createGain();
  const space = ctx.createConvolver();
  space.buffer = impulse(3.1);
  // Keep the reverb out of the bass, or everything turns to fog
  const thin = ctx.createBiquadFilter();
  thin.type = "highpass";
  thin.frequency.value = 190;
  room.connect(thin).connect(space).connect(glue);
  dry.connect(glue);
  const ceiling = ctx.createDynamicsCompressor();
  ceiling.threshold.value = -4;
  ceiling.knee.value = 0;
  ceiling.ratio.value = 20;
  ceiling.attack.value = 0.001;
  ceiling.release.value = 0.09;
  glue.connect(master).connect(ceiling).connect(ctx.destination);

  const raw = await fetch("/sounds/foley.mp3").then((r) => r.arrayBuffer());
  foley = await ctx.decodeAudioData(raw);
  // Decoders pad MP3s differently, so find the marker click and measure from there
  const d = foley.getChannelData(0);
  const limit = Math.floor(foley.sampleRate * 0.28);
  let peak = 0;
  for (let i = 0; i < limit; i++) if (Math.abs(d[i]) > Math.abs(d[peak])) peak = i;
  head = peak / foley.sampleRate;
  backwards = ctx.createBuffer(1, foley.length, foley.sampleRate);
  backwards.copyToChannel(Float32Array.from(d).reverse(), 0);
}

function shot(name: Clip, o: Shot = {}) {
  if (!on_ || !foley || !ctx) return;
  const [at, length] = CLIPS[name];
  const { gain = 0.5, rate = 1, pan = 0, room: wet = 0.18, after = 0, cut, low, reverse } = o;
  const t = ctx.currentTime + after;
  const src = ctx.createBufferSource();
  src.buffer = reverse ? backwards : foley;
  src.playbackRate.value = rate;
  let tail: AudioNode = src;
  const filter = (type: BiquadFilterType, f: number) => {
    const n = ctx!.createBiquadFilter();
    n.type = type;
    n.frequency.value = f;
    tail = tail.connect(n);
  };
  if (cut) filter("highpass", cut);
  if (low) filter("lowpass", low);
  const g = ctx.createGain();
  g.gain.value = gain * 1.85;
  const p = ctx.createStereoPanner();
  p.pan.value = Math.max(-1, Math.min(1, pan));
  tail.connect(g).connect(p);
  p.connect(dry);
  if (wet > 0) {
    const send = ctx.createGain();
    send.gain.value = wet;
    p.connect(send).connect(room);
  }
  const from = reverse ? foley.duration - (head + at + length) : head + at;
  src.start(t, Math.max(0, from), length);
}

const OVERTONES = Float32Array.from({ length: 1024 }, (_, i) => {
  const x = (i / 1023) * 2 - 1;
  return Math.tanh(x * 3.2) * 0.8 + 0.22 * Math.sin(x * 9);
});

/** Sub-bass weight under an impact. The only thing here that is not a recording. */
function weight(from: number, to: number, seconds: number, gain: number, after = 0) {
  if (!on_ || !ctx) return;
  const t = ctx.currentTime + after;
  const o = ctx.createOscillator();
  o.frequency.setValueAtTime(from, t);
  o.frequency.exponentialRampToValueAtTime(to, t + seconds * 0.7);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(gain * 0.42, t + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0008, t + seconds);
  // Small speakers cannot play the note, so give them its overtones and let the ear fill it in
  const fold = ctx.createWaveShaper();
  fold.curve = OVERTONES;
  o.connect(fold).connect(g).connect(dry);
  o.start(t);
  o.stop(t + seconds + 0.05);
}

/* ------------------------------------------------------------- ambience */

type Air = { wind: GainNode; tone: BiquadFilterNode; hum: GainNode; bed: GainNode; bedTone: BiquadFilterNode };
let air: Air | null = null;
let grains = 0;
let rush = 0;

/** Cold air at the surface, mains hum at the bottom, and everything between. */
function ambience() {
  const c = ctx!;
  const noise = c.createBuffer(1, c.sampleRate * 6, c.sampleRate);
  const d = noise.getChannelData(0);
  let brown = 0;
  for (let i = 0; i < d.length; i++) {
    brown = (brown + 0.04 * (Math.random() * 2 - 1)) / 1.04;
    d[i] = brown * 5;
  }
  // Fold the end over the start so the loop has no seam
  const n = c.sampleRate;
  for (let i = 0; i < n; i++) d[i] = d[i] * (i / n) + d[d.length - n + i] * (1 - i / n);
  const w = c.createBufferSource();
  w.buffer = noise;
  w.loop = true;
  w.loopEnd = 5;
  const tone = c.createBiquadFilter();
  tone.type = "bandpass";
  tone.Q.value = 0.55;
  tone.frequency.value = 900;
  const wind = c.createGain();
  wind.gain.value = 0;
  w.connect(tone).connect(wind).connect(dry);
  wind.connect(room);
  w.start();

  const hum = c.createGain();
  hum.gain.value = 0;
  const dull = c.createBiquadFilter();
  dull.type = "lowpass";
  dull.frequency.value = 900;
  // 50Hz, because Lagos, with the harmonics a transformer really has
  [[50, 0.16], [100, 0.7], [150.2, 0.26], [200, 0.55], [300.4, 0.3], [400, 0.22], [600.5, 0.1]].forEach(([f, a]) => {
    const o = c.createOscillator();
    o.type = f > 250 ? "triangle" : "sine";
    o.frequency.value = f;
    o.detune.value = rand(-5, 5);
    const g = c.createGain();
    g.gain.value = a;
    o.connect(g).connect(dull);
    o.start();
  });
  dull.connect(hum).connect(dry);

  // The recorded drone, two overlapping passes so it never audibly loops
  const bed = c.createGain();
  bed.gain.value = 0;
  const bedTone = c.createBiquadFilter();
  bedTone.type = "lowpass";
  bedTone.frequency.value = 700;
  bedTone.connect(bed).connect(dry);
  bed.connect(room);
  const [at, length] = CLIPS.bed;
  const pass = () => {
    if (!on_) return void setTimeout(pass, 1000);
    const src = c.createBufferSource();
    src.buffer = foley;
    const rate = 0.92 - heat * 0.36;
    src.playbackRate.value = rate;
    const g = c.createGain();
    const span = length / rate;
    const t = c.currentTime;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(1, t + span * 0.4);
    g.gain.linearRampToValueAtTime(0, t + span);
    src.connect(g).connect(bedTone);
    src.start(t, head + at, length);
    setTimeout(pass, span * 560);
  };
  pass();
  air = { wind, tone, hum, bed, bedTone };

  // Small events nobody will notice, and everybody would miss
  const speck = () => {
    grains = window.setTimeout(speck, rand(900, 5200));
    if (!on_ || document.hidden) return;
    if (heat < 0.45) shot(pick("shards1", "gem", "shards3"), { gain: rand(0.012, 0.035), rate: rand(0.32, 0.62), pan: rand(-0.9, 0.9), room: 0.9, cut: 500 });
    else for (let i = 0; i < 1 + Math.random() * 4; i++) shot("tick", { gain: rand(0.008, 0.03), rate: rand(1.4, 2.6), pan: rand(-0.7, 0.7), room: 0.25, cut: 2600, after: i * rand(0.03, 0.12) });
  };
  speck();
}

function mood() {
  if (!air || !ctx) return;
  const t = ctx.currentTime;
  const green = document.documentElement.dataset.beat === "shell";
  air.wind.gain.setTargetAtTime((0.05 * (1 - heat) + 0.012 + rush * 0.17) * (green ? 0.3 : 1), t, rush > 0.05 ? 0.09 : 0.7);
  air.tone.frequency.setTargetAtTime(420 + (1 - heat) * 750 + rush * 1900, t, 0.16);
  air.hum.gain.setTargetAtTime(green ? 0.042 : Math.pow(heat, 1.6) * 0.036, t, 1.4);
  air.bed.gain.setTargetAtTime(green ? 0.03 : 0.13, t, 1.8);
  air.bedTone.frequency.setTargetAtTime(380 + (1 - heat) * 900, t, 1.8);
}

/* ------------------------------------------------------------- the score */

const PENTATONIC = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24];
const note = (step: number) => Math.pow(2, PENTATONIC[Math.min(step, PENTATONIC.length - 1)] / 12);

function glass(size: number, pan = 0) {
  shot(pick("crack1", "crack2", "crack3"), { gain: 0.34 + size * 0.3, rate: rand(0.86, 1.12), pan, room: 0.3 });
  shot("shards2", { gain: 0.1 + size * 0.16, rate: rand(0.9, 1.2), pan: pan + 0.2, room: 0.5, after: 0.07 });
  if (size > 0.6) weight(120, 42, 0.32, 0.4);
}

function shatter(size = 1) {
  shot("shatter2", { gain: 0.5 * size, rate: 0.82, room: 0.45 });
  shot("shatter1", { gain: 0.42 * size, rate: 1, pan: -0.35, room: 0.4, after: 0.03 });
  shot("boom", { gain: 0.3 * size, rate: 0.9, low: 260, room: 0.2 });
  for (let i = 0; i < 7; i++) shot(pick("shards1", "shards2", "shards3"), { gain: rand(0.05, 0.2) * size, rate: rand(0.8, 1.5), pan: rand(-1, 1), room: 0.7, after: 0.14 + i * rand(0.06, 0.16) });
}

function listen() {
  on("touch", (kind) => {
    if (kind === "hover") shot("tick", { gain: 0.028, rate: rand(1.75, 1.95), cut: 1800, room: 0.08 });
    else {
      shot("tick", { gain: 0.34, rate: rand(0.94, 1.02), room: 0.14 });
      shot("thock", { gain: 0.15, rate: 1.25, low: 900, room: 0.1 });
    }
  });
  on("press", () => {
    shot("click", { gain: 0.26, rate: rand(1.12, 1.2), room: 0.08 });
    shot("thock", { gain: 0.24, rate: rand(0.92, 0.98), room: 0.06 });
  });
  on("release", () => shot("tick", { gain: 0.09, rate: 1.4, room: 0.05 }));
  on("crack", () => !document.documentElement.hasAttribute("data-playing") && glass(0.7));

  on("part", ({ id, value }) => {
    if (id === "deck") {
      shot("relay", { gain: 0.5, rate: 0.82, room: 0.5 });
      weight(48, 96, 1.5, 0.22, 0.08);
      [0, 2, 4, 5].forEach((n, i) => shot("gem", { gain: 0.09, rate: note(n) * 0.5, room: 0.9, after: 0.2 + i * 0.11, pan: i * 0.3 - 0.45 }));
    } else if (id === "fan") {
      shot("click", { gain: 0.4, rate: 0.9 });
      if (value !== false) shot("whoosh", { gain: 0.3, rate: 0.55, low: 900, room: 0.4, after: 0.1 });
    } else if (id === "plant") {
      if (typeof value !== "number" || Math.random() < 0.16) shot("gem", { gain: 0.07, rate: rand(0.4, 0.9), low: 1800, room: 0.8 });
    } else if (id === "coil") {
      if (value === false) return;
      // Current looking for the short way home, for as long as they hold it
      shot("relay", { gain: 0.42, rate: 1.1, room: 0.2 });
      weight(52, 240, 1.7, 0.16, 0.05);
    } else if (id === "adder") {
      shot("click", { gain: 0.42, rate: rand(0.98, 1.06), room: 0.12 });
    }
  });

  let held = 0;
  on("pad", (s) => {
    const fresh = s.held & ~held;
    if (fresh) {
      shot("click", { gain: 0.3, rate: rand(1.2, 1.32), room: 0.06 });
      shot("thock", { gain: 0.2, rate: 1.1, room: 0.05 });
      // Down the wire, into the box, and out of the other side as something else
      const n = 31 - Math.clz32(fresh);
      shot("ping", { gain: 0.09, rate: note(n % 5) * 0.72, room: 0.9, after: 0.17, pan: 0.35 });
    } else if (held & ~s.held) shot("tick", { gain: 0.08, rate: 1.5, room: 0.05 });
    held = s.held;
  });
  let volts = 0;
  on("volts", (v) => {
    if (v > volts && Math.random() < 0.34) shot(pick("crack1", "crack2", "crack3"), { gain: rand(0.03, 0.09) * (0.5 + v / 400), rate: rand(1.7, 2.9), pan: rand(-0.3, 0.1), room: 0.35 });
    volts = v;
  });
  on("shot", ({ kind, power, long }) => {
    if (kind === "switch") {
      shot("relay", { gain: 0.5 * power, rate: 0.7, room: 0.4 });
      // Slow motion has a sound, and everybody knows what it is
      weight(120, 34, long + 0.2, 0.5 * power);
      for (let i = 0; i < 5; i++) shot("thock", { gain: 0.32 * power, rate: 0.55 + i * 0.09, low: 700, room: 0.5, after: long * Math.sqrt((i + 0.6) / 5.4) });
      return;
    }
    shot("spring", { gain: 0.6 * power, rate: 0.8, room: 0.6 });
    shot("slam", { gain: 0.35 + 0.5 * power, rate: 0.85, room: 0.6 });
    shot("boom", { gain: 0.7 * power, rate: 0.75, room: 0.5 });
    weight(140, 30, 0.7, 0.75 * power);
  });

  on("game", (e) => {
    const pan = (e.x / 128 - 0.5) * 1.3;
    if (e.kind === "start") {
      shot("relay", { gain: 0.4, rate: 0.95, room: 0.4 });
      shot("whoosh", { gain: 0.4, rate: 0.65, room: 0.5, after: 0.05 });
    } else if (e.kind === "pass") shot("tick", { gain: 0.1, rate: 0.9 + e.value * 0.007, pan, room: 0.1 });
    else if (e.kind === "close") {
      shot("blade2", { gain: 0.15, rate: 1.5, pan, room: 0.3 });
      shot("gem", { gain: 0.13, rate: note(e.value), pan, room: 0.4 });
    } else if (e.kind === "charge") shot("gem", { gain: 0.24, rate: note(e.value), pan, room: 0.4 });
    else if (e.kind === "ready") [0, 2, 4].forEach((n, i) => shot("gem", { gain: 0.2, rate: note(n + 5), pan, room: 0.7, after: i * 0.06 }));
    else if (e.kind === "burn") {
      shot("fire", { gain: 0.6, rate: 1.05, room: 0.35 });
      weight(90, 46, 1.1, 0.35);
    } else if (e.kind === "smash") {
      shot(pick("crack2", "crack3"), { gain: 0.3, rate: rand(0.9, 1.2), pan, room: 0.3 });
      shot("thud", { gain: 0.4, rate: 1.1, pan });
    } else if (e.kind === "hit") {
      glass(1, pan);
      shot("thud", { gain: 0.7, rate: 0.85, pan });
    } else if (e.kind === "zone") {
      shot("sheet3", { gain: 0.3, rate: 0.6, room: 0.9 });
      weight(70, 55, 1.2, 0.3);
    } else if (e.kind === "over") {
      shatter(0.9);
      weight(110, 26, 1.8, 0.5);
    } else if (e.kind === "won") {
      shot("boom", { gain: 0.6, rate: 0.7, room: 0.7 });
      [0, 2, 4, 5, 7, 9].forEach((n, i) => shot("ping", { gain: 0.14, rate: note(n) * 0.5, room: 1, after: 0.1 + i * 0.13, pan: Math.sin(i * 2) * 0.6 }));
    }
  });

  on("senbon", (phase) => {
    if (phase === "sword") {
      // The cut, then nothing at all
      shot("blade3", { gain: 0.7, rate: 0.78, room: 0.6 });
      shot("blade1", { gain: 0.5, rate: 0.6, room: 0.9, after: 0.03 });
      shot("ping", { gain: 0.16, rate: 0.62, room: 1, after: 0.05 });
      duck(0.12, 0.3);
    } else if (phase === "sink") {
      weight(62, 24, 3.2, 0.9);
      shot("boom", { gain: 0.42, rate: 0.5, low: 320, room: 0.9 });
      shot("gem", { gain: 0.2, rate: 0.26, low: 900, room: 1 });
    } else if (phase === "rise") {
      for (let i = 0; i < 13; i++) {
        const t = 0.1 + i * 0.107;
        const side = i % 2 ? 0.8 : -0.8;
        const far = 1 - i * 0.055;
        shot(pick("sheet1", "sheet2", "sheet3"), { gain: 0.3 * far, rate: rand(0.42, 0.56), pan: side * far, room: 0.7, after: t });
        shot(pick("blade1", "blade2"), { gain: 0.24 * far, rate: rand(0.6, 0.8), pan: side * far, room: 0.8, after: t + 0.05 });
        weight(56, 38, 0.4, 0.3 * far, t);
      }
    } else if (phase === "scatter") {
      shatter(0.6);
      for (let i = 0; i < 26; i++) shot(pick("chain", "shards1", "shards3", "shards2"), { gain: rand(0.03, 0.12), rate: rand(0.7, 1.9), pan: rand(-1, 1), room: 0.9, after: Math.pow(Math.random(), 0.7) * 2.4 });
      duck(1, 1.6);
    } else if (phase === "strike") {
      shot(pick("blade1", "blade2", "blade3"), { gain: 0.6, rate: rand(0.75, 1), pan: rand(-0.4, 0.4), room: 0.6 });
      for (let i = 0; i < 6; i++) shot("chain", { gain: 0.1, rate: rand(1, 1.8), pan: rand(-1, 1), room: 0.7, after: rand(0.02, 0.3) });
      weight(100, 40, 0.4, 0.4);
    } else if (phase === "gather") {
      shot("fire", { gain: 0.5, rate: 0.6, reverse: true, room: 0.6 });
      shot("whoosh", { gain: 0.5, rate: 0.35, reverse: true, room: 0.6, after: 0.5 });
      shot("ping", { gain: 0.24, rate: 0.5, room: 1, after: 1.95 });
      weight(40, 160, 1.9, 0.35);
    }
  });

  on("beat", (b) => {
    const was = heat;
    heat = b.heat;
    if (b.id === "break") shatter(0.75);
    else if (b.id === "shell") shot("relay", { gain: 0.34, rate: 0.7, room: 0.3 });
    else if (b.id === "metal") {
      shot("sheet2", { gain: 0.3, rate: 0.34, room: 1 });
      weight(58, 36, 2.2, 0.4);
    } else if (Math.abs(was - heat) > 0.02) shot("whoosh", { gain: 0.09, rate: 0.6 + heat * 0.2, low: 1400, room: 0.5, pan: rand(-0.4, 0.4) });
    mood();
  });
}

/** Pull the ambience down so a silence can land, and let it back. */
function duck(to: number, seconds: number) {
  if (!air || !ctx) return;
  for (const g of [air.wind, air.hum, air.bed]) g.gain.setTargetAtTime(to === 1 ? 0.06 : 0.002, ctx.currentTime, seconds / 3);
  if (to === 1) setTimeout(mood, seconds * 1000);
}

/* ------------------------------------------------------------- on and off */

export async function setSound(value: boolean) {
  on_ = value;
  if (value && !ctx) {
    await setup();
    listen();
    ambience();
    let last = scrollY;
    // Falling makes wind
    const wind = () => {
      const v = Math.min(1, Math.abs(scrollY - last) / (innerHeight * 0.09));
      last = scrollY;
      const next = rush + (v - rush) * (v > rush ? 0.3 : 0.07);
      if (Math.abs(next - rush) > 0.001) {
        rush = next < 0.004 ? 0 : next;
        mood();
      }
      requestAnimationFrame(wind);
    };
    requestAnimationFrame(wind);
    document.addEventListener("visibilitychange", () => fade(document.hidden || !on_ ? 0 : 0.9, 0.4));
  }
  if (value) {
    await ctx!.resume();
    fade(0.9, 0.9);
    mood();
    shot("relay", { gain: 0.3, rate: 0.9, room: 0.6 });
    shot("ping", { gain: 0.12, rate: 0.56, room: 1, after: 0.08 });
  } else {
    fade(0, 0.35);
    clearTimeout(grains);
  }
  emit("sound", value);
}

function fade(to: number, seconds: number) {
  if (ctx) master.gain.setTargetAtTime(to, ctx.currentTime, seconds / 3);
}
