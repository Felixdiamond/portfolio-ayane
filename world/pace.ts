/** Frames to look back over before deciding it cannot keep up. */
const LOOK = 40;
/** Enough of them when it is plain to see. */
const GLANCE = 12;
/** Frames that have to go well before it asks for more. */
const HOLD = 150;
/** Beyond this many a second, extra frames are only worth having if they are free. */
const PLENTY = 90;
/** Nobody minds a rhythm this quick being slower than it could be. */
const QUICK = 1000 / 45;
/** Slower than this and it stops being a film. */
const SLOWEST = 34;

/** `good` is where fewer pixels start to show, and `min` is as far as it may ever go. */
export type Sizes = { max: number; good: number; min: number };

/** How a frame went: `done` if the GPU had finished it by the time the next was due, `early` if a whole refresh before that. */
export type Frame = { done: boolean; early: boolean };

/**
 * How often to draw, and how finely. An even rhythm beats a high number: 72
 * frames a second that all arrive on time look better than a hundred that do
 * not, so it only ever draws on every nth refresh of the screen.
 *
 * A late frame alone says little. If the GPU was still at it, there were too
 * many pixels; if it had long finished, something else held things up, and
 * drawing less finely would only make it blurry as well as late. How often the
 * GPU only just makes it also says how much more it could take, before any
 * frame has to be late to find out.
 *
 * It knows nothing about three, so it can be tried on screens nobody here owns.
 */
export class Pace {
  dpr: number;
  /** Draw on every nth refresh. */
  every = 1;
  /** How long the screen takes to refresh, in ms. */
  period = 1000 / 60;
  /** The rhythm this screen asks for, before anything has gone wrong. */
  private usual = 1;
  /** Set once the screen's own rhythm is known. */
  private set = false;
  private gaps: number[] = [];
  /** The last few frames: how long each took, and whether it was late because the GPU was full, or for another reason. */
  private last: { ms: number; full: boolean; held: boolean }[] = [];
  /** Counted since the last change: all frames, those late with the GPU full, those it had not finished, those it finished early. */
  private seen = 0;
  private full = 0;
  private behind = 0;
  private early = 0;
  /** Frames to hold before asking for more pixels, and for a quicker rhythm. Doubles every time that turns out badly. */
  private wait = HOLD;
  private pause = HOLD;
  /** What it was before it asked for more, until that has proved itself. */
  private from: { dpr: number; every: number } | null = null;
  /** The size it last asked for and could not have, at this rhythm. */
  private wall = Infinity;
  /** Whether it has ever kept up here. Until then it may just have begun with far too much. */
  private proven = false;
  /** Late frames up to the last time it was asked for patience, and in the spell before that. */
  private spell = { from: 0, late: Infinity };

  constructor(private sizes: Sizes) {
    this.dpr = sizes.max;
  }

  /** A different window, so different sizes. */
  fit(sizes: Sizes) {
    this.dpr = this.dpr >= this.sizes.max ? sizes.max : Math.min(sizes.max, Math.max(sizes.min, this.dpr));
    this.sizes = sizes;
    this.wait = this.pause = HOLD;
    this.from = null;
    this.wall = Infinity;
    this.proven = false;
    this.start();
  }

  /** Forget what has been seen: it was before something changed. The first few after a change always run late. */
  start() {
    this.last.length = 0;
    this.full = this.behind = this.early = 0;
    this.seen = -6;
    this.spell = { from: 0, late: Infinity };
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
    this.usual = this.every = Math.max(1, Math.ceil(1000 / PLENTY / period - 0.1));
    this.set = true;
    this.start();
  }

  /** Whether to draw on this refresh, `ms` after the last one drawn. Goes by the clock: a busy machine skips refreshes too. */
  beat(ms: number) {
    return ms > this.wanted - this.period / 2;
  }

  /** From what a frame takes at any size, and what each pixel adds to that, pick a rhythm and a size with some room left. */
  aim(flat: number, each: number, view: number) {
    const { max, good, min } = this.sizes;
    while (flat + each * view * good * good > this.wanted && this.wanted + this.period <= QUICK) this.every++;
    const fits = Math.sqrt(Math.max(0, this.wanted * 0.8 - flat) / Math.max(1e-9, each * view));
    this.dpr = Math.min(max, Math.max(min, fits));
    this.start();
  }

