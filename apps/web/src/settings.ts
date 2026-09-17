import { COUNT_MODES, type CountMode, type LoopRange } from "./playback";
import { normalizeLoop, type BarMeter } from "./chart/loop";

/**
 * Practice settings, persisted in localStorage in six records:
 *
 * - `barline.settings.v2`: per chart, the account-synced fields (loop, bpm,
 *   count mode, count-in, counts, bar numbers) with an `updatedAt`.
 * - `barline.prefs.v2`: the account-global guide level with an `updatedAt`.
 * - `barline.lastchart.v1`: the chart opened last, with its own `updatedAt`,
 *   so opening a chart on one device and nudging the guide level on another
 *   never overwrite each other.
 * - `barline.favourites.v1`: per chart, whether it is a favourite, with an
 *   `updatedAt`. A removed favourite is stored as `false`, not deleted, so
 *   removal syncs like any other write.
 * - `barline.practice.v1`: per chart, per local calendar day, per device, the
 *   passes and seconds played and the tempo range. Each device's row is its
 *   own record; the screens add the devices up for a day.
 * - `barline.device.v1`: device-only fields (the device id, keep awake, play
 *   side, the per-chart drum label toggle, whose default depends on the
 *   viewport, whether the home screen hint was dismissed, and the practice
 *   finder's answers and pad toggle with the time of their last change).
 *   Never synced, so no timestamp on the record itself. The id names this
 *   device's practice rows and goes up inside them, nowhere else.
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
  /**
   * Level per drum id as a percentage of the kit's balance, a drum not named at full (M3-119).
   * Device only and per chart, like the labels: the groove you are working
   * the kick on opens that way tomorrow, another groove opens at full.
   */
  drumLevels: Record<string, number>;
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
export const LAST_CHART_KEY = "barline.lastchart.v1";
export const PRACTICE_KEY = "barline.practice.v1";
/** The keys the first release used; read once by the migration and then left alone. */
export const LEGACY_STORAGE_KEY = "barline.settings.v1";
export const LEGACY_PREFS_KEY = "barline.prefs.v1";

/**
 * Where a change came from. "local": a screen on this device saved it, so
 * the screen already holds it and the sync queue must send it. "remote": the
 * sync engine wrote it from the account, so screens re-read it and the queue
 * leaves it alone. "import": a data file written into the store, which is
 * both at once: screens re-read it like a remote write, and the queue sends
 * it like a local one.
 */
export type SettingsSource = "local" | "remote" | "import";

/**
 * What changed in the stored settings: one chart's account record, the
 * global preferences, the last chart, one chart's favourite flag, one
 * chart's practice history, or one of the drummer's own charts (the
 * document itself, in `barline.charts.v1`; see myCharts.ts). Fired after
 * every local save and after the sync engine applies a remote record, so
 * screens can re-read storage. Screens showing a chart wait until playback
 * stops before re-reading its settings; the other kinds apply at once.
 */
export type SettingsChange =
  | { kind: "chart"; chartId: string; source: SettingsSource }
  | { kind: "global"; source: SettingsSource }
  | { kind: "lastChart"; source: SettingsSource }
  | { kind: "favourite"; chartId: string; source: SettingsSource }
  /** One of the drummer's own charts was written, deleted or applied from the account. `id` is the chart's id. */
  | { kind: "chart_doc"; id: string; source: SettingsSource }
  /** Names the exact row that changed, so a pass recorded at 23:59:59 and handled at 00:00:00 still finds its day. */
  | { kind: "practice"; chartId: string; day: string; deviceId: string; source: SettingsSource }
  /** Where this device is in one list moved (M3-135). Device-only, so the source is always local. */
  | { kind: "list"; listId: string; source: SettingsSource };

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
  /** Ask the browser to keep the screen on while a chart is open, playing or not: the chart is the music stand. */
  keepAwake: boolean;
  /** Which end of the dock holds the Play button, so it sits under the near thumb. */
  playSide: PlaySide;
  /** The chart that was open last, so the library can offer to continue it; null before any chart was opened. */
  lastChartId: string | null;
  /** Level of the click and counting voice against the drum kit, 0 to 100 percent. */
  guideLevel: number;
  /** Level of the drums, 0 to 100 percent. Device only: what this phone plays, like the drum labels. */
  drumLevel: number;
  /**
   * Tuning the timing by ear (M3-106), device only, in milliseconds, tens
   * from -150 to 150. `voiceNudgeMs` moves the counting words against the
   * click, for a word whose measured onset does not sit where this drummer
   * hears it. `screenNudgeMs` moves the bar and the count word on screen
   * against the sound, for headphones or a speaker whose delay the phone does
   * not report. Positive is later. Zero is the phone's own reckoning.
   */
  voiceNudgeMs: number;
  screenNudgeMs: number;
  /**
   * How early the chart turns to the next line, in milliseconds before that
   * line's first bar (M3-117). Device only, tenths of a second from 0 to 3,
   * one second by default. Zero turns the page as the bar starts.
   */
  turnEarlyMs: number;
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
  updatedAt: number;
}

/** The chart opened last. The `last_chart` row when signed in; its own record so it never races the guide level. */
export interface LastChartRecord {
  chartId: string;
  updatedAt: number;
}

/**
 * One row of `practice_days`: what one device recorded on one chart on one
 * local calendar day. `day` is YYYY-MM-DD on the device's calendar and
 * `deviceId` names the device, so two devices practicing the same chart on
 * the same day are two rows, never one; the screens add them up
 * (`sumPracticeDays`). Three things write a row, and the drum-coach's rule for
 * 1.1 is that each says only what it knows: a pass is a measurement and
 * carries a tempo, the timer is a clock and adds seconds, and I practiced
 * this today is a claim and sets `logged`. So the tempos are null on a row no
 * pass has touched, and only a pass ever moves them. `bpmLast` is the tempo
 * of the last completed pass and `lastAt` when it completed; on a row with no
 * pass, `lastAt` is when the tap or the timer last touched it, so the library
 * can still say the chart was practiced today. Two copies of the same
 * device's row merge by larger totals, wider
 * range and later last tempo (`mergePracticeDays`), which makes re-pushing a
 * row harmless.
 */
export interface PracticeDayRecord {
  chartId: string;
  day: string;
  deviceId: string;
  passes: number;
  seconds: number;
  /** Null until a pass is played: a tap and the timer know no tempo. */
  bpmLow: number | null;
  bpmHigh: number | null;
  bpmLast: number | null;
  /** The drummer marked the day by hand, with Play never pressed. */
  logged: boolean;
  lastAt: number;
  updatedAt: number;
}

/** One chart's practice on one day as the screens show it: every device's row for that day added up. */
export interface PracticeDaySummary {
  chartId: string;
  day: string;
  /** Passes and seconds summed across devices. */
  passes: number;
  seconds: number;
  /** The lowest low and the highest high of any device that played a pass; null when none did. */
  bpmLow: number | null;
  bpmHigh: number | null;
  /** The last tempo of whichever device's last pass completed latest. */
  bpmLast: number | null;
  /** Marked by hand on any device. */
  logged: boolean;
  /** When any device last touched the day. */
  lastAt: number;
}

/** One completed pass, as the chart screen reports it: how long it took, the tempo it was played at, and when it ended. */
export interface CompletedPass {
  seconds: number;
  bpm: number;
  at: number;
}

