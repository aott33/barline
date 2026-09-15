import type { Chart } from "@barline/chart-schema";
import { notifySettings, type ApplyOptions, type Clock, type StorageLike } from "./settings";
import type { PrivateChartRecord } from "./sync/backend";
import { samePrivateChartContent, validatePrivateChartRecord } from "./sync/records";

/**
 * My charts: the charts a drummer writes, kept on this device in
 * `barline.charts.v1` as `{ [id]: record }`. One record per chart, the same
 * `PrivateChartRecord` the sync layer moves, so a row from the account and a
 * row read back from here go through one validator
 * (`validatePrivateChartRecord`: the shape, and the document through the
 * engraver's nine rules). Anything that fails is dropped on read, never
 * shown and never pushed.
 *
 * The store follows the pattern of the other stores in settings.ts: written
 * whole, validated on read, stamped with `updatedAt` only when the content
 * changes, and every write announced through `subscribeSettings` (kind
 * "chart_doc", naming the id) so open screens re-read and, signed in, the
 * sync queue sends it.
 *
 * Deletion is soft, as it is in the database: `deletedAt` is set, the row
 * stays, and lists hide it. That way the deletion syncs like any other write
 * and a device that missed it cannot bring the chart back by pushing an
 * older copy.
 *
 * Everything here works signed out. Sync is the controller's business; this
 * module never touches the network.
 */

export const MY_CHARTS_KEY = "barline.charts.v1";

/**
 * The most charts one device keeps, the same cap the `charts` table puts on
 * an account (migration 0004). A soft-deleted chart keeps its slot here as
 * it does there, so the two agree on when an account is full.
 */
export const MY_CHARTS_CAP = 200;

/** The stored entry: a record without its id, which is the key. */
type StoredChart = { title?: unknown; chart?: unknown; rightsSource?: unknown; updatedAt?: unknown; deletedAt?: unknown };
type MyChartStore = Record<string, StoredChart>;

function readStore(storage: StorageLike | null | undefined): MyChartStore {
  if (!storage) return {};
  try {
    const raw = storage.getItem(MY_CHARTS_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as MyChartStore) : {};
  } catch {
    return {};
  }
}

function writeStore(storage: StorageLike, store: MyChartStore): void {
  storage.setItem(MY_CHARTS_KEY, JSON.stringify(store));
}

/** The stored entry as a record, or null when it is missing or fails validation. */
function localChart(id: string, entry: unknown): PrivateChartRecord | null {
  if (!id || !entry || typeof entry !== "object" || Array.isArray(entry)) return null;
  return validatePrivateChartRecord({ ...(entry as StoredChart), id });
}

const stripId = ({ id: _id, ...rest }: PrivateChartRecord): StoredChart => rest;

/** Every chart on this device, deleted ones included, as the sync queue would push them. Storage order. */
export function listMyChartRecords(storage: StorageLike | null | undefined): PrivateChartRecord[] {
  const out: PrivateChartRecord[] = [];
  for (const [id, entry] of Object.entries(readStore(storage))) {
    const record = localChart(id, entry);
    if (record) out.push(record);
  }
  return out;
}

/**
 * How many entries on this device are not readable as charts (M3-36). A chart
 * that stops validating, after a rule change or a hand-edited data file, used
 * to vanish from every list with nothing said; the entry stays in storage
 * untouched and the account's copy survives, so this is a message rather than
 * a data problem, and the message needs the number.
 */
export function countUnreadableCharts(storage: StorageLike | null | undefined): number {
  let n = 0;
  for (const [id, entry] of Object.entries(readStore(storage))) if (!localChart(id, entry)) n++;
  return n;
}

/** The charts to show: the ones not deleted, most recently written first. */
export function listMyCharts(storage: StorageLike | null | undefined): PrivateChartRecord[] {
  return listMyChartRecords(storage)
    .filter((r) => r.deletedAt === null)
    .sort((a, b) => b.updatedAt - a.updatedAt || a.title.localeCompare(b.title));
}

/** One chart to show, or null when there is none by that id or it was deleted. */
export function readMyChart(storage: StorageLike | null | undefined, id: string): PrivateChartRecord | null {
  const record = readMyChartRecord(storage, id);
  return record && record.deletedAt === null ? record : null;
}

/** One chart's record as the queue would push it, deleted or not; null when there is none. */
export function readMyChartRecord(storage: StorageLike | null | undefined, id: string): PrivateChartRecord | null {
  return localChart(id, readStore(storage)[id]);
}

/** How many charts this device holds against the cap, deleted ones included, as the account counts them. */
export function countMyCharts(storage: StorageLike | null | undefined): number {
  return Object.keys(readStore(storage)).length;
}

