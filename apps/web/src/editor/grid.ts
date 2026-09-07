import type { Articulation, Bar, Chart, Duration, Event, Note, TimeSignature, Voice } from "@barline/chart-schema";
import { isTuplet } from "@barline/chart-schema";
import { F, Frac, KEY, barContexts, barLength, beatGroups, placeVoice } from "barline-engrave";

/**
 * The editor's grid model: the pure half of the chart editor.
 *
 * A grid is what a teacher taps on. A chart is what the engraver reads. This
 * module is the only place the two meet, and it holds no React and no
 * storage, so the rule below can be read and tested on its own.
 *
 * Time is exact throughout. Every position and length here is a `Frac` from
 * the engraver, a fraction of a whole note; nothing in this file is a float.
 *
 * The grid to chart rule (the notation expert's answer, implemented exactly):
 *
 * - Take the bar's onsets as exact rationals. A note runs to the next onset,
 *   but never past the end of its own beat, and never past the next half-beat
 *   boundary unless it starts on the beat or on the half beat.
 * - So on a sixteenth grid, from the beat you may write 1/16, 1/8, a dotted
 *   1/8 or 1/4; from the "e" or the "a" only 1/16; from the "+" only 1/16 or
 *   1/8. A hit on the beat followed by a hit on the "a" is a dotted eighth. A
 *   hit on the "e" followed by nothing until beat 2 is a sixteenth plus an
 *   eighth rest, not a dotted eighth.
 * - Each remaining stretch is filled with the fewest rests obeying the same
 *   boundaries, largest first, left to right: an empty beat is one quarter
 *   rest, never a half rest joining two beats; a wholly empty bar is a single
 *   whole rest.
 * - On an eighth grid the same rule yields eighths, quarters and eighth or
 *   quarter rests only.
 *
 * A chart read in comes back out unchanged (`gridFromChart` then
 * `chartFromGrid` is the identity) for everything the editor can hold, which
 * `roundTrip` checks and the tests pin to the fixtures. Bar fields the editor
 * has no control for (text, simile, repeats, the dynamic, an ending) travel
 * in `extra` and are written back untouched.
 */

// ---- Shape ---------------------------------------------------------------

/** How finely a bar is divided. Per bar, as the owner decided (D1). */
export type Resolution = "1/8" | "1/16";

/** A row of the grid: a drum id. */
export type RowId = string;

/** One cell: whether the row is struck on that slot, the marks on it, and which hand played it. */
export interface GridCell {
  on: boolean;
  /** Marks kept in the order the chart wrote them, so a chart comes back the way it went in. */
  art: Articulation[];
  /**
   * The hand, written under the staff. Absent on most notes, because most
   * charts do not say. It is the whole point of a rudiment sheet though: five
   * of the catalogue's charts are pad and paradiddle exercises that the editor
   * refused outright until it could hold this.
   */
  sticking?: Sticking;
}

/** Which hand, in the chart format's own words. */
export type Sticking = "R" | "L";
/** Offered on every row, because a foot pattern is written with the hands on a pad chart too, and R and L never sit together. */
export const STICKING: Sticking[] = ["R", "L"];

/** A cell copied whole. Every field, so adding one to `GridCell` can never leak out of a copy that forgot it. */
const copyCell = (c: GridCell): GridCell => ({ on: c.on, art: [...c.art], ...(c.sticking ? { sticking: c.sticking } : {}) });

/** Bar fields the editor does not offer, carried through a round trip untouched. */
export type BarExtra = Omit<Bar, "voices" | "section">;

export interface GridBar {
  resolution: Resolution;
  /** The bar's label, which is the chart format's `bar.section`, for example "Beat 1". */
  label?: string;
  /** Per row, one cell per slot. Every row of the grid has an array of the bar's own length. */
  cells: Record<RowId, GridCell[]>;
  extra?: BarExtra;
  /**
   * Where a slot's notes were written in an order other than staff order,
   * that order, by slot. Charts differ on this (one catalogue chart writes
   * the kick before the snare), and a round trip may not quietly reorder a
   * chart's notes. A slot the drummer edits goes back to staff order.
   */
  order?: Record<number, RowId[]>;
}

/** Rows top to bottom, and the bars. */
export interface Grid {
  rows: RowId[];
  bars: GridBar[];
}

/** Everything in a chart that is not its bars: the title, the tempo, the meter, the rights. */
export type GridMeta = Omit<Chart, "bars">;