/** One row of `favourites`: whether a chart is a favourite. Removal is `favourite: false`, not row deletion, so it syncs like any write. */
export interface FavouriteRecord {
  chartId: string;
  favourite: boolean;
  updatedAt: number;
}

/** Where a device is in one list: the chart of it opened last, and when. */
export interface ListPlace { chartId: string; at: number }

/** Device-only preferences. Never leave the device (the id travels only inside this device's practice rows). */
export interface DeviceRecord {
  /** A stable random id for this device, made on the first pass recorded here. Absent until then. */
  id?: string;
  /** The id of the account that last signed in on this device, so a different account signing in can be asked about the data here. Absent before any sign-in. */
  lastAccountId?: string;
  keepAwake: boolean;
  playSide: PlaySide;
  /** Drum label toggle per chart id. Absent means the viewport default. */
  labels: Record<string, boolean>;
  /** True once Not now was tapped on the landing page's home screen hint; the hint never shows again on this device. */
  homeScreenHintDismissed?: boolean;
  /** True once the offer to download everything was taken or dismissed on this device; it never shows again here (M3-22). */
  downloadOfferDone?: boolean;
  /** The practice finder's answers and pad toggle. Absent until either is set here. */
  finder?: FinderRecord;
  /** Per list id, the chart of it opened last on this device and when (M3-135): "here" on a sequence's page, and the order of the library's list rows. Absent until a chart in a list is opened. */
  lists?: Record<string, ListPlace>;
  /** Drum level, 0 to 100. Absent means full, so a device that never touched the slider stores the record it always did. */
  drumLevel?: number;
  /** The timing nudges in milliseconds, absent at zero for the same reason. */
  voiceNudgeMs?: number;
  screenNudgeMs?: number;
  /** How early the next line is turned to, in milliseconds, absent at the default second. */
  turnEarlyMs?: number;
  /** Per chart id, the drums not at full and their level, 0 to 200; a chart with every drum at full has no entry. */
  drumLevels?: Record<string, Record<string, number>>;
  /** True while the last eight weeks show as squares on the practice screen. Off by default, on the coach's ruling, and on this device only. */
  eightWeeks?: boolean;
}

/**
 * The practice finder's answers: the question id to the labels chosen on it,
 * the pad toggle beside them, and `at`, the time of the last change. Device
 * only, like the rest of the record: a finder pass is a starting point rather
 * than a preference, so it never syncs and carries no `updatedAt`. If it is
 * ever synced it becomes its own record with its own `updatedAt`, never a
 * field on the preferences.
 *
 * `pad` says what is under the sticks today, which is not changed by opening
 * a chart and coming back, so it is remembered here rather than held by the
 * screen. Absent means off, so a device that has never touched the toggle
 * stores the record it always did.
 */
export interface FinderRecord {
  answers: Record<string, string[]>;
  pad?: boolean;
  at: number;
}

export const GUIDE_LEVEL_DEFAULT = 100;
export const DRUM_LEVEL_DEFAULT = 100;
export const DEFAULT_GLOBAL: GlobalSettings = { keepAwake: true, playSide: "right", lastChartId: null, guideLevel: GUIDE_LEVEL_DEFAULT, drumLevel: DRUM_LEVEL_DEFAULT, voiceNudgeMs: 0, screenNudgeMs: 0, turnEarlyMs: 1000 };

/**
 * The timing nudges move in tens of milliseconds, to 300 either way. The
 * owner tested the voice and found 150 close to the edge; the screen needs
 * more still, since Bluetooth headphones and speakers add 100 to 250 ms and
 * an iPhone reports none of it. The transport caps the whole delay at half a
 * second, which leaves a full nudge plus a reported delay inside it.
 */
export const NUDGE_STEP_MS = 10;
export const NUDGE_MAX_MS = 300;
export const clampNudge = (ms: number): number => (Number.isFinite(ms) ? Math.min(NUDGE_MAX_MS, Math.max(-NUDGE_MAX_MS, Math.round(ms / NUDGE_STEP_MS) * NUDGE_STEP_MS)) : 0);

/** The next line turns this early, in tenths of a second, at most three seconds: more than a bar at most tempos is the bar's start anyway. */
export const TURN_EARLY_DEFAULT_MS = 1000;
export const TURN_EARLY_STEP_MS = 100;
export const TURN_EARLY_MAX_MS = 3000;
/**
 * The steps a drum's level moves through, as a percentage of the kit's own
 * balance: off, quiet (a third, a safety net while the part is learned), full,
 * and four boosts above full for a drum that sits too far back on a phone,
 * the kick most of all. Full is the recommended level, not the top, so there
 * is room to go up. A stored level snaps to the nearest step; nonsense is
 * full, so a bad record never silences a drum.
 */
export const DRUM_LEVELS: readonly number[] = [0, 35, 100, 125, 150, 175, 200];
export const DRUM_LEVEL_FULL = 100;
export const clampDrumLevel = (v: number): number => {
  if (!Number.isFinite(v)) return DRUM_LEVEL_FULL;
  let best = DRUM_LEVELS[0]!;
  for (const step of DRUM_LEVELS) if (Math.abs(step - v) < Math.abs(best - v)) best = step;
  return best;
};
/** The level `by` steps along the scale from `level` (negative is softer), held at the ends. */
export const stepDrumLevel = (level: number, by: number): number => {
  const i = DRUM_LEVELS.indexOf(clampDrumLevel(level));
  return DRUM_LEVELS[Math.min(DRUM_LEVELS.length - 1, Math.max(0, i + (by < 0 ? -1 : 1)))]!;
};
/** The levels worth storing: every drum that is not at full, clamped. */
export function prunedDrumLevels(levels: Readonly<Record<string, number>> | null | undefined): Record<string, number> {
  const out: Record<string, number> = {};
  if (levels) for (const [drum, v] of Object.entries(levels)) { const c = clampDrumLevel(v); if (c !== DRUM_LEVEL_FULL) out[drum] = c; }
  return out;
}
export const sameDrumLevels = (a: Readonly<Record<string, number>>, b: Readonly<Record<string, number>>): boolean => {
  const ka = Object.keys(a), kb = Object.keys(b);
  return ka.length === kb.length && ka.every((k) => a[k] === b[k]);
};

export const clampTurnEarly = (ms: number): number => (Number.isFinite(ms) ? Math.min(TURN_EARLY_MAX_MS, Math.max(0, Math.round(ms / TURN_EARLY_STEP_MS) * TURN_EARLY_STEP_MS)) : TURN_EARLY_DEFAULT_MS);
export const BPM_MIN = 40;
export const BPM_MAX = 240;

export const clampBpm = (n: number) => Math.min(BPM_MAX, Math.max(BPM_MIN, Math.round(n)));
/** A guide level as a whole percentage from 0 to 100. */
export const clampLevel = (n: number) => Math.min(100, Math.max(0, Math.round(n)));

/** Defaults: counts off; drum labels only on wide viewports; bar numbers on; count-in on; nothing on the beat. */
/**
 * What a chart opens with before the drummer has touched anything. Counts and
 * drum labels are on for a beginner chart (level 1 or 2) at every width, which
 * is what the reference render for beginner notation shows and what the
 * teaching review asked for (M3-18); otherwise labels follow the width and
 * counts start off.
 */