/** What a chart looks like on the way in: the id, the title and the document; `rightsSource` is "original" unless the chart came from an import. */
export interface MyChartInput {
  id: string;
  title: string;
  chart: Chart;
  rightsSource?: PrivateChartRecord["rightsSource"];
}

/**
 * What a save came to. "unchanged" means the record already said this, so
 * nothing was written and no stamp moved; "invalid" means the document does
 * not pass the nine rules and was refused before storage; "full" means this
 * device already holds `MY_CHARTS_CAP` charts, as the account would.
 */
export type SaveResult = "saved" | "unchanged" | "invalid" | "full" | "no_room" | "no_storage";

/**
 * Writes one chart, keeping the others. The record is stamped with `now()`
 * only when its content changed, so re-saving what was loaded never makes an
 * old chart look new and never queues a push. Saving a chart that was
 * deleted brings it back, with a fresh stamp, which is what latest write
 * wins means for a deletion. Notifies with source "local" when something
 * changed. Never throws.
 */
export function saveMyChart(storage: StorageLike | null | undefined, input: MyChartInput, now: Clock = Date.now): SaveResult {
  if (!storage) return "no_storage";
  try {
    const store = readStore(storage);
    const prev = localChart(input.id, store[input.id]);
    if (!prev && !(input.id in store) && Object.keys(store).length >= MY_CHARTS_CAP) return "full";
    const candidate = {
      id: input.id,
      title: input.title,
      chart: input.chart,
      rightsSource: input.rightsSource ?? prev?.rightsSource ?? "original",
      updatedAt: prev?.updatedAt ?? now(),
      deletedAt: null,
    };
    const next = validatePrivateChartRecord(candidate);
    if (!next) return "invalid";
    if (prev && samePrivateChartContent(prev, next)) return "unchanged";
    store[input.id] = stripId({ ...next, updatedAt: now() });
    // The write gets its own catch. Everything above it reads, and the whole store is
    // re-serialised here, so this is the throw that means the device is out of room
    // rather than the browser refusing storage outright. They need different words.
    try {
      writeStore(storage, store);
    } catch {
      return "no_room";
    }
    notifySettings({ kind: "chart_doc", id: input.id, source: "local" });
    return "saved";
  } catch {
    // Quota exceeded or disabled storage: the chart simply does not persist.
    return "no_storage";
  }
}

/** What a drummer can say a chart of theirs is (M3-9.3): the four kinds a teacher writes, never an etude or a song, and never a level. */
export type OwnKind = "groove" | "fill" | "exercise" | "rudiment";
export const OWN_KINDS: readonly OwnKind[] = ["groove", "fill", "rudiment", "exercise"];

/**
 * Sets the two tags the notation cannot say on a chart of your own: what it
 * is and what music it belongs to (M3-9.3). Everything else on the record and
 * in its tags (the limbs written on save) is kept; a kind of null or an empty
 * genre list takes that tag off. The ordinary save does the writing, so the
 * change is stamped, validated and, signed in, sent like any edit.
 */
export function tagMyChart(storage: StorageLike | null | undefined, id: string, tags: { kind?: OwnKind | null; genre?: readonly string[] }, now: Clock = Date.now): SaveResult {
  const record = readMyChartRecord(storage, id);
  if (!record || record.deletedAt !== null) return "invalid";
  const { kind: oldKind, genre: oldGenre, ...rest } = record.chart.tags ?? {};
  const next: NonNullable<Chart["tags"]> = { ...rest };
  const kind = tags.kind === undefined ? oldKind : tags.kind;
  const genre = tags.genre === undefined ? oldGenre : [...tags.genre];
  if (kind) next.kind = kind;
  if (genre && genre.length) next.genre = genre;
  const { tags: _old, ...bare } = record.chart;
  const chart: Chart = Object.keys(next).length ? { ...bare, tags: next } : bare;
  return saveMyChart(storage, { id, title: record.title, chart, rightsSource: record.rightsSource }, now);
}

/**
 * Deletes one chart the soft way: `deletedAt` is set and the row stays, so
 * the deletion travels to the account like any other write and lists hide
 * it. Returns whether anything changed. Never throws.
 */
export function deleteMyChart(storage: StorageLike | null | undefined, id: string, now: Clock = Date.now): boolean {
  if (!storage || !id) return false;
  try {
    const store = readStore(storage);
    const prev = localChart(id, store[id]);
    if (!prev || prev.deletedAt !== null) return false;
    const at = now();
    store[id] = stripId({ ...prev, updatedAt: at, deletedAt: at });
    writeStore(storage, store);
    notifySettings({ kind: "chart_doc", id, source: "local" });
    return true;
  } catch {
    return false;
  }
}

