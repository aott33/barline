import type { TimeSignature, Chart, Note } from "@barline/chart-schema";
import { DEFAULT_TS, barContexts, barLength, beatGroups, buildTimeline, countLabels, type TimelineBar } from "barline-engrave";
import type { Kit } from "./kit";
import { velocityFor } from "./kit";

export interface TransportState {
  playing: boolean;
  /** Count-in beats remaining; 0 when not counting. */
  countIn: number;
  /** Timeline sequence index of the sounding bar; -1 when idle. */
  seq: number;
  /** Chart bar index of the sounding bar; -1 when idle. */
  bar: number;
  /**
   * Which time through the loop (or the whole chart) is sounding: 1 when the
   * first pass begins after the count-in, one more at every wrap. 0 while idle
   * or counting in. Back to 1 when the loop changes mid-play.
   */
  pass: number;
}

/**
 * One animation frame of the playhead: where it is, which chart bar sounds
 * after this one (the first again when the loop wraps) and how many seconds
 * are left before it, so the view can turn to the next system that early.
 */
export interface PlayheadFrame { seq: number; bar: number; /** 0..1 through the bar */ frac: number; next: number; /** seconds until `next` starts, as heard */ left: number }

/**
 * What sounds on the beat: nothing, the metronome click, a spoken beat number
 * per beat group ("1 2 3 4"), or the counts as the chart writes them above the
 * staff ("1 e + a", "2 trip let").
 */
export type CountMode = "off" | "click" | "beats" | "counts";
export const COUNT_MODES: readonly CountMode[] = ["off", "click", "beats", "counts"];
/** Beat numbers above this have no voice clip and fall back to the click. */
export const MAX_SPOKEN_BEAT = 12;

/**
 * A chart-bar range to loop, following repeats. `a` and `b` are inclusive bar
 * indices. `aBeat` is the beat group where the loop starts inside bar a (0 or
 * absent: the bar start); `bBeat` is the beat group where it ends inside bar b,
 * exclusive (absent: the bar end). Normal form leaves both out at their defaults.
 */
export interface LoopRange { a: number; b: number; aBeat?: number; bBeat?: number }

export interface Transport {
  play(): void;
  stop(): void;
  /** Tempo multiplier over the chart's own tempo marks (1 = as written). */
  setRate(rate: number): void;
  /** Chart-bar range to loop, following repeats; null loops the whole chart. */
  setLoop(loop: LoopRange | null): void;
  setCountMode(mode: CountMode): void;
  setCountIn(on: boolean): void;
  /** Stops and disposes the kit it was given. */
  dispose(): void;
  readonly state: TransportState;
}

type Handle = unknown;

/** Whether the page is hidden, and a way to hear about changes. Defaults to `document` when there is one. */
export interface VisibilitySource {
  hidden(): boolean;
  /** Subscribe to changes; returns the unsubscribe. */
  onChange(cb: () => void): () => void;
}

export interface TransportDeps {
  chart: Chart;
  kit: Kit;
  /** Audio clock in seconds (AudioContext.currentTime). */
  now(): number;
  setInterval?(fn: () => void, ms: number): Handle;
  clearInterval?(handle: Handle): void;
  requestAnimationFrame?(fn: () => void): Handle;
  cancelAnimationFrame?(handle: Handle): void;
  onState(s: TransportState): void;
  onFrame(f: PlayheadFrame | null): void;
  /**
   * The count word that has just sounded ("1", "+", "trip"...), as the audio
   * clock reaches it, and null when playback stops. Not called in "off" mode.
   */
  onCount?(label: string | null): void;
  /** Page visibility; omit to use `document` when it exists, or none at all. */
  visibility?: VisibilitySource;
  /**
   * Seconds between the audio clock and the ear, as the audio context reports
   * it (a phone can be a tenth of a second). The screen waits this long, so
   * the bar and the count word move when the sound arrives, not when it was
   * scheduled. Omit for none.
   */
  outputLatency?(): number;
}

/** Scheduling horizon in seconds while the page is visible. */
export const LOOKAHEAD = 0.15;
/**
 * Scheduling horizon while the page is hidden. Browsers throttle timers in a
 * hidden tab to about once a second, so the horizon must outlast that gap.
 */
export const HIDDEN_LOOKAHEAD = 1.5;
/** Scheduler period in milliseconds. */
export const TICK_MS = 25;
/** Delay between play() and the first sound, so the first events are not in the past. */
export const START_LEAD = 0.05;
/** The most output latency the screen will allow for, in seconds; a context reporting more is reporting nonsense. */
export const MAX_OUTPUT_LATENCY = 0.5;