export function defaultSettings(chartBpm: number, wide: boolean, beginner = false): ChartSettings {
  return { loop: null, bpm: clampBpm(chartBpm), countMode: "off", countIn: true, counts: beginner, labels: wide || beginner, barNumbers: true, drumLevels: {} };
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
  const device: DeviceRecord = {
    keepAwake: isBool(entry.keepAwake) ? entry.keepAwake : DEFAULT_GLOBAL.keepAwake,
    playSide: isPlaySide(entry.playSide) ? entry.playSide : DEFAULT_GLOBAL.playSide,
    labels,
  };
  if (typeof entry.id === "string" && entry.id) device.id = entry.id;
  if (typeof entry.lastAccountId === "string" && entry.lastAccountId) device.lastAccountId = entry.lastAccountId;
  if (entry.homeScreenHintDismissed === true) device.homeScreenHintDismissed = true;
  if (entry.downloadOfferDone === true) device.downloadOfferDone = true;
  if (isNum(entry.drumLevel) && clampLevel(entry.drumLevel) !== DRUM_LEVEL_DEFAULT) device.drumLevel = clampLevel(entry.drumLevel);
  if (isNum(entry.voiceNudgeMs) && clampNudge(entry.voiceNudgeMs) !== 0) device.voiceNudgeMs = clampNudge(entry.voiceNudgeMs);
  if (isNum(entry.screenNudgeMs) && clampNudge(entry.screenNudgeMs) !== 0) device.screenNudgeMs = clampNudge(entry.screenNudgeMs);
  if (isNum(entry.turnEarlyMs) && clampTurnEarly(entry.turnEarlyMs) !== TURN_EARLY_DEFAULT_MS) device.turnEarlyMs = clampTurnEarly(entry.turnEarlyMs);
  if (isRecord(entry.drumLevels)) {
    const all: Record<string, Record<string, number>> = {};
    for (const [chartId, raw] of Object.entries(entry.drumLevels)) {
      if (!isRecord(raw)) continue;
      const nums: Record<string, number> = {};
      for (const [drum, v] of Object.entries(raw)) if (isNum(v)) nums[drum] = v;
      const kept = prunedDrumLevels(nums);
      if (Object.keys(kept).length) all[chartId] = kept;
    }
    if (Object.keys(all).length) device.drumLevels = all;
  }
  if (entry.eightWeeks === true) device.eightWeeks = true;
  const finder = readFinder(entry.finder);
  if (finder) device.finder = finder;
  if (isRecord(entry.lists)) {
    const lists: Record<string, ListPlace> = {};
    for (const [listId, raw] of Object.entries(entry.lists)) {
      if (isRecord(raw) && typeof raw.chartId === "string" && raw.chartId && isNum(raw.at)) lists[listId] = { chartId: raw.chartId, at: raw.at };
    }
    if (Object.keys(lists).length) device.lists = lists;
  }
  return device;
}

/** Where this device is in each list it has opened a chart of, by list id. Empty when none. */
export function listPlaces(storage: StorageLike | null | undefined): Readonly<Record<string, ListPlace>> {
  return readDevice(storage).lists ?? {};
}

/**
 * Records that a chart in a list was opened on this device, so the list's
 * page marks it "here" and the library's list rows order by it. Device-only,
 * like the rest of the record; a place is a pointer, not practice. Never
 * throws. The same chart opened again (chart to practice and back) moves
 * nothing and says nothing; the stamp is the last time the place changed.
 */
export function noteListOpened(storage: StorageLike | null | undefined, listId: string, chartId: string, now: Clock = Date.now): void {
  if (!storage) return;
  try {
    const device = readDevice(storage);
    if (device.lists?.[listId]?.chartId === chartId) return;
    const lists = { ...(device.lists ?? {}), [listId]: { chartId, at: now() } };
    writeJson(storage, DEVICE_KEY, { ...device, lists } satisfies DeviceRecord);
    notifySettings({ kind: "list", listId, source: "local" });
  } catch {
    /* full or disabled storage: the page marks chart 1 */
  }
}

/** The stored finder answers, or null when the field is absent or malformed. Anything that is not a list of labels is dropped. */
function readFinder(value: unknown): FinderRecord | null {
  if (!isRecord(value) || !isRecord(value.answers)) return null;
  const answers: Record<string, string[]> = {};
  for (const [questionId, labels] of Object.entries(value.answers)) {
    if (!Array.isArray(labels)) continue;
    const kept = labels.filter((l): l is string => typeof l === "string" && !!l);
    if (kept.length) answers[questionId] = kept;
  }
  const finder: FinderRecord = { answers, at: isNum(value.at) ? value.at : 0 };
  if (value.pad === true) finder.pad = true;
  return finder;
}

/** The finder answers stored on this device: question id to the labels chosen on it. Empty when the finder has not been used here. */
export function readFinderAnswers(storage: StorageLike | null | undefined): Record<string, string[]> {
  return readDevice(storage).finder?.answers ?? {};
}

/** Whether the finder's pad toggle is on for this device. Off until it is turned on here. */
export function readFinderPad(storage: StorageLike | null | undefined): boolean {
  return readDevice(storage).finder?.pad === true;
}

/**
 * Records the finder's answers, stamped with the time of the change. Called
 * on every tap, so the step screens keep no state of their own. Device only,
 * so nothing is queued for the account. Never throws.
 */
export function saveFinderAnswers(storage: StorageLike | null | undefined, answers: Record<string, string[]>, now: Clock = Date.now): void {
  if (!storage) return;
  try {
    const device = readDevice(storage);
    const kept: Record<string, string[]> = {};
    for (const [questionId, labels] of Object.entries(answers)) if (labels.length) kept[questionId] = [...labels];
    const finder: FinderRecord = { answers: kept, at: now() };
    // The pad toggle is set on the same screen and outlives an answer change, so answering never turns it off.
    if (device.finder?.pad) finder.pad = true;
    writeJson(storage, DEVICE_KEY, { ...device, finder } satisfies DeviceRecord);
  } catch {
    /* full or disabled storage: the answers live for this visit only */
  }
}

/** Records the finder's pad toggle beside the answers, stamped with the time of the change. Never throws. */
export function saveFinderPad(storage: StorageLike | null | undefined, pad: boolean, now: Clock = Date.now): void {
  if (!storage) return;
  try {
    const device = readDevice(storage);
    const finder: FinderRecord = { answers: device.finder?.answers ?? {}, at: now() };
    if (pad) finder.pad = true;
    writeJson(storage, DEVICE_KEY, { ...device, finder } satisfies DeviceRecord);
  } catch {
    /* full or disabled storage: the toggle lives for this visit only */
  }
}

/** Forgets the finder's answers and its pad toggle: Start over. Never throws. */
export function clearFinderAnswers(storage: StorageLike | null | undefined): void {
  if (!storage) return;
  try {
    const { finder: _finder, ...device } = readDevice(storage);
    writeJson(storage, DEVICE_KEY, device satisfies DeviceRecord);
  } catch {
    /* full or disabled storage: the answers live for this visit only */
  }
}

/**
 * Writes the device record as it stands (the defaults, on a fresh device) so
 * the key exists. The landing page calls this from Open Bar Line: any
 * `barline.*` key means the device has used the app, and the next visit to
 * `/` lands in the library. Never throws.
 */
export function touchDevice(storage: StorageLike | null | undefined): void {
  if (!storage) return;
  try {
    if (storage.getItem(DEVICE_KEY) !== null) return;
    writeJson(storage, DEVICE_KEY, readDevice(storage));
  } catch {
    /* full or disabled storage: the landing page shows again next time */
  }
}