/** Why a chart cannot be opened in the editor. */
export type RefusalReason = "bars" | "voices" | "stem" | "tuplet" | "tie" | "tremolo" | "sticking" | "articulation" | "meter" | "resolution";

/** The one line a drummer sees when a chart is outside the editor's subset. */
export const EDITOR_REFUSAL = "This chart uses notation the editor cannot edit yet";

export interface GridRefusal {
  ok: false;
  reason: RefusalReason;
  /** The refusal line, naming the reason where naming it is cheap. */
  message: string;
  /** Which bar the reason was found in, where it was found in one. */
  bar?: number;
}

export type GridResult = { ok: true; grid: Grid; meta: GridMeta } | GridRefusal;

// ---- The rows the teacher asked for --------------------------------------

/** The hi-hat row shows one of these two: a beginner plays hats or ride, never both. */
export const HAT_ROWS = ["hihat", "ride"] as const;
export type HatRow = (typeof HAT_ROWS)[number];

/**
 * The six rows a beginner needs, top to bottom in staff order. Six fit
 * portrait at the minimum cell height; the hi-hat row swaps to the ride.
 */
export const EDITOR_ROWS: RowId[] = ["crash", "hihat", "tom1", "snare", "floor", "kick"];

/** The marks the editor keeps: three are in the palette, the rest are preserved where a chart already carries them. */
export const KEPT_ART: Articulation[] = ["accent", "ghost", "flam", "crossStick", "open", "closed"];
/**
 * The palette: what a long press offers, filtered by row. Ghost, flam and
 * cross-stick were already kept on the way in and out, so a chart that had them
 * came back with them; what was missing was any way for a teacher to write one,
 * which is most of month two.
 *
 * Rows are constrained by what the notation means rather than by taste. Open and
 * closed belong to a cymbal. Cross-stick is an x head on the snare line, so it
 * is the snare and nothing else. Ghost and flam are for drums: a ghosted or
 * flammed cymbal is not something a teacher writes for a beginner.
 */
export const PALETTE_ART: Articulation[] = ["accent", "ghost", "flam", "crossStick", "open", "closed"];
const HAT_ONLY_ART: Articulation[] = ["open", "closed"];
const DRUM_ONLY_ART: Articulation[] = ["ghost", "flam"];
const SNARE_ONLY_ART: Articulation[] = ["crossStick"];

/** Marks that cannot both sit on one note. */
const EXCLUSIVE: Articulation[][] = [["accent", "ghost"], ["open", "closed"]];

const ROW_LABEL: Record<string, string> = { crash: "Crash", hihat: "Hi-hat", ride: "Ride", tom1: "High tom", snare: "Snare", floor: "Floor tom", kick: "Kick", hhfoot: "Hi-hat foot" };

/** The name of a row, for the label beside it and for the accessible name of every cell in it. */
export const rowLabel = (row: RowId): string => ROW_LABEL[row] ?? KEY[row]?.label ?? row;

/** Whether a row takes the open and closed marks: the cymbals do, the drums do not. */
export const isCymbalRow = (row: RowId): boolean => (KEY[row]?.notehead ?? "normal") === "x";

/** The marks the long press offers for a row, which is the palette minus whatever that row cannot mean. */
export const paletteFor = (row: RowId): Articulation[] =>
  PALETTE_ART.filter((a) => {
    if (HAT_ONLY_ART.includes(a)) return isCymbalRow(row);
    if (SNARE_ONLY_ART.includes(a)) return row === "snare";
    if (DRUM_ONLY_ART.includes(a)) return !isCymbalRow(row);
    return true;
  });

const staffPosition = (row: RowId, meta?: { kit?: Chart["kit"] }): number => meta?.kit?.[row]?.staffPosition ?? KEY[row]?.staffPosition ?? 1.5;

/** Rows top to bottom: the staff order the notation is drawn in. */
function inStaffOrder(rows: Iterable<RowId>, meta?: { kit?: Chart["kit"] }): RowId[] {
  const seen = Array.from(new Set(rows));
  return seen.sort((a, b) => staffPosition(a, meta) - staffPosition(b, meta) || a.localeCompare(b));
}

// ---- Written values ------------------------------------------------------