/** Where each count-in click falls, as local time before bar one: the beat groups of one bar, or of two when a bar has fewer than three. */
export function countInTimes(ts: TimeSignature, barSeconds: number): number[] {
  const groups = beatGroups(ts);
  const total = barLength(ts).toNumber();
  const bars = groups.length < 3 ? 2 : 1;
  const out: number[] = [];
  for (let b = 0; b < bars; b++) for (const g of groups) out.push(-(bars - b) * barSeconds + (g.start.toNumber() / total) * barSeconds);
  return out;
}

const IDLE: TransportState = { playing: false, countIn: 0, seq: -1, bar: -1, pass: 0 };

// Items within a program bar: `pos` in chart seconds from where the program bar
// starts (which is after the bar line when the loop starts mid-bar), `at` from
// the bar line itself.
type Item =
  | { kind: "bar"; pos: number; at: number }
  | { kind: "beat"; pos: number; at: number; beat: number }
  | { kind: "count"; pos: number; at: number; label: string }
  | { kind: "hit"; pos: number; at: number; notes: Note[] };

/** A bar, or the part of one inside the loop: `from`..`to` are fractions of the bar it covers. */
interface ProgramBar { seq: number; bar: number; start: number; length: number; barLength: number; from: number; to: number; items: Item[] }
interface Program { bars: ProgramBar[]; duration: number }

// Pending state changes, consumed by the frame loop when the audio clock reaches them.
// A bar cue carries the bar fraction it starts at, the fraction where the next cue is due, the chart seconds between, and the pass it belongs to.
interface Cue { audio: number; countIn?: number; seq?: number; bar?: number; from?: number; to?: number; span?: number; pass?: number; count?: string }

const EPS = 1e-9;

const RANK: Record<Item["kind"], number> = { bar: 0, beat: 1, count: 2, hit: 3 };

function documentVisibility(): VisibilitySource | undefined {
  if (typeof document === "undefined") return undefined;
  return {
    hidden: () => document.hidden,
    onChange(cb) {
      document.addEventListener("visibilitychange", cb);
      return () => document.removeEventListener("visibilitychange", cb);
    },
  };
}