/** Whether the practice screen shows the last eight weeks as squares on this device. Off until turned on. */
export function isEightWeeksShown(storage: StorageLike | null | undefined): boolean {
  return readDevice(storage).eightWeeks === true;
}

/** Turns the squares on or off on this device. Off is the absence of the field, so a device that never turned them on stores the record it always did. Never throws. */
export function setEightWeeksShown(storage: StorageLike | null | undefined, on: boolean): void {
  if (!storage) return;
  try {
    const { eightWeeks: _was, ...device } = readDevice(storage);
    writeJson(storage, DEVICE_KEY, (on ? { ...device, eightWeeks: true } : device) satisfies DeviceRecord);
  } catch {
    /* full or disabled storage: the squares stay as they were */
  }
}

/** Whether Not now was tapped on the home screen hint on this device. */
export function isHomeScreenHintDismissed(storage: StorageLike | null | undefined): boolean {
  return readDevice(storage).homeScreenHintDismissed === true;
}

/** Records Not now on the home screen hint. Device-only, like the rest of the record. Never throws. */
export function dismissHomeScreenHint(storage: StorageLike | null | undefined): void {
  if (!storage) return;
  try {
    const device = readDevice(storage);
    if (device.homeScreenHintDismissed) return;
    writeJson(storage, DEVICE_KEY, { ...device, homeScreenHintDismissed: true } satisfies DeviceRecord);
  } catch {
    /* full or disabled storage: the hint may show once more */
  }
}

/** Whether the offer to download everything was taken or dismissed on this device. */
export function isDownloadOfferDone(storage: StorageLike | null | undefined): boolean {
  return readDevice(storage).downloadOfferDone === true;
}

/** Records that the offer to download everything was taken or dismissed: it is shown once, and never again on this device. Never throws. */
export function closeDownloadOffer(storage: StorageLike | null | undefined): void {
  if (!storage) return;
  try {
    const device = readDevice(storage);
    if (device.downloadOfferDone) return;
    writeJson(storage, DEVICE_KEY, { ...device, downloadOfferDone: true } satisfies DeviceRecord);
  } catch {
    /* full or disabled storage: the offer may show once more */
  }
}

/** A fresh device id: a UUID where the platform offers one, otherwise a long random string. */
function newDeviceId(): string {
  try {
    const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
    if (c && typeof c.randomUUID === "function") return c.randomUUID();
  } catch {
    /* no crypto: fall through */
  }
  return Array.from({ length: 4 }, () => Math.random().toString(36).slice(2, 10).padEnd(8, "0")).join("-");
}

/**
 * This device's id, made and stored on first use. It names this device's
 * practice rows, so two devices practicing on the same day never share a row.
 * Without storage every call is a new id; nothing can be recorded then anyway.
 */
/** This device's id as stored, or null when no pass was ever recorded here. Makes none. */
export function readDeviceId(storage: StorageLike | null | undefined): string | null {
  return readDevice(storage).id ?? null;
}

export function deviceId(storage: StorageLike | null | undefined): string {
  const device = readDevice(storage);
  if (device.id) return device.id;
  const id = newDeviceId();
  if (storage) {
    try {
      writeJson(storage, DEVICE_KEY, { ...device, id } satisfies DeviceRecord);
    } catch {
      /* full or disabled storage: the id lives for this page only */
    }
  }
  return id;
}

/** The id of the account that last signed in on this device, or null before any sign-in. */
export function readDeviceAccount(storage: StorageLike | null | undefined): string | null {
  return readDevice(storage).lastAccountId ?? null;
}

/** Records the account that now uses this device. Never throws. */
export function writeDeviceAccount(storage: StorageLike | null | undefined, accountId: string): void {
  if (!storage || !accountId) return;
  try {
    const device = readDevice(storage);
    if (device.lastAccountId === accountId) return;
    writeJson(storage, DEVICE_KEY, { ...device, lastAccountId: accountId } satisfies DeviceRecord);
  } catch {
    /* full or disabled storage: the next sign-in asks again */
  }
}

function readPrefs(storage: StorageLike | null | undefined): PreferencesRecord | null {
  const entry = readJson(storage, PREFS_KEY);
  if (Object.keys(entry).length === 0) return null;
  return {
    guideLevel: isNum(entry.guideLevel) ? clampLevel(entry.guideLevel) : DEFAULT_GLOBAL.guideLevel,
    updatedAt: isTimestamp(entry.updatedAt) ? entry.updatedAt : 0,
  };
}

/** The stored last chart, validated, or null when none was saved or the entry is malformed. */
function readLastChart(storage: StorageLike | null | undefined): LastChartRecord | null {
  const entry = readJson(storage, LAST_CHART_KEY);
  if (typeof entry.chartId !== "string" || !entry.chartId) return null;
  return { chartId: entry.chartId, updatedAt: isTimestamp(entry.updatedAt) ? entry.updatedAt : 0 };
}

/**
 * One-time move of the last chart out of the v2 preferences record into its
 * own key. Earlier builds of the account layer kept `lastChartId` beside the
 * guide level; the two now carry separate stamps. Runs whenever the
 * preferences entry still carries the field: the field is removed, and the
 * value moves into the new key only when nothing is there yet, so a last
 * chart already recorded under the new key is never overwritten by an old one.
 * The moved record is stamped 0, not with the preferences stamp: that stamp
 * was the guide level's as much as the chart's, so any last chart the account
 * holds wins over it, while an account with none still receives it.
 */
function migrateLastChart(storage: StorageLike): void {
  try {
    const raw = storage.getItem(PREFS_KEY);
    if (raw === null) return;
    const entry = readJson(storage, PREFS_KEY);
    if (!("lastChartId" in entry)) return;
    const { lastChartId, ...rest } = entry;
    if (storage.getItem(LAST_CHART_KEY) === null && typeof lastChartId === "string" && lastChartId) {
      writeJson(storage, LAST_CHART_KEY, { chartId: lastChartId, updatedAt: 0 } satisfies LastChartRecord);
    }
    writeJson(storage, PREFS_KEY, rest);
  } catch {
    /* unreadable or full storage: the old field stays and is ignored */
  }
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
        updatedAt: stamp,
      };
      writeJson(storage, PREFS_KEY, prefs);
      if (typeof oldPrefs.lastChartId === "string" && oldPrefs.lastChartId && storage.getItem(LAST_CHART_KEY) === null) {
        writeJson(storage, LAST_CHART_KEY, { chartId: oldPrefs.lastChartId, updatedAt: stamp } satisfies LastChartRecord);
      }
    }
    writeJson(storage, DEVICE_KEY, device);
  } catch {
    /* unreadable or full storage: nothing to migrate, or nowhere to put it */
  }
}

/** Both one-time moves, in order: the v1 keys into the v2 layout, then the last chart out of the v2 preferences. */
function migrate(storage: StorageLike, now: Clock): void {
  migrateV1(storage, now);
  migrateLastChart(storage);
}

/**
 * Stored values over `defaults`, each field validated; a missing or corrupt
 * entry yields the defaults. `ctx` is the chart's per-bar time signatures
 * (`barContexts(chart)`), which bound the loop's bars and beats.
 */
