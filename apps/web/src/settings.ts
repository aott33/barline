import type { LoopRange } from "./playback";

/** Per-chart practice settings, persisted in localStorage. */
export interface ChartSettings {
  loop: LoopRange | null;
  bpm: number;
  click: boolean;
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
export const BPM_MIN = 40;
export const BPM_MAX = 240;

export const clampBpm = (n: number) => Math.min(BPM_MAX, Math.max(BPM_MIN, Math.round(n)));

/** Defaults: counts off; drum labels only on wide viewports; bar numbers on; count-in on; click off. */
export function defaultSettings(chartBpm: number, wide: boolean): ChartSettings {
  return { loop: null, bpm: clampBpm(chartBpm), click: false, countIn: true, counts: false, labels: wide, barNumbers: true };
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

type Store = Record<string, Partial<ChartSettings>>;

function readStore(storage: StorageLike | null | undefined): Store {
  if (!storage) return {};
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Store) : {};
  } catch {
    return {};
  }
}

const isBool = (v: unknown): v is boolean => typeof v === "boolean";
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

function validLoop(v: unknown, barCount: number): LoopRange | null {
  if (!v || typeof v !== "object") return null;
  const { a, b } = v as { a?: unknown; b?: unknown };
  if (!isNum(a) || !isNum(b)) return null;
  const lo = Math.min(a, b), hi = Math.max(a, b);
  if (!Number.isInteger(lo) || !Number.isInteger(hi) || lo < 0 || hi >= barCount) return null;
  return { a: lo, b: hi };
}

/** Stored values over `defaults`, each field validated; a missing or corrupt entry yields the defaults. */
export function loadSettings(storage: StorageLike | null | undefined, chartId: string, defaults: ChartSettings, barCount: number): ChartSettings {
  const entry = readStore(storage)[chartId];
  if (!entry || typeof entry !== "object") return { ...defaults };
  return {
    loop: "loop" in entry ? validLoop(entry.loop, barCount) : defaults.loop,
    bpm: isNum(entry.bpm) ? clampBpm(entry.bpm) : defaults.bpm,
    click: isBool(entry.click) ? entry.click : defaults.click,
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