export function createTransport(deps: TransportDeps): Transport {
  const { chart, kit, now, onState, onFrame, onCount } = deps;
  const g = globalThis as unknown as Record<string, unknown>;
  const setIv = deps.setInterval ?? ((fn, ms) => setInterval(fn, ms));
  const clearIv = deps.clearInterval ?? ((h) => clearInterval(h as ReturnType<typeof setInterval>));
  const raf: (fn: () => void) => Handle = deps.requestAnimationFrame
    ?? (typeof g.requestAnimationFrame === "function"
      ? (fn) => (g.requestAnimationFrame as (cb: FrameRequestCallback) => number)(() => fn())
      : (fn) => setTimeout(fn, 16));
  const caf: (h: Handle) => void = deps.cancelAnimationFrame
    ?? (typeof g.cancelAnimationFrame === "function"
      ? (h) => (g.cancelAnimationFrame as (id: number) => void)(h as number)
      : (h) => clearTimeout(h as ReturnType<typeof setTimeout>));

  // ---- Static data --------------------------------------------------------
  const timeline = buildTimeline(chart);
  const contexts = barContexts(chart);
  const eventsBySeq = new Map<number, typeof timeline.events>();
  for (const e of timeline.events) {
    const list = eventsBySeq.get(e.seq);
    if (list) list.push(e); else eventsBySeq.set(e.seq, [e]);
  }

  /** Chart seconds from a bar line to one of its beat-group boundaries; `beat === groups.length` is the bar end. */
  const offsetSeconds = (tb: TimelineBar, beat: number): number => {
    const ts = contexts[tb.bar]?.ts ?? DEFAULT_TS;
    const groups = beatGroups(ts);
    const len = barLength(ts);
    const k = Math.min(groups.length, Math.max(0, Math.trunc(beat)));
    const pos = k === groups.length ? len : groups[k]!.start;
    return pos.div(len).toNumber() * tb.length;
  };

  /** The written counts of a bar as chart seconds from its bar line, the same labels the engraver prints. */
  const countsOf = (tb: TimelineBar): { at: number; label: string }[] => {
    const bar = chart.bars[tb.bar];
    if (!bar) return [];
    const ts = contexts[tb.bar]?.ts ?? DEFAULT_TS;
    const len = barLength(ts);
    return countLabels(bar, ts).map((c) => ({ at: c.pos.div(len).toNumber() * tb.length, label: c.label }));
  };

  const buildProgram = (loop: LoopRange | null): Program => {
    let bars = timeline.bars;
    // A mid-bar start or end names a chart bar, not one playing of it. Inside a
    // repeat the loop's own bar comes round more than once, and cutting only the
    // first and last playing left the copies between them whole: half of a
    // repeated bar played as half, bar, bar, bar. So the cut is held as the
    // chart bar it belongs to and made on every playing of that bar.
    let headBar = -1, headBeat = 0, tailBar = -1, tailBeat = 0;
    if (loop) {
      const lo = Math.min(loop.a, loop.b), hi = Math.max(loop.a, loop.b);
      // The timeline has repeats unrolled, so a bar inside one is in it once per time through. Which
      // of those playings the loop takes is what a pass ends up meaning, on the drum-coach's ruling of
      // 10 September: a pass is one time round whatever the app has been set to play. Group the
      // playings into unbroken runs. One run means every repeat the selection touches lies inside it,
      // so it plays as written and all the times through are the one pass a performance would be.
      // More than one means the selection cuts into a repeat: the drummer has overridden the chart's
      // form for those bars, the times through stop applying, and each way round is its own pass.
      const runs: TimelineBar[][] = [];
      for (const b of bars.filter((b) => b.bar >= lo && b.bar <= hi)) {
        const open = runs[runs.length - 1];
        if (open && b.seq === open[open.length - 1]!.seq + 1) open.push(b);
        else runs.push([b]);
      }
      // Whichever run covers most of the selection, and the latest of those: an ending can make one
      // way round carry bars another skips, and the fullest is the one the drummer chose.
      let inLoop = runs.length ? runs.reduce((best, r) => (r.length >= best.length ? r : best)) : [];
      const i = inLoop.findIndex((b) => b.bar === lo);
      if (i > 0) inLoop = inLoop.slice(i);
      let j = inLoop.length - 1;
      while (j > 0 && inLoop[j]!.bar !== hi) j--;
      inLoop = inLoop.slice(0, j + 1);
      if (inLoop.length) {
        bars = inLoop;
        // Beats only mean something when the bars were given in order.
        if (loop.a <= loop.b) {
          if (loop.aBeat !== undefined) { headBar = loop.a; headBeat = loop.aBeat; }
          if (loop.bBeat !== undefined) { tailBar = loop.b; tailBeat = loop.bBeat; }
        }
      }
    }
    let start = 0;
    const out: ProgramBar[] = bars.map((b) => {
      let from = b.bar === headBar ? offsetSeconds(b, headBeat) : 0;
      let to = b.bar === tailBar ? offsetSeconds(b, tailBeat) : b.length;
      if (!(to - from > EPS)) { from = 0; to = b.length; }
      const inside = (at: number) => at >= from - EPS && at < to - EPS;
      const items: Item[] = [{ kind: "bar", pos: 0, at: from }];
      b.beats.forEach((t, k) => { const at = t - b.start; if (inside(at)) items.push({ kind: "beat", pos: Math.max(0, at - from), at, beat: k }); });
      for (const c of countsOf(b)) if (inside(c.at)) items.push({ kind: "count", pos: Math.max(0, c.at - from), at: c.at, label: c.label });
      for (const e of eventsBySeq.get(b.seq) ?? []) {
        const at = e.time - b.start;
        if (inside(at)) items.push({ kind: "hit", pos: Math.max(0, at - from), at, notes: e.notes });
      }
      items.sort((x, y) => (x.pos - y.pos) || (RANK[x.kind] - RANK[y.kind]));
      const pb: ProgramBar = { seq: b.seq, bar: b.bar, start, length: to - from, barLength: b.length, from: from / b.length, to: to / b.length, items };
      start += to - from;
      return pb;
    });
    return { bars: out, duration: start };
  };

  // ---- Mutable settings ---------------------------------------------------
  let rate = 1;
  let loop: LoopRange | null = null;
  let countMode: CountMode = "off";
  let countIn = false;

  // ---- Run state ----------------------------------------------------------
  let state: TransportState = IDLE;
  let program: Program = buildProgram(null);
  let timer: Handle = null;
  let frameHandle: Handle = null;
  let phase: "count" | "run" = "run";
  /** The count-in as local times before the first bar, one per click, uneven where the beat groups are. */
  let countNum = 0, countIdx = 0, countTimes: number[] = [];
  let barIdx = 0, itemIdx = 0, loopOffset = 0;
  // The pass the scheduler is working through; the state follows it as the bar cues play.
  let pass = 0;
  // Chart-seconds position and audio time of the last scheduled item.
  let lastLocal = 0, lastAudio = 0;
  let cues: Cue[] = [];
  let currentBar: Cue | null = null;
  let lastFrameNull = false;
  let lookahead = LOOKAHEAD;

  const emit = (next: TransportState) => {
    if (next.playing === state.playing && next.countIn === state.countIn && next.seq === state.seq && next.bar === state.bar && next.pass === state.pass) return;
    state = next;
    onState(state);
  };

  const localOf = (): number => {
    if (phase === "count") return countTimes[countIdx] ?? 0;
    const pb = program.bars[barIdx]!;
    return loopOffset + pb.start + pb.items[itemIdx]!.pos;
  };

  const advance = () => {
    if (phase === "count") {
      countIdx++;
      if (countIdx >= countNum) phase = "run";
      return;
    }
    itemIdx++;
    if (itemIdx >= program.bars[barIdx]!.items.length) {
      itemIdx = 0;
      barIdx++;
      if (barIdx >= program.bars.length) { barIdx = 0; loopOffset += program.duration; pass++; }
    }
  };

  const spoken = () => countMode === "beats" || countMode === "counts";

  /** A beat number is spoken when the mode speaks and a clip exists for it; otherwise it clicks. */
  const sayBeat = (n: number, audio: number, accent: boolean) => {
    if (spoken() && n >= 1 && n <= MAX_SPOKEN_BEAT) kit.say(String(n), audio, accent);
    else kit.click(audio, accent);
  };

  const fire = (audio: number) => {
    if (phase === "count") {
      // Off mode still clicks the count-in: a silent count-in is no use to anyone.
      sayBeat(countIdx + 1, audio, countIdx === 0);
      cues.push({ audio, countIn: countNum - countIdx });
      return;
    }
    const pb = program.bars[barIdx]!;
    const item = pb.items[itemIdx]!;
    switch (item.kind) {
      case "bar": cues.push({ audio, countIn: 0, seq: pb.seq, bar: pb.bar, from: pb.from, to: pb.to, span: pb.length, pass }); break;
      case "beat":
        if (countMode === "click" || countMode === "beats") {
          sayBeat(item.beat + 1, audio, item.beat === 0);
          cues.push({ audio, count: String(item.beat + 1) });
        }
        break;
      case "count":
        if (countMode === "counts") {
          const n = Number(item.label);
          if (Number.isInteger(n)) sayBeat(n, audio, item.at === 0);
          else kit.say(item.label, audio, false);
          cues.push({ audio, count: item.label });
        }
        break;
      case "hit": for (const n of item.notes) kit.hit(n.drum, audio, velocityFor(n), n.art ?? []); break;
    }
  };

  const tick = () => {
    if (!state.playing) return;
    const horizon = now() + lookahead;
    let guard = 0;
    while (guard++ < 10000) {
      const local = localOf();
      const audio = lastAudio + (local - lastLocal) / rate;
      if (audio >= horizon) break;
      fire(audio);
      lastAudio = audio;
      lastLocal = local;
      advance();
    }
  };

  /** What the audio clock read when the sound now reaching the ear was scheduled. */
  const heard = () => {
    try {
      const d = deps.outputLatency?.() ?? 0;
      return now() - (Number.isFinite(d) ? Math.min(MAX_OUTPUT_LATENCY, Math.max(0, d)) : 0);
    } catch {
      return now();
    }
  };

  const frame = () => {
    if (!state.playing) return;
    const t = heard();
    while (cues.length && cues[0]!.audio <= t) {
      const c = cues.shift()!;
      if (c.count !== undefined) { onCount?.(c.count); continue; }
      if (c.seq !== undefined) currentBar = c;
      emit({
        playing: true,
        countIn: c.countIn ?? state.countIn,
        seq: c.seq ?? state.seq,
        bar: c.bar ?? state.bar,
        pass: c.pass ?? state.pass,
      });
    }
    if (currentBar && currentBar.audio <= t) {
      const next = cues.find((c) => c.seq !== undefined);
      const span = next ? next.audio - currentBar.audio : (currentBar.span ?? 0) / rate;
      const p = span > 0 ? Math.min(1, Math.max(0, (t - currentBar.audio) / span)) : 0;
      const from = currentBar.from ?? 0, to = currentBar.to ?? 1;
      const i = program.bars.findIndex((b) => b.seq === currentBar!.seq);
      const after = program.bars.length ? program.bars[(Math.max(0, i) + 1) % program.bars.length]!.bar : currentBar.bar!;
      onFrame({ seq: currentBar.seq!, bar: currentBar.bar!, frac: from + (to - from) * p, next: after, left: Math.max(0, span - (t - currentBar.audio)) });
      lastFrameNull = false;
    } else if (!lastFrameNull) {
      onFrame(null);
      lastFrameNull = true;
    }
    frameHandle = raf(frame);
  };

  // ---- Visibility ---------------------------------------------------------
  // A hidden tab throttles setInterval to about once a second, so the horizon
  // widens to cover that gap and narrows again when the page comes back.
  const visibility = deps.visibility ?? documentVisibility();
  lookahead = visibility?.hidden() ? HIDDEN_LOOKAHEAD : LOOKAHEAD;
  const unwatchVisibility = visibility?.onChange(() => {
    const hidden = visibility.hidden();
    lookahead = hidden ? HIDDEN_LOOKAHEAD : LOOKAHEAD;
    // Fill the wider horizon at once; the next throttled tick may be a second away.
    if (hidden) tick();
  });

  const play = () => {
    if (state.playing) return;
    program = buildProgram(loop);
    if (!program.bars.length || !(program.duration > 0)) return;
    const first = program.bars[0]!;
    const ts = contexts[first.bar]?.ts ?? DEFAULT_TS;
    // One bar of beats in the chart's own unit, and two bars when a bar has fewer than three,
    // so a count-in is never just two clicks: 4/4 four, 3/4 three, 12/8 four, 6/8 four across
    // two bars, 7/8 three uneven. The drum-coach's ruling; the eighths are never clicked in.
    countTimes = countIn ? countInTimes(ts, first.barLength) : [];
    countNum = countTimes.length;
    phase = countNum ? "count" : "run";
    countIdx = 0;
    barIdx = 0; itemIdx = 0; loopOffset = 0;
    pass = 1;
    lastAudio = now() + START_LEAD;
    lastLocal = countNum ? countTimes[0]! : 0;
    cues = [];
    currentBar = null;
    lastFrameNull = false;
    emit({ playing: true, countIn: countNum, seq: countNum ? -1 : first.seq, bar: countNum ? -1 : first.bar, pass: countNum ? 0 : 1 });
    tick();
    timer = setIv(tick, TICK_MS);
    frameHandle = raf(frame);
  };

  const stop = () => {
    if (!state.playing) return;
    if (timer !== null) clearIv(timer);
    if (frameHandle !== null) caf(frameHandle);
    timer = null; frameHandle = null;
    cues = [];
    currentBar = null;
    emit(IDLE);
    onFrame(null);
    onCount?.(null);
    lastFrameNull = true;
  };

  const setLoop = (l: LoopRange | null) => {
    loop = l;
    if (!state.playing) return;
    // Rebuild the program and keep the scheduler's position continuous: the
    // gap to the next item is preserved in chart seconds.
    const gap = localOf() - lastLocal;
    const cur = phase === "run" ? { seq: program.bars[barIdx]!.seq, item: program.bars[barIdx]!.items[itemIdx]! } : null;
    program = buildProgram(loop);
    if (cur) {
      const ni = program.bars.findIndex((b) => b.seq === cur.seq);
      if (ni < 0) { barIdx = 0; itemIdx = 0; }
      else {
        // The same item when the trim kept it, else the next thing in that bar at or after it, else the next bar.
        const items = program.bars[ni]!.items;
        let k = items.findIndex((it) => it.kind === cur.item.kind && it.at === cur.item.at);
        if (k < 0) k = items.findIndex((it) => it.at >= cur.item.at - EPS);
        if (k >= 0) { barIdx = ni; itemIdx = k; } else { barIdx = (ni + 1) % program.bars.length; itemIdx = 0; }
      }
      loopOffset = 0;
      lastLocal = localOf() - gap;
    }
    // A new loop starts its own count: what is already queued belongs to pass 1 of it too.
    pass = 1;
    for (const c of cues) if (c.pass !== undefined) c.pass = 1;
    emit({ ...state, pass: Math.min(state.pass, 1) });
  };

  return {
    play,
    stop,
    setRate(r) {
      if (!(Number.isFinite(r) && r > 0) || r === rate) return;
      if (state.playing) {
        // The part of the gap that has already elapsed stays at the old rate;
        // only what is still unplayed is rescaled.
        const t = now();
        if (t > lastAudio) { lastLocal += (t - lastAudio) * rate; lastAudio = t; }
      }
      rate = r;
    },
    setLoop,
    setCountMode(mode) { countMode = COUNT_MODES.includes(mode) ? mode : "off"; },
    setCountIn(on) { countIn = !!on; },
    dispose() { stop(); unwatchVisibility?.(); kit.dispose(); },
    get state() { return state; },
  };
}