/**
 * Writes a chart that arrived from the account, when it is newer than the
 * stored one. On an equal stamp the remote copy wins the tie, but a copy
 * that says the same thing is left alone so nothing is notified for nothing.
 * A deletion is a write like any other, so a delete stamped later than an
 * edit here wins and an edit stamped later than a delete brings the chart
 * back. The record is validated again here: the caller may hold it from
 * before. The cap is not applied to a remote row; the account already keeps
 * it. Notifies with source "remote" unless told otherwise. Returns whether
 * storage changed.
 */
export function applyRemoteChart(storage: StorageLike | null | undefined, record: PrivateChartRecord, options: ApplyOptions = {}): boolean {
  if (!storage) return false;
  const next = validatePrivateChartRecord(record);
  if (!next) return false;
  try {
    const store = readStore(storage);
    const prev = localChart(next.id, store[next.id]);
    const prevStamp = prev ? prev.updatedAt : -1;
    const sameContent = !!prev && samePrivateChartContent(prev, next);
    if (!options.force && next.updatedAt < prevStamp) return false;
    if (next.updatedAt === prevStamp && sameContent) return false;
    store[next.id] = stripId(next);
    writeStore(storage, store);
    if (!sameContent) notifySettings({ kind: "chart_doc", id: next.id, source: options.source ?? "remote" });
    return true;
  } catch {
    return false;
  }
}

/**
 * Removes every chart from this device, as `clearAccountData` removes the
 * other account-synced stores: for a shared kit, or when another account
 * signs in and starts fresh. Notifies with source "remote" for each one, so
 * open screens re-read and nothing is queued. Never throws.
 */
export function clearMyCharts(storage: StorageLike | null | undefined): void {
  if (!storage) return;
  try {
    const ids = Object.keys(readStore(storage));
    storage.removeItem(MY_CHARTS_KEY);
    for (const id of ids) if (id) notifySettings({ kind: "chart_doc", id, source: "remote" });
  } catch {
    /* disabled storage: nothing to clear */
  }
}

// A new chart.

/** The title a new chart starts with. The editor (M3-4) is where it gets a name of its own. */
export const NEW_CHART_TITLE = "New chart";

/** Month names in one fixed table, not `Intl`, so a default name reads the same in every locale and the tests are exact. */
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "New chart", "New chart, 7 Sep" and "New chart, 7 Sep (2)": the names the app gives, as opposed to a name a person typed. */
const AUTO_TITLE = /^New chart(, \d{1,2} [A-Z][a-z]{2}( \(\d+\))?)?$/;

/** True when this title is one the app chose. What the editor uses to decide whether a chart still wants a name. */
export function isAutoTitle(title: string): boolean {
  return AUTO_TITLE.test(title.trim());
}

/**
 * The name a chart is given when nobody has named it: "New chart, 7 Sep", and
 * "New chart, 7 Sep (2)" when that day already has one. Three charts from one
 * lesson are then three different rows in the library whether or not the
 * drummer ever names them, which is the whole of the complaint behind M3-13.
 *
 * Soft-deleted rows are counted, so a name cannot collide with a deletion that
 * is still travelling to the account. `exceptId` leaves a chart's own name
 * alone, so re-saving a chart a week later never renames it.
 */
export function untitledName(storage: StorageLike | null | undefined, now: Clock = Date.now, exceptId?: string): string {
  const d = new Date(now());
  const base = `${NEW_CHART_TITLE}, ${d.getDate()} ${MONTHS[d.getMonth()]}`;
  const taken = new Set<string>();
  if (storage) {
    try {
      for (const [id, row] of Object.entries(readStore(storage))) {
        if (id === exceptId) continue;
        const title = (row as { title?: unknown }).title;
        if (typeof title === "string") taken.add(title);
      }
    } catch {
      /* an unreadable store cannot make a name unavailable */
    }
  }
  if (!taken.has(base)) return base;
  for (let n = 2; n < 1000; n += 1) {
    const candidate = `${base} (${n})`;
    if (!taken.has(candidate)) return candidate;
  }
  return base;
}
/** The tempo a new chart starts at: the speed the teacher writes a first beat at, and the editor's default (M3-4). */
export const NEW_CHART_BPM = 80;

/** A fresh chart id: a UUID where the platform offers one, otherwise a UUID-shaped random string, because the column is a uuid. */
export function newChartId(): string {
  try {
    const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
    if (c && typeof c.randomUUID === "function") return c.randomUUID();
  } catch {
    /* no crypto: fall through */
  }
  const hex = (n: number) => Array.from({ length: n }, () => Math.floor(Math.random() * 16).toString(16)).join("");
  return `${hex(8)}-${hex(4)}-4${hex(3)}-${"89ab"[Math.floor(Math.random() * 4)]}${hex(3)}-${hex(12)}`;
}