/** The written values the rule can produce, longest first. A dotted value is one note, which is what "fewest rests" asks for. */
const WRITTEN: { len: Frac; dur: Duration; dots: number }[] = [
  { len: F(1, 1), dur: "1/1", dots: 0 },
  { len: F(3, 4), dur: "1/2", dots: 1 },
  { len: F(1, 2), dur: "1/2", dots: 0 },
  { len: F(3, 8), dur: "1/4", dots: 1 },
  { len: F(1, 4), dur: "1/4", dots: 0 },
  { len: F(3, 16), dur: "1/8", dots: 1 },
  { len: F(1, 8), dur: "1/8", dots: 0 },
  { len: F(3, 32), dur: "1/16", dots: 1 },
  { len: F(1, 16), dur: "1/16", dots: 0 },
];

const exactWritten = (len: Frac) => WRITTEN.find((w) => w.len.eq(len));
const largestWithin = (len: Frac) => WRITTEN.find((w) => w.len.lte(len));

/** An event with the written value, without the trailing `dots: 0` a chart would not carry. */
const written = (w: { dur: Duration; dots: number }): { dur: Duration; dots?: number } => (w.dots ? { dur: w.dur, dots: w.dots } : { dur: w.dur });

// ---- The boundary rule ---------------------------------------------------

const SIXTEENTH = F(1, 16);
const EIGHTH = F(1, 8);

/** The unit one slot of a bar is worth. */
export const slotLength = (resolution: Resolution): Frac => (resolution === "1/8" ? EIGHTH : SIXTEENTH);

/** How many slots a bar of this meter holds at this resolution. */
export const slotCount = (ts: TimeSignature, resolution: Resolution): number => barLength(ts).div(slotLength(resolution)).toNumber();

/**
 * How far a note or rest starting at `pos` may run: never past the end of its
 * own beat, and never past the next half-beat boundary unless it starts on
 * the beat or on the half beat.
 */
function limitFrom(ts: TimeSignature, pos: Frac): Frac {
  const group = beatGroups(ts).find((g) => pos.gte(g.start) && pos.lt(g.end));
  if (!group) return barLength(ts);
  const half = group.start.add(group.end.sub(group.start).div(2));
  if (pos.eq(group.start) || pos.eq(half)) return group.end;
  return pos.lt(half) ? half : group.end;
}

// ---- Chart to grid -------------------------------------------------------

const refuse = (reason: RefusalReason, why: string, bar?: number): GridRefusal => ({ ok: false, reason, message: `${EDITOR_REFUSAL}: ${why}.`, ...(bar === undefined ? {} : { bar }) });

const BAR_EXTRA_KEYS = ["timeSignature", "tempo", "text", "dynamic", "repeatStart", "repeatEnd", "ending", "simile"] as const;

function barExtra(bar: Bar): BarExtra | undefined {
  const out: Record<string, unknown> = {};
  for (const key of BAR_EXTRA_KEYS) if (bar[key] !== undefined) out[key] = bar[key];
  return Object.keys(out).length ? (out as BarExtra) : undefined;
}

/**
 * Reads a chart into a grid, or says why it cannot. Refuses two voices,
 * tuplets, sticking, tremolo, ties and any mark outside the kept set, plus a
 * meter the first cut does not write and anything finer than sixteenths.
 */
