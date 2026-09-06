import { COUNT_MODES, type CountMode, type LoopRange } from "./playback";
import { normalizeLoop, type BarMeter } from "./chart/loop";

/**
 * Practice settings, persisted in localStorage in four records:
 *
 * - `barline.settings.v2`: per chart, the account-synced fields (loop, bpm,
 *   count mode, count-in, counts, bar numbers) with an `updatedAt`.
 * - `barline.prefs.v2`: account-global fields (guide level, last chart id)
 *   with an `updatedAt`.
 * - `barline.favourites.v1`: per chart, whether it is a favourite, with an
 *   `updatedAt`. A removed favourite is stored as `false`, not deleted, so
 *   removal syncs like any other write.
 * - `barline.device.v1`: device-only fields (keep awake, play side, and the
 *   per-chart drum label toggle, whose default depends on the viewport).
 *   Never synced, so no timestamp.
 *
 * `updatedAt` is milliseconds since the epoch, as `Date.now()` returns, and is
 * the latest-write-wins key for sync. It changes only when the record's
 * content changes, so re-saving what was loaded never makes an old record
 * look new. The clock is injectable for tests.
 *
 * The screens keep seeing `ChartSettings` and `GlobalSettings` whole; the
 * split is a storage detail handled by `loadSettings` and friends.
 */

/** Per-chart practice settings as the screens see them: the account record plus the device-only label toggle. */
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

/** Milliseconds since the epoch; `Date.now` in the app, a fake in tests. */
export type Clock = () => number;

export const STORAGE_KEY = "barline.settings.v2";
export const PREFS_KEY = "barline.prefs.v2";
export const DEVICE_KEY = "barline.device.v1";
export const FAVOURITES_KEY = "barline.favourites.v1";
/** The keys the first release used; read once by the migration and then left alone. */
export const LEGACY_STORAGE_KEY = "barline.settings.v1";
export const LEGACY_PREFS_KEY = "barline.prefs.v1";

/**
 * What changed in the stored settings: one chart's account record, the
 * global preferences, or one chart's favourite flag. Fired after every local
 * save and after the sync engine applies a remote record, so screens can
 * re-read storage. Screens showing a chart wait until playback stops before
 * re-reading its settings; a favourite change applies at once.
 */
export type SettingsChange =
  | { kind: "chart"; chartId: string; source: "local" | "remote" }
  | { kind: "global"; source: "local" | "remote" }
  | { kind: "favourite"; chartId: string; source: "local" | "remote" };

const listeners = new Set<(change: SettingsChange) => void>();

