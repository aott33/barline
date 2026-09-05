import type { Chart, Note } from "@barline/chart-schema";
import { DEFAULT_TS, barContexts, buildTimeline } from "barline-engrave";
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
}

export interface PlayheadFrame { seq: number; bar: number; /** 0..1 through the bar */ frac: number }

export interface LoopRange { a: number; b: number }

export interface Transport {
  play(): void;
  stop(): void;
  /** Tempo multiplier over the chart's own tempo marks (1 = as written). */
  setRate(rate: number): void;
  /** Chart-bar range to loop, following repeats; null loops the whole chart. */
  setLoop(loop: LoopRange | null): void;
  setClick(on: boolean): void;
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
  /** Page visibility; omit to use `document` when it exists, or none at all. */
  visibility?: VisibilitySource;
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

const IDLE: TransportState = { playing: false, countIn: 0, seq: -1, bar: -1 };

// Items within a bar, positions in chart seconds from the bar start.
type Item =
  | { kind: "bar"; pos: 0 }
  | { kind: "beat"; pos: number; beat: number }
  | { kind: "hit"; pos: number; notes: Note[] };

interface ProgramBar { seq: number; bar: number; start: number; length: number; items: Item[] }
interface Program { bars: ProgramBar[]; duration: number }

// Pending state changes, consumed by the frame loop when the audio clock reaches them.
interface Cue { audio: number; countIn?: number; seq?: number; bar?: number; length?: number }

const RANK: Record<Item["kind"], number> = { bar: 0, beat: 1, hit: 2 };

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
  const { chart, kit, now, onState, onFrame } = deps;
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

  const buildProgram = (loop: LoopRange | null): Program => {
    let bars = timeline.bars;
    if (loop) {
      const lo = Math.min(loop.a, loop.b), hi = Math.max(loop.a, loop.b);
      const inLoop = bars.filter((b) => b.bar >= lo && b.bar <= hi);
      if (inLoop.length) bars = inLoop;
    }
    let start = 0;
    const out: ProgramBar[] = bars.map((b) => {
      const items: Item[] = [{ kind: "bar", pos: 0 }];
      b.beats.forEach((t, k) => items.push({ kind: "beat", pos: t - b.start, beat: k }));
      for (const e of eventsBySeq.get(b.seq) ?? []) items.push({ kind: "hit", pos: e.time - b.start, notes: e.notes });
      items.sort((x, y) => (x.pos - y.pos) || (RANK[x.kind] - RANK[y.kind]));
      const pb: ProgramBar = { seq: b.seq, bar: b.bar, start, length: b.length, items };
      start += b.length;
      return pb;
    });
    return { bars: out, duration: start };
  };

  // ---- Mutable settings ---------------------------------------------------
  let rate = 1;
  let loop: LoopRange | null = null;
  let click = false;
  let countIn = false;

  // ---- Run state ----------------------------------------------------------
  let state: TransportState = IDLE;
  let program: Program = buildProgram(null);
  let timer: Handle = null;
  let frameHandle: Handle = null;
  let phase: "count" | "run" = "run";
  let countNum = 0, countIdx = 0, countSpacing = 0;
  let barIdx = 0, itemIdx = 0, loopOffset = 0;
  // Chart-seconds position and audio time of the last scheduled item.
  let lastLocal = 0, lastAudio = 0;
  let cues: Cue[] = [];
  let currentBar: Cue | null = null;
  let lastFrameNull = false;
  let lookahead = LOOKAHEAD;

  const emit = (next: TransportState) => {
    if (next.playing === state.playing && next.countIn === state.countIn && next.seq === state.seq && next.bar === state.bar) return;
    state = next;
    onState(state);
  };

  const localOf = (): number => {
    if (phase === "count") return -(countNum - countIdx) * countSpacing;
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
      if (barIdx >= program.bars.length) { barIdx = 0; loopOffset += program.duration; }
    }
  };

  const fire = (audio: number) => {
    if (phase === "count") {
      kit.click(audio, countIdx === 0);
      cues.push({ audio, countIn: countNum - countIdx });
      return;
    }
    const pb = program.bars[barIdx]!;
    const item = pb.items[itemIdx]!;
    switch (item.kind) {
      case "bar": cues.push({ audio, countIn: 0, seq: pb.seq, bar: pb.bar, length: pb.length }); break;
      case "beat": if (click) kit.click(audio, item.beat === 0); break;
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

  const frame = () => {
    if (!state.playing) return;
    const t = now();
    while (cues.length && cues[0]!.audio <= t) {
      const c = cues.shift()!;
      if (c.seq !== undefined) currentBar = c;
      emit({
        playing: true,
        countIn: c.countIn ?? state.countIn,
        seq: c.seq ?? state.seq,
        bar: c.bar ?? state.bar,
      });
    }
    if (currentBar && currentBar.audio <= t) {
      const next = cues.find((c) => c.seq !== undefined);
      const span = next ? next.audio - currentBar.audio : (currentBar.length ?? 0) / rate;
      const frac = span > 0 ? Math.min(1, Math.max(0, (t - currentBar.audio) / span)) : 0;
      onFrame({ seq: currentBar.seq!, bar: currentBar.bar!, frac });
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
    countNum = countIn ? Math.max(1, ts.num) : 0;
    countSpacing = countNum ? first.length / ts.num : 0;
    phase = countNum ? "count" : "run";
    countIdx = 0;
    barIdx = 0; itemIdx = 0; loopOffset = 0;
    lastAudio = now() + START_LEAD;
    lastLocal = countNum ? -countNum * countSpacing : 0;
    cues = [];
    currentBar = null;
    lastFrameNull = false;
    emit({ playing: true, countIn: countNum, seq: countNum ? -1 : first.seq, bar: countNum ? -1 : first.bar });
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
    lastFrameNull = true;
  };

  const setLoop = (l: LoopRange | null) => {
    loop = l;
    if (!state.playing) return;
    // Rebuild the program and keep the scheduler's position continuous: the
    // gap to the next item is preserved in chart seconds.
    const gap = localOf() - lastLocal;
    const curSeq = phase === "run" ? program.bars[barIdx]!.seq : null;
    program = buildProgram(loop);
    if (phase === "run") {
      const ni = program.bars.findIndex((b) => b.seq === curSeq);
      if (ni >= 0) barIdx = ni; else { barIdx = 0; itemIdx = 0; }
      loopOffset = 0;
      lastLocal = localOf() - gap;
    }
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
    setClick(on) { click = !!on; },
    setCountIn(on) { countIn = !!on; },
    dispose() { stop(); unwatchVisibility?.(); kit.dispose(); },
    get state() { return state; },
  };
}