export function gridFromChart(chart: Chart): GridResult {
  if (!chart.bars.length) return refuse("bars", "it has no bars");
  const ctx = barContexts(chart);
  const used = new Set<RowId>();
  const read: { ts: TimeSignature; resolution: Resolution; placed: ReturnType<typeof placeVoice>; bar: Bar }[] = [];

  for (const [index, bar] of chart.bars.entries()) {
    const ts = ctx[index]!.ts;
    if (ts.num !== 4 || ts.den !== 4) return refuse("meter", "it is not in 4/4", index);
    if (bar.voices.length !== 1) return refuse("voices", bar.voices.length > 1 ? "it has two voices" : "a bar has no voice", index);
    const voice = bar.voices[0]!;
    if (voice.stem !== "up") return refuse("stem", "it has a stem-down voice", index);

    for (const item of voice.events) {
      if (isTuplet(item)) return refuse("tuplet", "it has triplets or another tuplet", index);
      if (item.tie) return refuse("tie", "it has tied notes", index);
      if (item.tremolo) return refuse("tremolo", "it has tremolo marks", index);
      for (const note of item.notes ?? []) {
        for (const art of note.art ?? []) if (!KEPT_ART.includes(art)) return refuse("articulation", `it uses the ${art} mark`, index);
      }
    }

    const placed = placeVoice(voice).filter((p) => !p.rest && p.notes.length > 0);
    let resolution: Resolution = "1/8";
    for (const p of placed) {
      // The slot number is the onset over the slot length; a whole number means the onset lands on the grid.
      if (p.pos.div(SIXTEENTH).d !== 1) return refuse("resolution", "its notes are finer than sixteenths", index);
      if (p.pos.div(EIGHTH).d !== 1) resolution = "1/16";
      for (const note of p.notes) used.add(note.drum);
    }
    read.push({ ts, resolution, placed, bar });
  }

  // The hi-hat row shows the ride when the chart plays a ride and no hats.
  const base = EDITOR_ROWS.map((row) => (row === "hihat" && used.has("ride") && !used.has("hihat") ? "ride" : row));
  const rows = inStaffOrder([...base, ...used], chart);

  const bars: GridBar[] = read.map(({ ts, resolution, placed }) => {
    const slots = slotCount(ts, resolution);
    const unit = slotLength(resolution);
    const cells: Record<RowId, GridCell[]> = {};
    for (const row of rows) cells[row] = Array.from({ length: slots }, () => ({ on: false, art: [] }));
    const order: Record<number, RowId[]> = {};
    for (const p of placed) {
      const slot = p.pos.div(unit).toNumber();
      for (const note of p.notes) {
        cells[note.drum]![slot] = { on: true, art: [...(note.art ?? [])], ...(note.sticking ? { sticking: note.sticking } : {}) };
      }
      const drums = p.notes.map((n) => n.drum);
      const staff = inStaffOrder(drums, chart);
      if (drums.length > 1 && drums.some((d, i) => d !== staff[i])) order[slot] = drums;
    }
    return { resolution, cells, ...(Object.keys(order).length ? { order } : {}) };
  });

  read.forEach(({ bar }, index) => {
    const grid = bars[index]!;
    if (bar.section !== undefined) grid.label = bar.section;
    const extra = barExtra(bar);
    if (extra) grid.extra = extra;
  });

  const { bars: _bars, ...meta } = chart;
  return { ok: true, grid: { rows, bars }, meta };
}

// ---- Grid to chart -------------------------------------------------------

/** The notes of one slot, in staff order unless the bar remembers another order. */
function notesAt(bar: GridBar, rows: RowId[], slot: number, meta: GridMeta): Note[] {
  const on = rows.filter((row) => bar.cells[row]?.[slot]?.on);
  const remembered = bar.order?.[slot]?.filter((row) => on.includes(row)) ?? [];
  const drums = [...remembered, ...inStaffOrder(on.filter((row) => !remembered.includes(row)), meta)];
  return drums.map((drum) => {
    const cell = bar.cells[drum]![slot]!;
    const note: Note = { drum };
    if (cell.art.length) note.art = [...cell.art];
    if (cell.sticking) note.sticking = cell.sticking;
    return note;
  });
}

/** Writes one bar's events: the notes by the rule above, then the rests that fill what is left. */
function eventsOf(bar: GridBar, rows: RowId[], ts: TimeSignature, meta: GridMeta): Event[] {
  const unit = slotLength(bar.resolution);
  const length = barLength(ts);
  const slots = slotCount(ts, bar.resolution);
  const onsets = Array.from({ length: slots }, (_, i) => i).filter((slot) => rows.some((row) => bar.cells[row]?.[slot]?.on));
  const events: Event[] = [];

  /** Fewest rests from `at` to `to`, largest first, obeying the same boundaries. */
  const rests = (at: Frac, to: Frac) => {
    let pos = at;
    while (pos.lt(to)) {
      const room = (limitFrom(ts, pos).lt(to) ? limitFrom(ts, pos) : to).sub(pos);
      const w = largestWithin(room);
      if (!w) return;
      events.push({ ...written(w), rest: true });
      pos = pos.add(w.len);
    }
  };

  // A wholly empty bar is one whole rest, centred, which is how a drummer writes silence.
  if (!onsets.length) {
    if (length.eq(F(1, 1))) events.push({ dur: "1/1", rest: true });
    else rests(Frac.zero, length);
    return events;
  }

  let cursor = Frac.zero;
  onsets.forEach((slot, i) => {
    const pos = unit.mul(slot);
    rests(cursor, pos);
    const next = i + 1 < onsets.length ? unit.mul(onsets[i + 1]!) : length;
    const limit = limitFrom(ts, pos);
    const end = next.lt(limit) ? next : limit;
    const span = end.sub(pos);
    const w = exactWritten(span) ?? largestWithin(span);
    if (!w) return;
    events.push({ ...written(w), notes: notesAt(bar, rows, slot, meta) });
    cursor = pos.add(w.len);
  });
  rests(cursor, length);
  return events;
}