export function loadSettings(storage: StorageLike | null | undefined, chartId: string, defaults: ChartSettings, ctx: BarMeter, now: Clock = Date.now): ChartSettings {
  if (storage) migrate(storage, now);
  const entry = readStore(storage)[chartId];
  const device = readDevice(storage);
  const labels = device.labels[chartId];
  const fields = entry && typeof entry === "object" ? chartFieldsOf(entry, defaults, ctx) : accountFields(defaults);
  return { ...fields, labels: isBool(labels) ? labels : defaults.labels, drumLevels: { ...(device.drumLevels?.[chartId] ?? {}) } };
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
    migrate(storage, now);
    const store = readStore(storage);
    const prev = store[chartId];
    const next = accountFields(settings);
    const keep = prev && typeof prev === "object" && isTimestamp(prev.updatedAt) && sameChartFields(prev, next);
    store[chartId] = { ...next, updatedAt: keep ? prev.updatedAt! : now() };
    writeJson(storage, STORAGE_KEY, store);
    const device = readDevice(storage);
    const labelsChanged = device.labels[chartId] !== settings.labels;
    const levels = prunedDrumLevels(settings.drumLevels);
    const levelsChanged = !sameDrumLevels(device.drumLevels?.[chartId] ?? {}, levels);
    if (labelsChanged || levelsChanged) {
      device.labels[chartId] = settings.labels;
      const all = { ...(device.drumLevels ?? {}) };
      if (Object.keys(levels).length) all[chartId] = levels; else delete all[chartId];
      if (Object.keys(all).length) device.drumLevels = all; else delete device.drumLevels;
      writeJson(storage, DEVICE_KEY, device);
    }
    if (!keep || labelsChanged || levelsChanged) notifySettings({ kind: "chart", chartId, source: "local" });
  } catch {
    /* quota exceeded, disabled storage: settings simply do not persist */
  }
}

/** Stored global preferences over the defaults, each field validated. */
export function loadGlobalSettings(storage: StorageLike | null | undefined, now: Clock = Date.now): GlobalSettings {
  if (storage) migrate(storage, now);
  const prefs = readPrefs(storage);
  const device = readDevice(storage);
  return {
    keepAwake: device.keepAwake,
    playSide: device.playSide,
    lastChartId: readLastChart(storage)?.chartId ?? DEFAULT_GLOBAL.lastChartId,
    guideLevel: prefs ? prefs.guideLevel : DEFAULT_GLOBAL.guideLevel,
    drumLevel: device.drumLevel ?? DRUM_LEVEL_DEFAULT,
    voiceNudgeMs: device.voiceNudgeMs ?? 0,
    screenNudgeMs: device.screenNudgeMs ?? 0,
    turnEarlyMs: device.turnEarlyMs ?? TURN_EARLY_DEFAULT_MS,
  };
}

/**
 * Writes the global preferences. The three stores behind them are written
 * apart: the preferences record and the last chart each get a fresh stamp
 * only when their own content changed, and each notifies on its own, so a
 * change to one never looks like a write to the other. Device fields never
 * stamp anything. Never throws.
 */
export function saveGlobalSettings(storage: StorageLike | null | undefined, prefs: GlobalSettings, now: Clock = Date.now): void {
  if (!storage) return;
  try {
    migrate(storage, now);
    const prev = readPrefs(storage);
    const same = !!prev && prev.guideLevel === prefs.guideLevel;
    const record: PreferencesRecord = { guideLevel: prefs.guideLevel, updatedAt: same ? prev.updatedAt : now() };
    writeJson(storage, PREFS_KEY, record);
    const prevLast = readLastChart(storage);
    // The last chart only ever moves forward to a chart; there is no way to "un-open" one, so null leaves the record alone.
    const lastChanged = prefs.lastChartId !== null && prevLast?.chartId !== prefs.lastChartId;
    if (prefs.lastChartId !== null && lastChanged) writeJson(storage, LAST_CHART_KEY, { chartId: prefs.lastChartId, updatedAt: now() } satisfies LastChartRecord);
    const device = readDevice(storage);
    const drumLevel = clampLevel(prefs.drumLevel);
    const voiceNudgeMs = clampNudge(prefs.voiceNudgeMs);
    const screenNudgeMs = clampNudge(prefs.screenNudgeMs);
    const turnEarlyMs = clampTurnEarly(prefs.turnEarlyMs);
    const deviceChanged = device.keepAwake !== prefs.keepAwake || device.playSide !== prefs.playSide || (device.drumLevel ?? DRUM_LEVEL_DEFAULT) !== drumLevel
      || (device.voiceNudgeMs ?? 0) !== voiceNudgeMs || (device.screenNudgeMs ?? 0) !== screenNudgeMs || (device.turnEarlyMs ?? TURN_EARLY_DEFAULT_MS) !== turnEarlyMs;
    const { drumLevel: _stored, voiceNudgeMs: _voice, screenNudgeMs: _screen, turnEarlyMs: _turn, ...rest } = device;
    const next: DeviceRecord = { ...rest, keepAwake: prefs.keepAwake, playSide: prefs.playSide };
    if (drumLevel !== DRUM_LEVEL_DEFAULT) next.drumLevel = drumLevel;
    if (voiceNudgeMs !== 0) next.voiceNudgeMs = voiceNudgeMs;
    if (screenNudgeMs !== 0) next.screenNudgeMs = screenNudgeMs;
    if (turnEarlyMs !== TURN_EARLY_DEFAULT_MS) next.turnEarlyMs = turnEarlyMs;
    writeJson(storage, DEVICE_KEY, next satisfies DeviceRecord);
    if (!same || deviceChanged) notifySettings({ kind: "global", source: "local" });
    if (lastChanged) notifySettings({ kind: "lastChart", source: "local" });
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
  const { guideLevel, updatedAt } = value;
  if (!isNum(guideLevel) || !isTimestamp(updatedAt)) return null;
  return { guideLevel: clampLevel(guideLevel), updatedAt };
}

/** A last chart record that arrived from the account, checked strictly; null when rejected (a null chart id included: there is nothing to continue). */
export function validateRemoteLastChart(value: unknown): LastChartRecord | null {
  if (!isRecord(value)) return null;
  const { chartId, updatedAt } = value;
  if (typeof chartId !== "string" || !chartId || !isTimestamp(updatedAt)) return null;
  return { chartId, updatedAt };
}

/** The stored last chart record, or null when no chart was ever opened. */
export function readLastChartRecord(storage: StorageLike | null | undefined): LastChartRecord | null {
  if (storage) migrateLastChart(storage);
  return readLastChart(storage);
}

/** The last chart twin of `applyRemoteChartSettings`: writes when newer (or equal and different), then notifies with source "remote". */
export function applyRemoteLastChart(storage: StorageLike | null | undefined, record: LastChartRecord, options: ApplyOptions = {}): boolean {
  if (!storage) return false;
  const next = validateRemoteLastChart(record);
  if (!next) return false;
  try {
    migrateLastChart(storage);
    const prev = readLastChart(storage);
    const prevStamp = prev ? prev.updatedAt : -1;
    const sameContent = !!prev && prev.chartId === next.chartId;
    if (!options.force && next.updatedAt < prevStamp) return false;
    if (next.updatedAt === prevStamp && sameContent) return false;
    writeJson(storage, LAST_CHART_KEY, next);
    if (!sameContent) notifySettings({ kind: "lastChart", source: options.source ?? "remote" });
    return true;
  } catch {
    return false;
  }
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
 * content, not stamps. `source` is what the change notice carries: "remote"
 * unless said otherwise; a data file being imported says "import", so the
 * queue sends what it changed.
 */
export interface ApplyOptions { force?: boolean; source?: Exclude<SettingsSource, "local"> }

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
    migrate(storage, now);
    const store = readStore(storage);
    const prev = store[record.chartId];
    const prevStamp = prev && isTimestamp(prev.updatedAt) ? prev.updatedAt : -1;
    const sameContent = !!prev && sameChartFields(prev, next);
    if (!options.force && next.updatedAt < prevStamp) return false;
    if (next.updatedAt === prevStamp && sameContent) return false;
    store[record.chartId] = next;
    writeJson(storage, STORAGE_KEY, store);
    if (!sameContent) notifySettings({ kind: "chart", chartId: record.chartId, source: options.source ?? "remote" });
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
    migrate(storage, now);
    const prev = readPrefs(storage);
    const prevStamp = prev ? prev.updatedAt : -1;
    const sameContent = !!prev && prev.guideLevel === next.guideLevel;
    if (!options.force && next.updatedAt < prevStamp) return false;
    if (next.updatedAt === prevStamp && sameContent) return false;
    writeJson(storage, PREFS_KEY, next);
    if (!sameContent) notifySettings({ kind: "global", source: options.source ?? "remote" });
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
    if (!sameContent) notifySettings({ kind: "favourite", chartId: next.chartId, source: options.source ?? "remote" });
    return true;
  } catch {
    return false;
  }
}

