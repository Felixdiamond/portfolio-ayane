/** Frames to look back over before making up its mind. */
const LOOK = 40;
/** Beyond this many a second, extra frames are only worth having if they are free. */
const PLENTY = 90;
/** Slower than this and it stops being a film. */
const SLOWEST = 34;

/** What a frame costs, as a share of one with this many pixels. Part of it is the same at any size. */
const FULL = 2.9e6;
const cost = (pixels: number) => 0.28 + (0.72 * pixels) / FULL;

/**
 * How often to draw, and how finely. An even rhythm beats a high number: 72
 * frames a second that all arrive on time look better than a hundred that do
 * not, so it only ever draws on every nth refresh of the screen.
 *
 * It knows nothing about three, so it can be tried on screens nobody here owns.
 */
export class Pace {
  /** Draw on every nth refresh. */
  every = 1;
  /** How long the screen takes to refresh, in ms. */
  period = 1000 / 60;
  private gaps: number[] = [];
  private drawn: number[] = [];
  private since = 0;
  private calm = 0;
  private spare = 0;
  /** The rhythm that has already been tried and failed. */
  private broken = 0;
  /** Set once the screen's own rhythm is known. */
  private set = false;
  /** What it was like before the last cut, to tell whether cutting helps at all. */
  private before: { dpr: number; took: number } | null = null;

  constructor(
    public dpr: number,
    private max: number,
    private min: number
  ) {}

  /** A different window, so different limits. */
  fit(max: number, min: number) {
    this.max = max;
    this.min = min;
    this.dpr = Math.min(max, Math.max(min, this.dpr));
    this.start();
  }

  /** Forget what has been seen: it was before something changed. */
  start() {
    this.drawn.length = 0;
    this.calm = this.spare = 0;
    // The first few after a change always run late
    this.since = -6;
  }

  get wanted() {
    return this.every * this.period;
  }

  /** The screen refreshed. Only listens; says nothing about drawing. */
  listen(ms: number) {
    if (ms < 2 || ms > 100) return;
    this.gaps.push(ms);
    if (this.gaps.length > 60) this.gaps.shift();
    if (this.gaps.length < 12) return;
    // Late ones only ever come out longer, so the short end is the truth, and the shortest yet the whole truth
    const sorted = [...this.gaps].sort((a, b) => a - b);
    const period = sorted[Math.floor(sorted.length * 0.2)];
    if (this.set && period > this.period * 0.93) return;
    this.period = period;
    this.every = Math.max(1, Math.ceil(1000 / PLENTY / period - 0.1));
    this.set = true;
    this.start();
  }

  /** Whether to draw on this refresh, `ms` after the last one drawn. Goes by the clock: a busy machine skips refreshes too. */
  beat(ms: number) {
    return ms > this.wanted - this.period / 2;
  }

  /** From what a frame of this many pixels takes, pick a size that leaves some room. */
  aim(ms: number, pixels: number, view: number) {
    const room = (this.wanted * 0.7 * cost(pixels)) / ms;
    const fits = (FULL * (room - 0.28)) / 0.72;
    this.dpr = Math.min(this.max, Math.max(this.min, Math.sqrt(Math.max(0, fits) / view)));
    this.start();
  }

  /**
   * A frame was drawn, `ms` after the one before. `early` says it was finished
   * with a whole refresh to spare. Returns true if the size has changed.
   */
  frame(ms: number, early = false) {
    if (ms > 250 || ++this.since <= 0) return false;
    const late = ms > this.wanted + this.period * 0.6;
    this.drawn.push(ms);
    if (this.drawn.length > LOOK) this.drawn.shift();
    this.calm = late ? 0 : this.calm + 1;
    this.spare = early && !late ? this.spare + 1 : Math.max(0, this.spare - 12);

    if (this.drawn.length === LOOK) {
      const limit = this.wanted + this.period * 0.6;
      const missed = this.drawn.filter((d) => d > limit).length;
      if (missed >= LOOK * 0.15) return this.ease(this.drawn.reduce((a, b) => a + b) / LOOK);
    }
    // Room for a quicker rhythm. Tried once; if it does not hold, that is that
    if (this.every > 1 && this.spare > 240 && this.every - 1 !== this.broken) {
      this.every--;
      this.start();
    } else if (this.calm > 420 && this.dpr < this.max) {
      this.dpr = Math.min(this.max, this.dpr * 1.12);
      this.before = null;
      this.start();
      return true;
    }
    return false;
  }

  /** It cannot keep up. Give something away. */
  private ease(took: number) {
    const { before, dpr } = this;
    const slower = (this.every + 1) * this.period;
    this.start();
    const helps = !before || took < before.took * 0.93;
    const cramped = dpr <= this.min * 1.01;
    // Fast screens have a slower rhythm that is still quick. On others it is only for when nothing else is left
    if (slower <= SLOWEST && (slower <= 1000 / 58 || ((cramped || !helps) && took > this.wanted + this.period * 0.3))) {
      this.broken = this.every;
      this.every++;
      // Drawing less finely made no difference, so take it back
      if (before && !helps) this.dpr = this.max = before.dpr;
      this.before = null;
      return this.dpr !== dpr;
    }
    if (cramped) return false;
    this.before = { dpr, took };
    // Never climb back to a size that has already failed once
    this.max = Math.max(this.min, dpr * 0.95);
    this.dpr = Math.max(this.min, dpr * Math.min(0.9, Math.max(0.7, Math.sqrt(this.wanted / took))));
    return true;
  }
}