/** The grid as a chart the engraver can draw and the transport can play. Every chart this makes passes `validateChart`. */
export function chartFromGrid(grid: Grid, meta: GridMeta): Chart {
  const ts = meta.timeSignature ?? { num: 4, den: 4 };
  const bars: Bar[] = grid.bars.map((bar) => {
    const barTs = bar.extra?.timeSignature ?? ts;
    const voice: Voice = { stem: "up", events: eventsOf(bar, grid.rows, barTs, meta) };
    return bar.label === undefined
      ? { ...(bar.extra ?? {}), voices: [voice] }
      : { ...(bar.extra ?? {}), section: bar.label, voices: [voice] };
  });
  return { ...meta, bars };
}

/**
 * The round-trip helper the tests use: reads a chart into a grid, writes it
 * back and says whether the two are the same document. `same` is false with
 * the rewritten chart in hand when they differ, so a failure names what moved.
 */
export function roundTrip(chart: Chart): { ok: false; refusal: GridRefusal } | { ok: true; same: boolean; chart: Chart } {
  const read = gridFromChart(chart);
  if (!read.ok) return { ok: false, refusal: read };
  const back = chartFromGrid(read.grid, read.meta);
  const plain = (c: Chart) => JSON.stringify(sortKeys(c));
  return { ok: true, same: plain(back) === plain(chart), chart: back };
}

/** A stable key order, so the round trip is compared on content and not on the order a writer happened to use. */
function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      const v = (value as Record<string, unknown>)[key];
      if (v !== undefined) out[key] = sortKeys(v);
    }
    return out;
  }
  return value;
}

// ---- Editing -------------------------------------------------------------

/** How many bars the Add bar control will go to. One to four is the normal range; the model itself has no cap. */
export const MAX_BARS = 8;

const cloneCells = (cells: Record<RowId, GridCell[]>): Record<RowId, GridCell[]> => {
  const out: Record<RowId, GridCell[]> = {};
  for (const [row, slots] of Object.entries(cells)) out[row] = slots.map(copyCell);
  return out;
};

/** A bar with a remembered note order, or without the field when nothing is remembered. */
function withOrder(bar: GridBar, order: Record<number, RowId[]>): GridBar {
  const { order: _drop, ...rest } = bar;
  return Object.keys(order).length ? { ...rest, order } : rest;
}

const mapBar = (grid: Grid, index: number, f: (bar: GridBar) => GridBar): Grid => ({ ...grid, bars: grid.bars.map((bar, i) => (i === index ? f(bar) : bar)) });

/** Which of hi-hat or ride the hi-hat row is showing. */
export const hatRow = (grid: Grid): HatRow => (grid.rows.includes("ride") && !grid.rows.includes("hihat") ? "ride" : "hihat");

/** An empty bar, with the hat row struck on every eighth, which is where a beginner's bar starts. */
export function emptyBar(rows: RowId[], resolution: Resolution, hat: HatRow, ts: TimeSignature = { num: 4, den: 4 }): GridBar {
  const slots = slotCount(ts, resolution);
  const step = resolution === "1/8" ? 1 : 2;
  const cells: Record<RowId, GridCell[]> = {};
  for (const row of rows) cells[row] = Array.from({ length: slots }, (_, slot) => ({ on: row === hat && slot % step === 0, art: [] }));
  return { resolution, cells };
}

/** A new chart's grid: one bar of 4/4 eighths with the hi-hat row already filled. */
export const newGrid = (): Grid => ({ rows: [...EDITOR_ROWS], bars: [emptyBar(EDITOR_ROWS, "1/8", "hihat")] });

/** Turns one cell on or off. An edited slot goes back to staff order, so a remembered order never outlives the notes it described. */
export function toggleCell(grid: Grid, index: number, row: RowId, slot: number): Grid {
  return mapBar(grid, index, (bar) => {
    const cells = cloneCells(bar.cells);
    const cell = cells[row]?.[slot];
    if (!cell) return bar;
    cells[row]![slot] = cell.on ? { on: false, art: [] } : { on: true, art: [] };
    const order = { ...(bar.order ?? {}) };
    delete order[slot];
    return withOrder({ ...bar, cells }, order);
  });
}