// Practice history: one entry per chart id, local calendar day and device. Each device's row is its own record; the screens add them up.

type StoredPracticeDay = Partial<Record<keyof Omit<PracticeDayRecord, "chartId" | "day" | "deviceId">, unknown>>;
/** chart id, then day, then device id. */
type PracticeStore = Record<string, Record<string, Record<string, StoredPracticeDay>>>;

const readPracticeStore = (storage: StorageLike | null | undefined): PracticeStore => {
  const out: PracticeStore = {};
  for (const [chartId, days] of Object.entries(readJson(storage, PRACTICE_KEY))) {
    if (!chartId || !isRecord(days)) continue;
    const chart: PracticeStore[string] = {};
    for (const [day, devices] of Object.entries(days)) if (isRecord(devices)) chart[day] = devices as Record<string, StoredPracticeDay>;
    out[chartId] = chart;
  }
  return out;
};

const pad2 = (n: number) => String(n).padStart(2, "0");

/** The local calendar day of a moment, as YYYY-MM-DD. Practice is remembered by the day it happened on the device's calendar. */
export function localDay(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

const DAY_RE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
export const isDay = (v: unknown): v is string => typeof v === "string" && DAY_RE.test(v);
const isCount = (v: unknown): v is number => isNum(v) && Number.isInteger(v) && v >= 0;
/** The most one row may hold, the bounds migration 0003 puts on the table: a day has 86400 seconds, and nobody plays ten thousand passes. The client never writes past them, so the account never refuses a row for its size. */
export const MAX_DAY_SECONDS = 86400;
export const MAX_DAY_PASSES = 10000;

/**
 * A practice day record checked strictly, as it arrives from the account or
 * is read back from localStorage: every field present and well typed, whole
 * non-negative counts, tempos within the dial's range and low never above
 * high. The three tempos may all be null (or absent) only on a row with no
 * passes; a row that has passes must carry them. `logged` may be absent, and
 * reads as false: rows written before 1.1 have no such field. Null when
 * rejected.
 */
export function validateRemotePracticeDay(value: unknown): PracticeDayRecord | null {
  if (!isRecord(value)) return null;
  const { chartId, day, deviceId, passes, seconds, bpmLow, bpmHigh, bpmLast, logged, lastAt, updatedAt } = value;
  if (typeof chartId !== "string" || !chartId || !isDay(day) || typeof deviceId !== "string" || !deviceId) return null;
  if (!isCount(passes) || !isCount(seconds)) return null;
  if (logged !== undefined && typeof logged !== "boolean") return null;
  if (!isTimestamp(lastAt) || !isTimestamp(updatedAt)) return null;
  // Held to the table's bounds the way the tempos are held to the dial's, rather than dropped.
  const base = { chartId, day, deviceId, passes: Math.min(passes, MAX_DAY_PASSES), seconds: Math.min(seconds, MAX_DAY_SECONDS), logged: logged === true, lastAt, updatedAt };
  if (bpmLow == null && bpmHigh == null && bpmLast == null) return passes === 0 ? { ...base, bpmLow: null, bpmHigh: null, bpmLast: null } : null;
  if (!isNum(bpmLow) || !isNum(bpmHigh) || !isNum(bpmLast)) return null;
  const low = clampBpm(bpmLow), high = clampBpm(bpmHigh);
  if (low > high) return null;
  return { ...base, bpmLow: low, bpmHigh: high, bpmLast: clampBpm(bpmLast) };
}

/** Whether two practice day records say the same thing, the write stamp aside. Rows of different devices never do. */
export function samePracticeContent(a: PracticeDayRecord, b: PracticeDayRecord): boolean {
  return a.chartId === b.chartId && a.day === b.day && a.deviceId === b.deviceId && a.passes === b.passes && a.seconds === b.seconds
    && a.bpmLow === b.bpmLow && a.bpmHigh === b.bpmHigh && a.bpmLast === b.bpmLast && a.logged === b.logged && a.lastAt === b.lastAt;
}

/** Whether a row says nothing at all: no passes, no seconds and not logged. Such a row exists only after an undo, and the screens skip it. */
export const emptyPracticeDay = (r: { passes: number; seconds: number; logged: boolean }): boolean => r.passes === 0 && r.seconds === 0 && !r.logged;

/** The smaller and larger of two tempos that may each be missing. */
const minBpm = (a: number | null, b: number | null): number | null => (a === null ? b : b === null ? a : Math.min(a, b));
const maxBpm = (a: number | null, b: number | null): number | null => (a === null ? b : b === null ? a : Math.max(a, b));

/**
 * The merge rule for two copies of the same device's row (the device's own
 * and the account's, say): the larger totals (passes, seconds), the wider
 * tempo range, and the last tempo of whichever copy was touched later (by
 * `lastAt`; on the same instant the higher tempo, so the result does not
 * depend on the order of the arguments), falling back to the other copy's
 * when the later one has none. `logged` follows the copy with the later
 * write stamp, so an undo survives a round trip through the account rather
 * than being resurrected by the copy that still says yes; on the same stamp
 * the undo stands. The stamp is the later of the two. Commutative and
 * idempotent, so a row pushed twice or pulled back never inflates. Rows of
 * different devices are never merged; `sumPracticeDays` adds them up for
 * display.
 */
export function mergePracticeDays(a: PracticeDayRecord, b: PracticeDayRecord): PracticeDayRecord {
  const later = a.lastAt > b.lastAt || (a.lastAt === b.lastAt && (a.bpmLast ?? -1) >= (b.bpmLast ?? -1)) ? a : b;
  const other = later === a ? b : a;
  const logged = a.updatedAt === b.updatedAt ? a.logged && b.logged : (a.updatedAt > b.updatedAt ? a : b).logged;
  return {
    chartId: a.chartId,
    day: a.day,
    deviceId: a.deviceId,
    passes: Math.max(a.passes, b.passes),
    seconds: Math.max(a.seconds, b.seconds),
    bpmLow: minBpm(a.bpmLow, b.bpmLow),
    bpmHigh: maxBpm(a.bpmHigh, b.bpmHigh),
    bpmLast: later.bpmLast ?? other.bpmLast,
    logged,
    lastAt: later.lastAt,
    updatedAt: Math.max(a.updatedAt, b.updatedAt),
  };
}

/** The stored entry as a record, or null when malformed. */
const localPracticeDay = (chartId: string, day: string, deviceId: string, entry: unknown): PracticeDayRecord | null =>
  isRecord(entry) ? validateRemotePracticeDay({ ...entry, chartId, day, deviceId }) : null;

/** Every device's rows for one chart, each entry validated, in storage order. */
function chartPracticeRows(chartId: string, days: PracticeStore[string] | undefined): PracticeDayRecord[] {
  const out: PracticeDayRecord[] = [];
  for (const [day, devices] of Object.entries(days ?? {})) {
    for (const [deviceId, entry] of Object.entries(devices)) {
      const record = localPracticeDay(chartId, day, deviceId, entry);
      if (record) out.push(record);
    }
  }
  return out;
}

/** Every practice row on this device (every chart, day and device it knows), each entry validated, in storage order. */
export function listPracticeDays(storage: StorageLike | null | undefined): PracticeDayRecord[] {
  const out: PracticeDayRecord[] = [];
  for (const [chartId, days] of Object.entries(readPracticeStore(storage))) out.push(...chartPracticeRows(chartId, days));
  return out;
}

const newestFirst = (x: { day: string }, y: { day: string }) => (x.day < y.day ? 1 : x.day > y.day ? -1 : 0);

/**
 * The rows added up per chart and day, newest day first: passes and seconds
 * are summed across devices, logged is true when any device says so, the
 * range is the lowest low to the highest high of the devices that played a
 * pass, and the last tempo is that of whichever device's last pass completed
 * latest (on the same instant the higher tempo, so the order of the rows does
 * not matter). A row that says nothing, which is what an undo leaves, is
 * skipped, so a day with only that row is not a day.
 */
export function sumPracticeDays(rows: readonly PracticeDayRecord[]): PracticeDaySummary[] {
  const byDay = new Map<string, PracticeDaySummary & { tempoAt: number }>();
  for (const r of rows) {
    if (emptyPracticeDay(r)) continue;
    const key = `${r.chartId}\n${r.day}`;
    const s = byDay.get(key);
    // When this row's tempo was set: a row without a pass has none to offer.
    const tempoAt = r.bpmLast === null ? -1 : r.lastAt;
    if (!s) {
      byDay.set(key, { chartId: r.chartId, day: r.day, passes: r.passes, seconds: r.seconds, bpmLow: r.bpmLow, bpmHigh: r.bpmHigh, bpmLast: r.bpmLast, logged: r.logged, lastAt: r.lastAt, tempoAt });
      continue;
    }
    s.passes += r.passes;
    s.seconds += r.seconds;
    s.logged = s.logged || r.logged;
    s.bpmLow = minBpm(s.bpmLow, r.bpmLow);
    s.bpmHigh = maxBpm(s.bpmHigh, r.bpmHigh);
    s.lastAt = Math.max(s.lastAt, r.lastAt);
    if (r.bpmLast !== null && (tempoAt > s.tempoAt || (tempoAt === s.tempoAt && r.bpmLast > (s.bpmLast ?? -1)))) {
      s.bpmLast = r.bpmLast;
      s.tempoAt = tempoAt;
    }
  }
  return [...byDay.values()].sort(newestFirst).map(({ tempoAt: _t, ...summary }) => summary);
}

/** One chart's practice days as the screens show them: every device added up per day, newest first. */
export function readPracticeDays(storage: StorageLike | null | undefined, chartId: string): PracticeDaySummary[] {
  return sumPracticeDays(chartPracticeRows(chartId, readPracticeStore(storage)[chartId]));
}

/** One device's row for one chart and day, or null. */
export function readPracticeDay(storage: StorageLike | null | undefined, chartId: string, day: string, deviceId: string): PracticeDayRecord | null {
  return localPracticeDay(chartId, day, deviceId, readPracticeStore(storage)[chartId]?.[day]?.[deviceId]);
}

/** The latest day each chart was practiced on, on any device, with when that day was last touched, for the library's Recently practiced order. A day logged by hand or timed counts; a row an undo emptied does not. */
export function latestPracticeByChart(storage: StorageLike | null | undefined): Map<string, { day: string; lastAt: number }> {
  const out = new Map<string, { day: string; lastAt: number }>();
  for (const r of listPracticeDays(storage)) {
    if (emptyPracticeDay(r)) continue;
    const prev = out.get(r.chartId);
    if (!prev || r.day > prev.day || (r.day === prev.day && r.lastAt > prev.lastAt)) out.set(r.chartId, { day: r.day, lastAt: r.lastAt });
  }
  return out;
}

const stripKeys = ({ chartId: _c, day: _d, deviceId: _v, ...rest }: PracticeDayRecord): StoredPracticeDay => rest;

function writePracticeDay(storage: StorageLike, store: PracticeStore, record: PracticeDayRecord): void {
  const days = store[record.chartId] ?? (store[record.chartId] = {});
  const devices = days[record.day] ?? (days[record.day] = {});
  devices[record.deviceId] = stripKeys(record);
  writeJson(storage, PRACTICE_KEY, store);
}

/**
 * Adds one completed pass to this device's row for the chart and the day the
 * pass ended on, creating the row. Only this device's row is ever written
 * here; rows other devices contributed to the same day are left as they are.
 * The tempo range widens to take the pass's tempo in, the last tempo becomes
 * this one, and the row is stamped with `now()`. Seconds are kept whole. A
 * pass that was cut short never reaches here: the chart screen only reports
 * passes the loop played through to the end. Notifies subscribers with kind
 * "practice", naming the row. Never throws.
 */
/** Whether the pass was kept. False on a device that is full or has no storage, so a screen can say so rather than let practice vanish in silence. */
export function recordPass(storage: StorageLike | null | undefined, chartId: string, pass: CompletedPass, now: Clock = Date.now): boolean {
  if (!storage || !chartId || !isNum(pass.seconds) || !isNum(pass.bpm) || !isTimestamp(pass.at)) return false;
  try {
    const day = localDay(pass.at);
    const device = deviceId(storage);
    const bpm = clampBpm(pass.bpm);
    const seconds = Math.max(0, Math.round(pass.seconds));
    const store = readPracticeStore(storage);
    const prev = localPracticeDay(chartId, day, device, store[chartId]?.[day]?.[device]);
    const next: PracticeDayRecord = prev
      ? { ...prev, passes: Math.min(prev.passes + 1, MAX_DAY_PASSES), seconds: Math.min(prev.seconds + seconds, MAX_DAY_SECONDS), bpmLow: minBpm(prev.bpmLow, bpm), bpmHigh: maxBpm(prev.bpmHigh, bpm), bpmLast: bpm, lastAt: pass.at, updatedAt: now() }
      : { chartId, day, deviceId: device, passes: 1, seconds, bpmLow: bpm, bpmHigh: bpm, bpmLast: bpm, logged: false, lastAt: pass.at, updatedAt: now() };
    writePracticeDay(storage, store, next);
    notifySettings({ kind: "practice", chartId, day, deviceId: device, source: "local" });
    return true;
  } catch {
    /* quota exceeded, disabled storage: the pass is not remembered, and the caller is told */
    return false;
  }
}

/**
 * Changes this device's row for one chart and day with `change`, creating an
 * empty row (no passes, no seconds, no tempo, not logged, last touched `at`)
 * for it to work on when there is none, stamping the result with `now()` and telling
 * subscribers. Returns false when nothing changed or the row could not be
 * written; never throws. The tap and the timer both come through here.
 */
function touchPracticeDay(storage: StorageLike | null | undefined, chartId: string, day: string, at: number, now: Clock, change: (prev: PracticeDayRecord) => PracticeDayRecord | null): boolean {
  if (!storage || !chartId || !isDay(day)) return false;
  try {
    const device = deviceId(storage);
    const store = readPracticeStore(storage);
    const prev = localPracticeDay(chartId, day, device, store[chartId]?.[day]?.[device])
      ?? { chartId, day, deviceId: device, passes: 0, seconds: 0, bpmLow: null, bpmHigh: null, bpmLast: null, logged: false, lastAt: at, updatedAt: at };
    const changed = change(prev);
    if (!changed) return false;
    writePracticeDay(storage, store, { ...changed, updatedAt: now() });
    notifySettings({ kind: "practice", chartId, day, deviceId: device, source: "local" });
    return true;
  } catch {
    return false;
  }
}

/**
 * I practiced this today (M3-19): marks this device's row for the chart on
 * the day `at` falls on as logged by hand. A claim, not a measurement: no
 * pass, no seconds and no tempo are written, so the line for the day reads
 * "logged by hand" until something plays or the timer runs. Logging a day
 * that is already logged changes nothing. On a day with no pass yet, `lastAt`
 * moves to the tap, so the library's Practicing list surfaces the chart; a
 * pass's time is never moved by a tap, because `lastAt` is also how the last
 * tempo is picked across devices.
 */
export function logPracticeDay(storage: StorageLike | null | undefined, chartId: string, at: number, now: Clock = Date.now): boolean {
  if (!isTimestamp(at)) return false;
  return touchPracticeDay(storage, chartId, localDay(at), at, now, (prev) => (prev.logged ? null : { ...prev, logged: true, lastAt: touchedAt(prev, at) }));
}

/** When a row without a pass was last touched moves with the tap or the timer; a row with a pass keeps its last pass's time. */
const touchedAt = (prev: PracticeDayRecord, at: number): number => (prev.passes > 0 ? prev.lastAt : Math.max(prev.lastAt, at));

/** Takes the mark off this device's row for the chart and day. The passes and seconds on the row stay; a row left saying nothing is skipped by the screens. */
export function unlogPracticeDay(storage: StorageLike | null | undefined, chartId: string, day: string, now: Clock = Date.now): boolean {
  return touchPracticeDay(storage, chartId, day, now(), now, (prev) => (prev.logged ? { ...prev, logged: false } : null));
}

/**
 * The practice timer's minutes (M3-49): adds whole seconds to this device's
 * row for the chart on the day `at` falls on, with no pass and no tempo. The
 * timer is a clock, and the dial shows the tempo the drummer set rather than
 * the one they played at, so the day's range is left to the passes.
 */
export function addPracticeSeconds(storage: StorageLike | null | undefined, chartId: string, seconds: number, at: number, now: Clock = Date.now): boolean {
  if (!isNum(seconds) || !isTimestamp(at)) return false;
  const whole = Math.max(0, Math.round(seconds));
  if (whole === 0) return false;
  // A row never grows past the day's 86400 seconds, which is also the table's bound.
  return touchPracticeDay(storage, chartId, localDay(at), at, now, (prev) => {
    const next = Math.min(prev.seconds + whole, MAX_DAY_SECONDS);
    return next === prev.seconds ? null : { ...prev, seconds: next, lastAt: touchedAt(prev, at) };
  });
}

/**
 * Takes seconds back off this device's row for the chart on the day `at`
 * falls on: the undo for a timer that stopped itself. Never below zero, and
 * a row left saying nothing is skipped by the screens like any other.
 */
export function removePracticeSeconds(storage: StorageLike | null | undefined, chartId: string, seconds: number, at: number, now: Clock = Date.now): boolean {
  if (!isNum(seconds) || !isTimestamp(at)) return false;
  const whole = Math.max(0, Math.round(seconds));
  if (whole === 0) return false;
  return touchPracticeDay(storage, chartId, localDay(at), at, now, (prev) => {
    const next = Math.max(0, prev.seconds - whole);
    return next === prev.seconds ? null : { ...prev, seconds: next };
  });
}

/**
 * Stores a practice row that arrived from the account. A row of a device this
 * device never saw for that day is stored as it came, beside this device's
 * own; a copy of a row already held (the same device id) is merged in by
 * `mergePracticeDays`, so seeing the same row twice never inflates it.
 * Unlike the other records there is no latest-write-wins here: both sides
 * always end up holding the union. Notifies with source "remote" when the
 * stored content changed. Returns whether storage changed.
 */
export function applyRemotePracticeDay(storage: StorageLike | null | undefined, record: PracticeDayRecord, options: ApplyOptions = {}): boolean {
  if (!storage) return false;
  const remote = validateRemotePracticeDay(record);
  if (!remote) return false;
  try {
    const store = readPracticeStore(storage);
    const prev = localPracticeDay(remote.chartId, remote.day, remote.deviceId, store[remote.chartId]?.[remote.day]?.[remote.deviceId]);
    const next = prev ? mergePracticeDays(prev, remote) : remote;
    if (prev && samePracticeContent(prev, next) && prev.updatedAt === next.updatedAt) return false;
    writePracticeDay(storage, store, next);
    if (!prev || !samePracticeContent(prev, next)) notifySettings({ kind: "practice", chartId: remote.chartId, day: remote.day, deviceId: remote.deviceId, source: options.source ?? "remote" });
    return true;
  } catch {
    return false;
  }
}

/**
 * Removes every account-synced record from this device: chart settings,
 * preferences, the last chart, favourites and practice history. The device
 * record (labels, play side, keep awake, the device id and the remembered
 * account) stays. Used when a different account signs in on a device and
 * chooses to start fresh. Notifies with source "remote" for every record
 * removed, so an open screen re-reads and the sync queue sends nothing.
 * Never throws.
 */
export function clearAccountData(storage: StorageLike | null | undefined): void {
  if (!storage) return;
  try {
    const charts = Object.keys(readStore(storage));
    const favourites = Object.keys(readFavouriteStore(storage));
    const practice = listPracticeDays(storage);
    const hadPrefs = readPrefs(storage) !== null;
    const hadLast = readLastChart(storage) !== null;
    for (const key of [STORAGE_KEY, PREFS_KEY, LAST_CHART_KEY, FAVOURITES_KEY, PRACTICE_KEY]) storage.removeItem(key);
    if (hadPrefs) notifySettings({ kind: "global", source: "remote" });
    if (hadLast) notifySettings({ kind: "lastChart", source: "remote" });
    for (const chartId of charts) if (chartId) notifySettings({ kind: "chart", chartId, source: "remote" });
    for (const chartId of favourites) if (chartId) notifySettings({ kind: "favourite", chartId, source: "remote" });
    for (const r of practice) notifySettings({ kind: "practice", chartId: r.chartId, day: r.day, deviceId: r.deviceId, source: "remote" });
  } catch {
    /* disabled storage: nothing to clear */
  }
}