/** Subscribe to settings changes. Returns the unsubscribe function. Listener errors are swallowed. */
export function subscribeSettings(listener: (change: SettingsChange) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Notify subscribers. Exported for the sync engine, which writes storage directly when applying remote records. */
export function notifySettings(change: SettingsChange): void {
  for (const l of listeners) {
    try {
      l(change);
    } catch {
      /* a listener must never break a save */
    }
  }
}

export type PlaySide = "left" | "right";

/** Preferences that are not about one chart, as the screens see them. */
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

/** The account-synced part of one chart's settings. One row of `chart_settings` when signed in. */
export interface ChartRecord {
  loop: LoopRange | null;
  bpm: number;
  countMode: CountMode;
  countIn: boolean;
  counts: boolean;
  barNumbers: boolean;
  updatedAt: number;
}

/** One chart's account record with its chart id: one row of `chart_settings`, and the shape the sync engine and outbox move. */
export interface ChartSettingsRecord extends ChartRecord {
  chartId: string;
}

/** The account-global preferences. The `preferences` row when signed in. */
export interface PreferencesRecord {
  guideLevel: number;
  lastChartId: string | null;
  updatedAt: number;
}

/** One row of `favourites`: whether a chart is a favourite. Removal is `favourite: false`, not row deletion, so it syncs like any write. */
export interface FavouriteRecord {
  chartId: string;
  favourite: boolean;
  updatedAt: number;
}

/** Device-only preferences. Never leave the device. */
export interface DeviceRecord {
  keepAwake: boolean;
  playSide: PlaySide;
  /** Drum label toggle per chart id. Absent means the viewport default. */
  labels: Record<string, boolean>;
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
type StoredChart = Partial<ChartRecord> & { click?: unknown; labels?: unknown };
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

function writeJson(storage: StorageLike, key: string, value: unknown): void {
  storage.setItem(key, JSON.stringify(value));
}

const readStore = (storage: StorageLike | null | undefined): Store => readJson(storage, STORAGE_KEY) as Store;

const isBool = (v: unknown): v is boolean => typeof v === "boolean";
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const isCountMode = (v: unknown): v is CountMode => typeof v === "string" && (COUNT_MODES as readonly string[]).includes(v);
const isPlaySide = (v: unknown): v is PlaySide => v === "left" || v === "right";
const isTimestamp = (v: unknown): v is number => isNum(v) && v >= 0;
const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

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

/** A loop checked for shape only, when the chart is not to hand; the bars are bounded later by `loadSettings`. */
function shapedLoop(v: unknown): LoopRange | null {
  if (!v || typeof v !== "object") return null;
  const { a, b, aBeat, bBeat } = v as { a?: unknown; b?: unknown; aBeat?: unknown; bBeat?: unknown };
  if (!isNum(a) || !isNum(b) || !Number.isInteger(a) || !Number.isInteger(b) || a < 0 || b < 0) return null;
  const loop: LoopRange = { a, b };
  if (isNum(aBeat)) loop.aBeat = aBeat;
  if (isNum(bBeat)) loop.bBeat = bBeat;
  return loop;
}

/** The account fields of a stored entry over `defaults`, each field validated on its own. */
function chartFieldsOf(entry: StoredChart, defaults: ChartSettings, ctx: BarMeter): Omit<ChartRecord, "updatedAt"> {
  return {
    loop: "loop" in entry ? validLoop(entry.loop, ctx) : defaults.loop,
    bpm: isNum(entry.bpm) ? clampBpm(entry.bpm) : defaults.bpm,
    countMode: countModeOf(entry, defaults.countMode),
    countIn: isBool(entry.countIn) ? entry.countIn : defaults.countIn,
    counts: isBool(entry.counts) ? entry.counts : defaults.counts,
    barNumbers: isBool(entry.barNumbers) ? entry.barNumbers : defaults.barNumbers,
  };
}

/** The account fields of what a screen holds, in the stored order. */
function accountFields(s: ChartSettings): Omit<ChartRecord, "updatedAt"> {
  return { loop: s.loop, bpm: s.bpm, countMode: s.countMode, countIn: s.countIn, counts: s.counts, barNumbers: s.barNumbers };
}

const sameLoop = (x: LoopRange | null | undefined, y: LoopRange | null | undefined) =>
  x === y || (!!x && !!y && x.a === y.a && x.b === y.b && x.aBeat === y.aBeat && x.bBeat === y.bBeat);

function sameChartFields(prev: StoredChart, next: Omit<ChartRecord, "updatedAt">): boolean {
  return sameLoop(prev.loop ?? null, next.loop) && prev.bpm === next.bpm && prev.countMode === next.countMode
    && prev.countIn === next.countIn && prev.counts === next.counts && prev.barNumbers === next.barNumbers;
}

function readDevice(storage: StorageLike | null | undefined): DeviceRecord {
  const entry = readJson(storage, DEVICE_KEY);
  const labels: Record<string, boolean> = {};
  if (isRecord(entry.labels)) for (const [id, v] of Object.entries(entry.labels)) if (isBool(v)) labels[id] = v;
  return {
    keepAwake: isBool(entry.keepAwake) ? entry.keepAwake : DEFAULT_GLOBAL.keepAwake,
    playSide: isPlaySide(entry.playSide) ? entry.playSide : DEFAULT_GLOBAL.playSide,
    labels,
  };
}

function readPrefs(storage: StorageLike | null | undefined): PreferencesRecord | null {
  const entry = readJson(storage, PREFS_KEY);
  if (Object.keys(entry).length === 0) return null;
  return {
    guideLevel: isNum(entry.guideLevel) ? clampLevel(entry.guideLevel) : DEFAULT_GLOBAL.guideLevel,
    lastChartId: typeof entry.lastChartId === "string" && entry.lastChartId ? entry.lastChartId : DEFAULT_GLOBAL.lastChartId,
    updatedAt: isTimestamp(entry.updatedAt) ? entry.updatedAt : 0,
  };
}

/**
 * One-time move from the v1 keys to the v2 layout. Runs when no v2 or device
 * key exists yet and a v1 key does. It moves fields without validating them
 * (loading validates, as before) and stamps every migrated record with the
 * migration time, since the v1 records carried no write time.
 *
 * The v1 keys are left in place, not removed: an older build rolled back
 * onto this device still finds its data, and the cost is a few hundred bytes.
 * The v2 keys are the guard against running twice.
 */
function migrateV1(storage: StorageLike, now: Clock): void {
  try {
    if (storage.getItem(STORAGE_KEY) !== null || storage.getItem(PREFS_KEY) !== null || storage.getItem(DEVICE_KEY) !== null) return;
    const oldStore = readJson(storage, LEGACY_STORAGE_KEY);
    const oldPrefs = readJson(storage, LEGACY_PREFS_KEY);
    if (Object.keys(oldStore).length === 0 && Object.keys(oldPrefs).length === 0) return;
    const stamp = now();
    const store: Store = {};
    const device: DeviceRecord = { keepAwake: DEFAULT_GLOBAL.keepAwake, playSide: DEFAULT_GLOBAL.playSide, labels: {} };
    for (const [chartId, raw] of Object.entries(oldStore)) {
      if (!isRecord(raw)) continue;
      const entry = raw as StoredChart;
      const moved: StoredChart = { updatedAt: stamp };
      if ("loop" in entry) moved.loop = entry.loop as LoopRange | null;
      if ("bpm" in entry) moved.bpm = entry.bpm;
      if ("countMode" in entry) moved.countMode = entry.countMode;
      else if ("click" in entry) moved.click = entry.click;
      if ("countIn" in entry) moved.countIn = entry.countIn;
      if ("counts" in entry) moved.counts = entry.counts;
      if ("barNumbers" in entry) moved.barNumbers = entry.barNumbers;
      store[chartId] = moved;
      if (isBool(entry.labels)) device.labels[chartId] = entry.labels;
    }
    if (isBool(oldPrefs.keepAwake)) device.keepAwake = oldPrefs.keepAwake;
    if (isPlaySide(oldPrefs.playSide)) device.playSide = oldPrefs.playSide;
    if (Object.keys(store).length > 0) writeJson(storage, STORAGE_KEY, store);
    if (Object.keys(oldPrefs).length > 0) {
      const prefs: PreferencesRecord = {
        guideLevel: isNum(oldPrefs.guideLevel) ? clampLevel(oldPrefs.guideLevel) : DEFAULT_GLOBAL.guideLevel,
        lastChartId: typeof oldPrefs.lastChartId === "string" && oldPrefs.lastChartId ? oldPrefs.lastChartId : null,
        updatedAt: stamp,
      };
      writeJson(storage, PREFS_KEY, prefs);
    }
    writeJson(storage, DEVICE_KEY, device);
  } catch {
    /* unreadable or full storage: nothing to migrate, or nowhere to put it */
  }
}

/**
 * Stored values over `defaults`, each field validated; a missing or corrupt
 * entry yields the defaults. `ctx` is the chart's per-bar time signatures
 * (`barContexts(chart)`), which bound the loop's bars and beats.
 */
export function loadSettings(storage: StorageLike | null | undefined, chartId: string, defaults: ChartSettings, ctx: BarMeter, now: Clock = Date.now): ChartSettings {
  if (storage) migrateV1(storage, now);
  const entry = readStore(storage)[chartId];
  const labels = readDevice(storage).labels[chartId];
  const fields = entry && typeof entry === "object" ? chartFieldsOf(entry, defaults, ctx) : accountFields(defaults);
  return { ...fields, labels: isBool(labels) ? labels : defaults.labels };
}

/**
 * Writes one chart's settings, keeping other charts' entries. The account
 * record is stamped with `now()` only when its content changed, and
 * subscribers hear about the save only when something changed: a screen
 * re-saving what it just loaded (after a remote apply, say) must not read as
 * a local write, or every remote change would be echoed back as a push.
 * Never throws.
 */
export function saveSettings(storage: StorageLike | null | undefined, chartId: string, settings: ChartSettings, now: Clock = Date.now): void {
  if (!storage) return;
  try {
    migrateV1(storage, now);
    const store = readStore(storage);
    const prev = store[chartId];
    const next = accountFields(settings);
    const keep = prev && typeof prev === "object" && isTimestamp(prev.updatedAt) && sameChartFields(prev, next);
    store[chartId] = { ...next, updatedAt: keep ? prev.updatedAt! : now() };
    writeJson(storage, STORAGE_KEY, store);
    const device = readDevice(storage);
    const labelsChanged = device.labels[chartId] !== settings.labels;
    if (labelsChanged) {
      device.labels[chartId] = settings.labels;
      writeJson(storage, DEVICE_KEY, device);
    }
    if (!keep || labelsChanged) notifySettings({ kind: "chart", chartId, source: "local" });
  } catch {
    /* quota exceeded, disabled storage: settings simply do not persist */
  }
}

/** Stored global preferences over the defaults, each field validated. */
export function loadGlobalSettings(storage: StorageLike | null | undefined, now: Clock = Date.now): GlobalSettings {
  if (storage) migrateV1(storage, now);
  const prefs = readPrefs(storage);
  const device = readDevice(storage);
  return {
    keepAwake: device.keepAwake,
    playSide: device.playSide,
    lastChartId: prefs ? prefs.lastChartId : DEFAULT_GLOBAL.lastChartId,
    guideLevel: prefs ? prefs.guideLevel : DEFAULT_GLOBAL.guideLevel,
  };
}

/** Writes the global preferences, stamping the account record only when it changed and notifying only when something did. Never throws. */
export function saveGlobalSettings(storage: StorageLike | null | undefined, prefs: GlobalSettings, now: Clock = Date.now): void {
  if (!storage) return;
  try {
    migrateV1(storage, now);
    const prev = readPrefs(storage);
    const same = !!prev && prev.guideLevel === prefs.guideLevel && prev.lastChartId === prefs.lastChartId;
    const record: PreferencesRecord = { guideLevel: prefs.guideLevel, lastChartId: prefs.lastChartId, updatedAt: same ? prev.updatedAt : now() };
    writeJson(storage, PREFS_KEY, record);
    const device = readDevice(storage);
    const deviceChanged = device.keepAwake !== prefs.keepAwake || device.playSide !== prefs.playSide;
    writeJson(storage, DEVICE_KEY, { ...device, keepAwake: prefs.keepAwake, playSide: prefs.playSide } satisfies DeviceRecord);
    if (!same || deviceChanged) notifySettings({ kind: "global", source: "local" });
  } catch {
    /* quota exceeded, disabled storage: preferences simply do not persist */
  }
}

// Favourites: one entry per chart id, `favourite` and `updatedAt`. Absent means not a favourite.

type StoredFavourite = { favourite?: unknown; updatedAt?: unknown };
type FavouriteStore = Record<string, StoredFavourite>;

const readFavouriteStore = (storage: StorageLike | null | undefined): FavouriteStore => readJson(storage, FAVOURITES_KEY) as FavouriteStore;

/** The stored entry as a record, or null when it is missing or malformed. */
function localFavouriteRecord(chartId: string, entry: unknown): FavouriteRecord | null {
  if (!chartId || !isRecord(entry) || !isBool(entry.favourite) || !isTimestamp(entry.updatedAt)) return null;
  return { chartId, favourite: entry.favourite, updatedAt: entry.updatedAt };
}

/** The ids of every chart marked as a favourite on this device, each entry validated. */
export function loadFavourites(storage: StorageLike | null | undefined): Set<string> {
  const out = new Set<string>();
  for (const [chartId, entry] of Object.entries(readFavouriteStore(storage))) {
    if (localFavouriteRecord(chartId, entry)?.favourite) out.add(chartId);
  }
  return out;
}

/** Whether one chart is a favourite. */
export function isFavourite(storage: StorageLike | null | undefined, chartId: string): boolean {
  return localFavouriteRecord(chartId, readFavouriteStore(storage)[chartId])?.favourite === true;
}

/**
 * Marks or unmarks a chart as a favourite. The entry is stamped with `now()`
 * and subscribers notified only when the flag actually changes; a chart that
 * was never a favourite being unmarked writes nothing. Never throws.
 */
export function setFavourite(storage: StorageLike | null | undefined, chartId: string, favourite: boolean, now: Clock = Date.now): void {
  if (!storage || !chartId) return;
  try {
    const store = readFavouriteStore(storage);
    const prev = localFavouriteRecord(chartId, store[chartId]);
    if ((prev?.favourite ?? false) === favourite) return;
    store[chartId] = { favourite, updatedAt: now() };
    writeJson(storage, FAVOURITES_KEY, store);
    notifySettings({ kind: "favourite", chartId, source: "local" });
  } catch {
    /* quota exceeded, disabled storage: the favourite simply does not persist */
  }
}

/** A favourite record that arrived from the account, checked strictly; null when rejected. */
export function validateRemoteFavourite(value: unknown): FavouriteRecord | null {
  if (!isRecord(value)) return null;
  const { chartId, favourite, updatedAt } = value;
  if (typeof chartId !== "string" || !chartId || !isBool(favourite) || !isTimestamp(updatedAt)) return null;
  return { chartId, favourite, updatedAt };
}

/** Every favourite record on this device, marked and unmarked alike, as the engine would push them. */
export function listFavouriteRecords(storage: StorageLike | null | undefined): FavouriteRecord[] {
  const out: FavouriteRecord[] = [];
  for (const [chartId, entry] of Object.entries(readFavouriteStore(storage))) {
    const record = localFavouriteRecord(chartId, entry);
    if (record) out.push(record);
  }
  return out;
}

/** One chart's favourite record as `listFavouriteRecords` would report it, or null. */
export function readFavouriteRecord(storage: StorageLike | null | undefined, chartId: string): FavouriteRecord | null {
  return localFavouriteRecord(chartId, readFavouriteStore(storage)[chartId]);
}

/**
 * A chart settings record that arrived from the account, checked with the
 * same field rules as localStorage but strictly: every field must be present
 * and well typed or the record is rejected (null). A loop outside this
 * chart's bars is dropped and the rest kept, as it is locally. Without `ctx`
 * the loop is checked for shape only; `loadSettings` bounds it later.
 */
export function validateRemoteChartSettings(value: unknown, ctx?: BarMeter): ChartRecord | null {
  if (!isRecord(value)) return null;
  const { loop, bpm, countMode, countIn, counts, barNumbers, updatedAt } = value;
  if (!("loop" in value) || (loop !== null && !isRecord(loop))) return null;
  if (!isNum(bpm) || !isCountMode(countMode) || !isBool(countIn) || !isBool(counts) || !isBool(barNumbers) || !isTimestamp(updatedAt)) return null;
  return {
    loop: loop === null ? null : ctx ? validLoop(loop, ctx) : shapedLoop(loop),
    bpm: clampBpm(bpm),
    countMode,
    countIn,
    counts,
    barNumbers,
    updatedAt,
  };
}

/** A preferences record that arrived from the account, checked like localStorage but strictly; null when rejected. */
export function validateRemotePreferences(value: unknown): PreferencesRecord | null {
  if (!isRecord(value)) return null;
  const { guideLevel, lastChartId, updatedAt } = value;
  if (!isNum(guideLevel) || !isTimestamp(updatedAt)) return null;
  if (lastChartId !== null && typeof lastChartId !== "string") return null;
  return { guideLevel: clampLevel(guideLevel), lastChartId: lastChartId || null, updatedAt };
}

// The bridge the sync engine uses: read the local records it pushes and write the remote ones it applies.

/** The account record stored for one chart as the engine would push it; null when the entry has no tempo or write time. */
function localChartRecord(entry: unknown): ChartRecord | null {
  if (!isRecord(entry)) return null;
  const e = entry as StoredChart;
  if (!isNum(e.bpm) || !isTimestamp(e.updatedAt)) return null;
  const d = defaultSettings(e.bpm, false);
  return {
    loop: shapedLoop(e.loop),
    bpm: clampBpm(e.bpm),
    countMode: countModeOf(e, d.countMode),
    countIn: isBool(e.countIn) ? e.countIn : d.countIn,
    counts: isBool(e.counts) ? e.counts : d.counts,
    barNumbers: isBool(e.barNumbers) ? e.barNumbers : d.barNumbers,
    updatedAt: e.updatedAt,
  };
}

/**
 * Every chart record on this device that is complete enough to sync: it has a
 * tempo and a write time. Booleans a very old build left out take the
 * defaults, as loading does. The loop is checked for shape only; the account
 * screen has no chart to bound it against, and `loadSettings` does that later.
 */
export function listChartRecords(storage: StorageLike | null | undefined): ChartSettingsRecord[] {
  const out: ChartSettingsRecord[] = [];
  for (const [chartId, entry] of Object.entries(readStore(storage))) {
    const record = chartId ? localChartRecord(entry) : null;
    if (record) out.push({ ...record, chartId });
  }
  return out;
}

/** One chart's record as `listChartRecords` would report it, or null. */
export function readChartRecord(storage: StorageLike | null | undefined, chartId: string): ChartSettingsRecord | null {
  const record = localChartRecord(readStore(storage)[chartId]);
  return record ? { ...record, chartId } : null;
}

/** The stored preferences record, or null when none was ever saved. A record saved without a stamp reads as `updatedAt` 0, so any remote copy wins. */
export function readPreferencesRecord(storage: StorageLike | null | undefined): PreferencesRecord | null {
  return readPrefs(storage);
}

/**
 * Options for applying a remote record. `force` writes it even when the
 * stored copy carries a later stamp: the sync engine uses it to adopt the
 * account's stamp for a record whose content the device already has, so a
 * device clock ahead of the server's clamp stops re-pushing the same record.
 * A forced write that changes only the stamp notifies nobody; screens show
 * content, not stamps.
 */
export interface ApplyOptions { force?: boolean }

/**
 * Writes a chart record that arrived from the account, when it is newer than
 * the stored one. On an equal stamp the remote copy wins the tie, but a copy
 * that says the same thing is left alone so nothing is notified for nothing.
 * The record is validated again here: the caller may hold it from before.
 * Notifies subscribers with source "remote". Returns whether storage changed.
 */
export function applyRemoteChartSettings(storage: StorageLike | null | undefined, record: ChartSettingsRecord, now: Clock = Date.now, options: ApplyOptions = {}): boolean {
  if (!storage || typeof record.chartId !== "string" || !record.chartId) return false;
  const next = validateRemoteChartSettings(record);
  if (!next) return false;
  try {
    migrateV1(storage, now);
    const store = readStore(storage);
    const prev = store[record.chartId];
    const prevStamp = prev && isTimestamp(prev.updatedAt) ? prev.updatedAt : -1;
    const sameContent = !!prev && sameChartFields(prev, next);
    if (!options.force && next.updatedAt < prevStamp) return false;
    if (next.updatedAt === prevStamp && sameContent) return false;
    store[record.chartId] = next;
    writeJson(storage, STORAGE_KEY, store);
    if (!sameContent) notifySettings({ kind: "chart", chartId: record.chartId, source: "remote" });
    return true;
  } catch {
    return false;
  }
}

/** The preferences twin of `applyRemoteChartSettings`: writes when newer (or equal and different), then notifies with source "remote". */
export function applyRemotePreferences(storage: StorageLike | null | undefined, record: PreferencesRecord, now: Clock = Date.now, options: ApplyOptions = {}): boolean {
  if (!storage) return false;
  const next = validateRemotePreferences(record);
  if (!next) return false;
  try {
    migrateV1(storage, now);
    const prev = readPrefs(storage);
    const prevStamp = prev ? prev.updatedAt : -1;
    const sameContent = !!prev && prev.guideLevel === next.guideLevel && prev.lastChartId === next.lastChartId;
    if (!options.force && next.updatedAt < prevStamp) return false;
    if (next.updatedAt === prevStamp && sameContent) return false;
    writeJson(storage, PREFS_KEY, next);
    if (!sameContent) notifySettings({ kind: "global", source: "remote" });
    return true;
  } catch {
    return false;
  }
}

/** The favourites twin of `applyRemoteChartSettings`: writes when newer (or equal and different), then notifies with source "remote". */
export function applyRemoteFavourite(storage: StorageLike | null | undefined, record: FavouriteRecord, options: ApplyOptions = {}): boolean {
  if (!storage) return false;
  const next = validateRemoteFavourite(record);
  if (!next) return false;
  try {
    const store = readFavouriteStore(storage);
    const prev = localFavouriteRecord(next.chartId, store[next.chartId]);
    const prevStamp = prev ? prev.updatedAt : -1;
    const sameContent = !!prev && prev.favourite === next.favourite;
    if (!options.force && next.updatedAt < prevStamp) return false;
    if (next.updatedAt === prevStamp && sameContent) return false;
    store[next.chartId] = { favourite: next.favourite, updatedAt: next.updatedAt };
    writeJson(storage, FAVOURITES_KEY, store);
    if (!sameContent) notifySettings({ kind: "favourite", chartId: next.chartId, source: "remote" });
    return true;
  } catch {
    return false;
  }
}