  /**
   * A frame was drawn, `ms` after the one before, and that one went like this.
   * `still` says nobody would notice a change just now. Returns true if the
   * size has changed.
   */
  frame(ms: number, { done, early }: Frame, still = true) {
    if (ms > 250 || ++this.seen <= 0) return false;
    const { last, seen } = this;
    const late = ms > this.wanted + this.period * 0.6;
    last.push({ ms, full: late && !done, held: late && done });
    if (last.length > LOOK) last.shift();
    if (late && !done) this.full++;
    if (!done) this.behind++;
    if (early) this.early++;
    // When it has asked for more, or begun with too much, a glance is enough to see that this will not work. A quicker rhythm is worth a few late frames
    const glance = last.slice(-GLANCE);
    const missed = glance.filter((f) => f.full).length;
    const quicker = this.from && this.from.every > this.every;
    if (quicker ? glance.filter((f) => f.full || f.held).length >= 5 : this.from && missed >= 3) return this.back();
    if (!this.proven && missed >= 5 && this.less(mean(glance))) return true;
    if (last.length < LOOK) return false;

    const took = mean(last);
    if (last.filter((f) => f.full).length >= LOOK * 0.15) return this.less(took);
    // One in fifty is too few to feel sluggish, and enough to see. Where the GPU never seems to be done in time, that is less sure
    if (seen % HOLD === 0 && this.full >= seen * (this.behind > seen * 0.95 ? 0.05 : 0.02)) return this.less(took);
    if (seen >= LOOK * 2 && last.filter((f) => f.held).length >= LOOK * 0.15 && this.slower(took, 0.3)) return this.back();
    if (seen >= HOLD) {
      if (quicker) this.pause = HOLD;
      this.from = null;
      this.proven = true;
    } else if (quicker) return false;
    return still && this.more();
  }

  /** Too many pixels. */
  private less(took: number) {
    const { dpr } = this;
    const { good, min } = this.sizes;
    const quick = this.wanted + this.period <= QUICK;
    const floor = quick ? Math.min(dpr, good) : min;
    if (this.from) return this.back();
    if (!quick && dpr <= floor * 1.01 && this.passing(took)) return false;
    if (dpr <= floor * 1.01 && this.slower(took, 0.15)) return this.back();
    this.dpr = Math.max(floor, dpr * Math.min(0.92, Math.max(0.8, Math.sqrt(this.wanted / took))));
    this.start();
    return this.dpr !== dpr;
  }

  /**
   * Whether this may pass. Halving the rhythm is the last thing to do, so not
   * for a rough half second. And a GPU takes a while to get up to speed, and
   * goes back to sleep when given less to do, so not while it is improving.
   */
  private passing(took: number) {
    const { seen, full, spell } = this;
    if (!this.proven && took > this.wanted * 1.5) return seen < LOOK;
    if (seen % HOLD) return true;
    const late = full - spell.from;
    this.spell = { from: full, late };
    return late < HOLD * 0.15 || late < spell.late * 0.7;
  }

  /** Whether drawing less often is worth it. When that is no longer quick, only if `much` of a refresh is lost on every frame. */
  private slower(took: number, much: number) {
    const next = this.wanted + this.period;
    return next <= QUICK || (next <= SLOWEST && took > this.wanted + this.period * much);
  }

  /** It asked for too much, so back to what it was. If it had not asked for anything, then a slower rhythm. */
  private back() {
    const { dpr, from } = this;
    if (!from) {
      this.every++;
      this.wall = Infinity;
    } else {
      if (from.every > this.every) this.pause = Math.min(this.pause * 2, HOLD * 16);
      else {
        this.wait = Math.min(this.wait * 2, HOLD * 16);
        this.wall = dpr;
      }
      this.dpr = from.dpr;
      this.every = from.every;
    }
    this.from = null;
    this.start();
    return this.dpr !== dpr;
  }

  /** It keeps up. See whether there is more to be had. */
  private more() {
    const { dpr, every, usual, seen } = this;
    const { max, min } = this.sizes;
    const early = this.early / seen;
    const behind = this.behind / seen;
    const lost = every > usual;
    const slow = this.wanted > QUICK;

    // Half as many frames take twice as long to count. And whether it could go quicker is hard to tell from here, so it has to try
    if (lost && (seen * every) / usual >= this.pause && (early >= 0.8 || slow))
      return this.ask(() => ((this.every = every - 1), (this.dpr = early >= 0.8 ? dpr : min)));
    if (dpr < max * 0.999) {
      // Plenty of room, so soon and by a lot; some, so carefully; none to speak of, so rarely, in case it is only slow to say so
      const leap = dpr * (slow ? 1.4 : 1.15);
      if (behind < 0.1 && seen >= LOOK * 1.5 && leap < this.wall) return this.ask(() => (this.dpr = Math.min(max, leap)));
      if (seen >= (behind < 0.5 ? this.wait : this.wait * 4)) return this.ask(() => (this.dpr = Math.min(max, dpr * 1.08)));
    } else if (every > 1 && !lost && early >= 0.9 && seen >= this.wait) return this.ask(() => this.every--);
    return false;
  }

  /** Change something, and remember what it was, to go back to if it does not work out. */
  private ask(change: () => void) {
    const { dpr, every } = this;
    change();
    this.from = { dpr, every };
    this.start();
    return this.dpr !== dpr;
  }
}

const mean = (frames: { ms: number }[]) => frames.reduce((sum, f) => sum + f.ms, 0) / frames.length;