/**
 * The starting point a new chart opens on until the editor lands: one bar of
 * 4/4 with hi-hat eighths, single voice, stems up, which is what a beginner's
 * first bar looks like and what the editor's grid will read back.
 */
export function newChartDocument(id: string, title: string = NEW_CHART_TITLE): Chart {
  return {
    schemaVersion: "1.0",
    id,
    title,
    tempo: { bpm: NEW_CHART_BPM },
    timeSignature: { num: 4, den: 4 },
    rights: { source: "original", status: "private" },
    bars: [{ voices: [{ stem: "up", events: Array.from({ length: 8 }, () => ({ dur: "1/8" as const, notes: [{ drum: "hihat" }] })) }] }],
  };
}

/**
 * A catalogue chart as the start of a teacher's own (M3-5). On the drum-coach's
 * ruling the copy keeps the title and every bar as written, with its labels,
 * text, simile and repeats, and the tempo and the meter, and drops what was
 * true of the original and stops being true after the first tap: the notes
 * paragraph, which opens with a rating reason and names bars by number, the
 * tags, which would give a level to a variation nobody has rated, the subtitle
 * and the author. Rights are the drummer's own private chart. Key order is
 * kept so the copy reads like the chart it came from.
 */
/** A copy of something imported is still imported, so it can never be published as the drummer's own; everything else is theirs. */
const copiedSource = (source: Chart): "original" | "imported" => (source.rights?.source === "imported" ? "imported" : "original");

const NOT_COPIED = new Set(["author", "subtitle", "notes", "tags", "x", "createdAt", "updatedAt"]);
/**
 * A duplicate of the drummer's own chart (M3-126) keeps everything the copy
 * of a catalogue chart drops: the notes are the teacher's own line, the tags
 * are theirs or worked out from the notes, and nothing was rated by anyone
 * else. Only the stamps go, since the copy is a new chart from now.
 */
const NOT_DUPLICATED = new Set(["createdAt", "updatedAt"]);

export function copyChartDocument(source: Chart, id: string, keep: "catalogue" | "own" = "catalogue"): Chart {
  const dropped = keep === "own" ? NOT_DUPLICATED : NOT_COPIED;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(source)) {
    if (dropped.has(key)) continue;
    out[key] = key === "id" ? id : key === "rights" ? { source: copiedSource(source), status: "private" } : JSON.parse(JSON.stringify(value));
  }
  if (!("rights" in out)) out.rights = { source: copiedSource(source), status: "private" };
  return out as unknown as Chart;
}

/** Charts copied this session and not yet opened: the editor takes the flag once, to say where the chart came from and ask for a name. */
const justCopied = new Set<string>();
export const takeCopied = (id: string): boolean => justCopied.delete(id);

/**
 * Copies a chart into My charts and saves it: a catalogue chart as the start
 * of the drummer's own, or one of their own duplicated to change one thing
 * (M3-126, `keep: "own"`). The record when it saved, and otherwise the save's
 * own answer so the screen can say which. A duplicate counts toward the cap
 * like any chart, and a copy that cannot be kept is never made.
 */
export function copyMyChart(storage: StorageLike | null | undefined, source: Chart, now: Clock = Date.now, makeId: () => string = newChartId, keep: "catalogue" | "own" = "catalogue"): { result: SaveResult; record: PrivateChartRecord | null } {
  const id = makeId();
  const chart = copyChartDocument(source, id, keep);
  const result = saveMyChart(storage, { id, title: chart.title, chart, rightsSource: copiedSource(source) }, now);
  if (result !== "saved") return { result, record: null };
  justCopied.add(id);
  return { result, record: readMyChartRecord(storage, id) };
}

/** Duplicates one of the drummer's own charts (M3-126): the same move as copyMyChart with everything on the chart kept. */
export const duplicateMyChart = (storage: StorageLike | null | undefined, source: Chart, now: Clock = Date.now, makeId: () => string = newChartId) =>
  copyMyChart(storage, source, now, makeId, "own");

/**
 * Makes a new chart and saves it. Returns the record, or null when the
 * device is full or has no storage; the library says which. The id is
 * client-generated, as the table expects.
 */
export function createMyChart(storage: StorageLike | null | undefined, now: Clock = Date.now, makeId: () => string = newChartId): PrivateChartRecord | null {
  const id = makeId();
  // Named at creation rather than at a first save, so a chart is distinct in the
  // library from the moment New chart is tapped, including one nobody ever keeps.
  const chart = newChartDocument(id, untitledName(storage, now));
  const result = saveMyChart(storage, { id, title: chart.title, chart, rightsSource: "original" }, now);
  return result === "saved" ? readMyChartRecord(storage, id) : null;
}