/** Adds or removes one mark on a cell. Marks that cannot sit together (accent and ghost, open and closed) give way. */
export function setCellArt(grid: Grid, index: number, row: RowId, slot: number, art: Articulation, on: boolean): Grid {
  return mapBar(grid, index, (bar) => {
    const cells = cloneCells(bar.cells);
    const cell = cells[row]?.[slot];
    if (!cell || !cell.on) return bar;
    const blocked = new Set(on ? EXCLUSIVE.filter((pair) => pair.includes(art)).flat() : []);
    const kept = cell.art.filter((a) => a !== art && !blocked.has(a));
    // Spread the cell rather than rebuilding it, so the hand survives a change of mark.
    cells[row]![slot] = { ...cell, on: true, art: on ? [...kept, art] : kept };
    return { ...bar, cells };
  });
}

/**
 * Writes which hand plays a note, or takes it off. R and L are one choice, not
 * two marks, so setting one replaces the other and setting the one already there
 * clears it: a second tap on R means "actually, no hand written", which is what
 * a teacher means when they tap it again.
 */
export function setCellSticking(grid: Grid, index: number, row: RowId, slot: number, sticking: Sticking): Grid {
  return mapBar(grid, index, (bar) => {
    const cells = cloneCells(bar.cells);
    const cell = cells[row]?.[slot];
    if (!cell || !cell.on) return bar;
    const next: GridCell = { on: true, art: [...cell.art] };
    if (cell.sticking !== sticking) next.sticking = sticking;
    cells[row]![slot] = next;
    return { ...bar, cells };
  });
}

/** The bar's label, which the chart carries as `bar.section`. An empty label is no label. */
export function setBarLabel(grid: Grid, index: number, label: string): Grid {
  const trimmed = label.trim();
  return mapBar(grid, index, (bar) => ({ ...bar, label: trimmed ? trimmed : undefined }));
}

/** Switches one bar between eighths and sixteenths. Narrowing keeps what still lands on an eighth. */
export function setBarResolution(grid: Grid, index: number, resolution: Resolution): Grid {
  return mapBar(grid, index, (bar) => {
    if (bar.resolution === resolution) return bar;
    const widen = resolution === "1/16";
    const cells: Record<RowId, GridCell[]> = {};
    for (const [row, slots] of Object.entries(bar.cells)) {
      cells[row] = widen
        ? slots.flatMap((cell) => [copyCell(cell), { on: false, art: [] as Articulation[] }])
        : slots.filter((_, i) => i % 2 === 0).map(copyCell);
    }
    const order: Record<number, RowId[]> = {};
    for (const [slot, rows] of Object.entries(bar.order ?? {})) {
      const at = Number(slot);
      if (widen) order[at * 2] = rows;
      else if (at % 2 === 0) order[at / 2] = rows;
    }
    return withOrder({ ...bar, resolution, cells }, order);
  });
}

/** Adds a bar after the one named, filled like a new chart's bar. */
export function addBar(grid: Grid, after: number): Grid {
  const at = Math.min(Math.max(after, -1), grid.bars.length - 1);
  const like = grid.bars[at] ?? grid.bars[grid.bars.length - 1];
  const bar = emptyBar(grid.rows, like?.resolution ?? "1/8", hatRow(grid));
  const bars = [...grid.bars];
  bars.splice(at + 1, 0, bar);
  return { ...grid, bars };
}

/** Removes a bar. The last bar stays: a chart with no bars is not a chart. */
export function deleteBar(grid: Grid, index: number): Grid {
  if (grid.bars.length <= 1) return grid;
  return { ...grid, bars: grid.bars.filter((_, i) => i !== index) };
}

/** Swaps the hi-hat row for the ride and back, across every bar: a beginner plays hats or ride, never both. */
export function swapHatRow(grid: Grid): Grid {
  // A chart that already carries both rows keeps both: there is nothing to swap and nowhere to put the other row's hits.
  if (grid.rows.includes("hihat") && grid.rows.includes("ride")) return grid;
  const from = hatRow(grid);
  const to: HatRow = from === "hihat" ? "ride" : "hihat";
  const rows = inStaffOrder(grid.rows.map((row) => (row === from ? to : row)));
  const bars = grid.bars.map((bar) => {
    const cells = cloneCells(bar.cells);
    const moved = cells[from];
    if (moved) {
      delete cells[from];
      // Open and closed belong to a hat; they stay, since both rows are cymbals.
      cells[to] = moved;
    }
    const order: Record<number, RowId[]> = {};
    for (const [slot, list] of Object.entries(bar.order ?? {})) order[Number(slot)] = list.map((row) => (row === from ? to : row));
    return withOrder({ ...bar, cells }, order);
  });
  return { rows, bars };
}
