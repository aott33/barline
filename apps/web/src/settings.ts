import { COUNT_MODES, type CountMode, type LoopRange } from "./playback";
import { normalizeLoop, type BarMeter } from "./chart/loop";

/** Per-chart practice settings, persisted in localStorage. */
export interface ChartSettings {
  loop: LoopRange | null;
  bpm: number;
  /** What sounds on the beat: off, click, spoken beat numbers, or the written counts. */
  countMode: CountMode;
  countIn: boolean;
  counts: boolean;
  labels: boolean;
  barNumbers: boolean;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export const STORAGE_KEY = "barline.settings.v1";
export const PREFS_KEY = "barline.prefs.v1";

/** Preferences that are not about one chart, persisted in localStorage. */
export type PlaySide = "left" | "right";

export interface GlobalSettings {
  /** Ask the browser to keep the screen on while a chart plays. */
  keepAwake: boolean;
  /** Which end of the dock holds the Play button, so it sits under the near thumb. */
  playSide: PlaySide;
  /** The chart that was open last, so the library can offer to continue it; null before any chart was opened. */
  lastChartId: string | null;
  /** Level of the click and counting voice against the drum kit, 0 to 100 percent. */
  guideLevel: number;
}

export const GUIDE_LEVEL_DEFAULT = 100;
export const DEFAULT_GLOBAL: GlobalSettings = { keepAwake: true, playSide: "right", lastChartId: null, guideLevel: GUIDE_LEVEL_DEFAULT };
export const BPM_MIN = 40;
export const BPM_MAX = 240;

export const clampBpm = (n: number) => Math.min(BPM_MAX, Math.max(BPM_MIN, Math.round(n)));
/** A guide level as a whole percentage from 0 to 100. */
export const clampLevel = (n: number) => Math.min(100, Math.max(0, Math.round(n)));

/** Defaults: counts off; drum labels only on wide viewports; bar numbers on; count-in on; nothing on the beat. */
export function defaultSettings(chartBpm: number, wide: boolean): ChartSettings {
  return { loop: null, bpm: clampBpm(chartBpm), countMode: "off", countIn: true, counts: false, labels: wide, barNumbers: true };
}

/** localStorage when it exists and is usable; null otherwise (private mode, SSR, tests). */
export function safeStorage(): StorageLike | null {
  try {
    const s = (globalThis as { localStorage?: StorageLike }).localStorage;
    if (!s) return null;
    const probe = "__barline_probe__";
    s.setItem(probe, "1");
    s.removeItem(probe);
    return s;
  } catch {
    return null;
  }
}

/** Stored entries may come from an older build: `click` is the boolean the count mode replaced. */
type StoredChart = Partial<ChartSettings> & { click?: unknown };
type Store = Record<string, StoredChart>;

function readJson(storage: StorageLike | null | undefined, key: string): Record<string, unknown> {
  if (!storage) return {};
  try {
    const raw = storage.getItem(key);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

const readStore = (storage: StorageLike | null | undefined): Store => readJson(storage, STORAGE_KEY) as Store;

const isBool = (v: unknown): v is boolean => typeof v === "boolean";
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const isCountMode = (v: unknown): v is CountMode => typeof v === "string" && (COUNT_MODES as readonly string[]).includes(v);

/** The stored count mode, or the old boolean `click` mapped onto it, or the default. */
function countModeOf(entry: StoredChart, fallback: CountMode): CountMode {
  if (isCountMode(entry.countMode)) return entry.countMode;
  if (isBool(entry.click)) return entry.click ? "click" : "off";
  return fallback;
}

/** A loop whose bars are inside the chart, in normal form; beats that are not integers in range are dropped, the loop itself kept. */
function validLoop(v: unknown, ctx: BarMeter): LoopRange | null {
  if (!v || typeof v !== "object") return null;
  const { a, b, aBeat, bBeat } = v as { a?: unknown; b?: unknown; aBeat?: unknown; bBeat?: unknown };
  if (!isNum(a) || !isNum(b)) return null;
  const lo = Math.min(a, b), hi = Math.max(a, b);
  if (!Number.isInteger(lo) || !Number.isInteger(hi) || lo < 0 || hi >= ctx.length) return null;
  const loop: LoopRange = { a, b };
  if (isNum(aBeat)) loop.aBeat = aBeat;
  if (isNum(bBeat)) loop.bBeat = bBeat;
  return normalizeLoop(loop, ctx);
}

/**
 * Stored values over `defaults`, each field validated; a missing or corrupt
 * entry yields the defaults. `ctx` is the chart's per-bar time signatures
 * (`barContexts(chart)`), which bound the loop's bars and beats.
 */
export function loadSettings(storage: StorageLike | null | undefined, chartId: string, defaults: ChartSettings, ctx: BarMeter): ChartSettings {
  const entry = readStore(storage)[chartId];
  if (!entry || typeof entry !== "object") return { ...defaults };
  return {
    loop: "loop" in entry ? validLoop(entry.loop, ctx) : defaults.loop,
    bpm: isNum(entry.bpm) ? clampBpm(entry.bpm) : defaults.bpm,
    countMode: countModeOf(entry, defaults.countMode),
    countIn: isBool(entry.countIn) ? entry.countIn : defaults.countIn,
    counts: isBool(entry.counts) ? entry.counts : defaults.counts,
    labels: isBool(entry.labels) ? entry.labels : defaults.labels,
    barNumbers: isBool(entry.barNumbers) ? entry.barNumbers : defaults.barNumbers,
  };
}

/** Writes one chart's settings, keeping other charts' entries. Never throws. */
export function saveSettings(storage: StorageLike | null | undefined, chartId: string, settings: ChartSettings): void {
  if (!storage) return;
  try {
    const store = readStore(storage);
    store[chartId] = { ...settings };
    storage.setItem(STORAGE_KEY, JSON.stringify(store));
  } catch {
    /* quota exceeded, disabled storage: settings simply do not persist */
  }
}

/** Stored global preferences over the defaults, each field validated. */
export function loadGlobalSettings(storage: StorageLike | null | undefined): GlobalSettings {
  const entry = readJson(storage, PREFS_KEY);
  return {
    keepAwake: isBool(entry.keepAwake) ? entry.keepAwake : DEFAULT_GLOBAL.keepAwake,
    playSide: entry.playSide === "left" || entry.playSide === "right" ? entry.playSide : DEFAULT_GLOBAL.playSide,
    lastChartId: typeof entry.lastChartId === "string" && entry.lastChartId ? entry.lastChartId : DEFAULT_GLOBAL.lastChartId,
    guideLevel: isNum(entry.guideLevel) ? clampLevel(entry.guideLevel) : DEFAULT_GLOBAL.guideLevel,
  };
}

/** Writes the global preferences. Never throws. */
export function saveGlobalSettings(storage: StorageLike | null | undefined, prefs: GlobalSettings): void {
  if (!storage) return;
  try {
    storage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    /* quota exceeded, disabled storage: preferences simply do not persist */
  }
}
