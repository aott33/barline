import type { Articulation, Chart, TimeSignature } from "@barline/chart-schema";
import { KEY, isCompound } from "barline-engrave";
import type { PrivateChartRecord } from "../sync/backend";
import { validatePrivateChartRecord } from "../sync/records";
import { NEW_CHART_TITLE } from "../myCharts";
import { EDITOR_ROWS, KEPT_ART, chartFromGrid, editorRows, gridFromChart, isCymbalRow, slotCount, type Grid, type GridBar, type GridCell, type GridMeta, type GridResult, type Resolution, type RowId, type Sticking } from "../editor/grid";

/**
 * What the API hands back for a photo of a sheet (M3-121), and how it becomes
 * a chart. The API answers the editor's grid, not a chart: per bar, which of
 * the editor's rows are struck on which slot, the marks, the label, the
 * repeats. Durations are never in the reply. The chart is built here with
 * `chartFromGrid`, the same rule the editor applies when a teacher taps the
 * same cells, so a draft is exactly what the editor would have written and
 * opening it changes nothing. The tech lead's ruling in
 * `docs/photo-import-design.md`: the note-value rule keeps its one home.
 *
 * The reply is validated on arrival the way a row from the database is:
 * shape first, then the chart it becomes through `validatePrivateChartRecord`
 * (the TypeScript validator and the nine rules) and `gridFromChart` (the
 * editor's own subset check). The Python validator runs on the same chart
 * through `POST /charts/validate` before the editor opens; that call is the
 * controller's. Nothing here touches storage or the network.
 */

/** One bar of the reply: one string per struck row, one character per slot, `x` or `.`; marks and sticking on struck slots. */
export interface PhotoBar {
  label?: string;
  resolution: Resolution;
  rows: Record<string, string>;
  marks: { row: string; slot: number; mark: string }[];
  repeatStart?: boolean;
  repeatEnd?: number;
}

export interface PhotoGrid {
  meter: TimeSignature;
  twoVoices: boolean;
  bars: PhotoBar[];
}

export interface PhotoReading {
  grid: PhotoGrid;
  /** The heading on the sheet, or null. */
  title: string | null;
  /** A tempo written on the sheet as a number, or null. */
  bpm: number | null;
  /** Zero-based bar indexes the reader was unsure of. */
  uncertainBars: number[];
  costCents: number;
}

/** Where a draft says it came from, inside the chart's extension bag, with no schema change. */
export interface PhotoImportMark {
  source: "photo";
  uncertainBars: number[];
}

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const isIndex = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 0;
/**
 * The most bars one reading may carry. Deliberately above the editor's own
 * `MAX_BARS`, which is the ceiling on the Add bar control rather than on the
 * model: a teacher's handout runs to twelve or sixteen bars, and refusing one
 * because the editor will not add a ninth by hand would refuse the sheets the
 * feature exists for. A draft this long opens and edits; only Add bar is out.
 */
const MAX_BARS_READ = 32;
const SLOTS = /^[x.]+$/;
const MARKS = new Set<string>([...KEPT_ART, "R", "L"]);
const METERS: TimeSignature[] = [{ num: 4, den: 4 }, { num: 3, den: 4 }, { num: 2, den: 4 }, { num: 6, den: 8 }, { num: 12, den: 8 }];

function readBar(value: unknown, ts: TimeSignature): PhotoBar | null {
  if (!isRecord(value)) return null;
  const { label, resolution, rows, marks, repeatStart, repeatEnd } = value;
  if (resolution !== "1/8" && resolution !== "1/16") return null;
  const slots = slotCount(ts, resolution);
  if (!isRecord(rows)) return null;
  const cells: Record<string, string> = {};
  for (const [row, line] of Object.entries(rows)) {
    if (!EDITOR_ROWS.includes(row) && row !== "ride" && row !== "hhfoot") return null;
    if (typeof line !== "string" || line.length !== slots || !SLOTS.test(line)) return null;
    if (line.includes("x")) cells[row] = line;
  }
  const readMarks: PhotoBar["marks"] = [];
  const seen = new Set<string>();
  for (const m of Array.isArray(marks) ? marks : []) {
    if (!isRecord(m) || typeof m.row !== "string" || !isIndex(m.slot) || typeof m.mark !== "string") return null;
    if (m.slot >= slots || !MARKS.has(m.mark) || cells[m.row]?.[m.slot] !== "x") return null;
    // The same mark twice on one note is a document the schema refuses (`art` is a set), so it is
    // refused here rather than written and caught two validators later.
    const key = `${m.row}:${m.slot}:${m.mark}`;
    if (seen.has(key)) return null;
    seen.add(key);
    readMarks.push({ row: m.row, slot: m.slot, mark: m.mark });
  }
  if (label !== undefined && label !== null && (typeof label !== "string" || label.length > 40)) return null;
  if (repeatStart !== undefined && repeatStart !== null && typeof repeatStart !== "boolean") return null;
  if (repeatEnd !== undefined && repeatEnd !== null && (!isIndex(repeatEnd) || repeatEnd < 2 || repeatEnd > 8)) return null;
  const bar: PhotoBar = { resolution, rows: cells, marks: readMarks };
  if (typeof label === "string" && label) bar.label = label;
  if (repeatStart === true) bar.repeatStart = true;
  if (typeof repeatEnd === "number") bar.repeatEnd = repeatEnd;
  return bar;
}

/** The reply as a reading, checked field by field; null when anything is off. A reply the API bounded still counts as untrusted here. */
export function validatePhotoReading(value: unknown): PhotoReading | null {
  if (!isRecord(value) || !isRecord(value.grid)) return null;
  const { grid, title, bpm, uncertainBars, costCents } = value;
  const meter = grid.meter;
  const ts = isRecord(meter) ? METERS.find((m) => m.num === meter.num && m.den === meter.den) : undefined;
  if (!ts) return null;
  if (typeof grid.twoVoices !== "boolean" || !Array.isArray(grid.bars) || grid.bars.length < 1 || grid.bars.length > MAX_BARS_READ) return null;
  const bars: PhotoBar[] = [];
  for (const b of grid.bars) {
    const bar = readBar(b, ts);
    if (!bar) return null;
    bars.push(bar);
  }
  if (title !== null && title !== undefined && (typeof title !== "string" || title.length > 120)) return null;
  if (bpm !== null && bpm !== undefined && (!isIndex(bpm) || bpm < 30 || bpm > 300)) return null;
  if (!Array.isArray(uncertainBars) || !uncertainBars.every((i) => isIndex(i) && i < bars.length)) return null;
  if (!isIndex(costCents)) return null;
  return {
    grid: { meter: ts, twoVoices: grid.twoVoices, bars },
    title: typeof title === "string" && title.trim() ? title.trim() : null,
    bpm: typeof bpm === "number" ? bpm : null,
    uncertainBars: [...new Set(uncertainBars as number[])].sort((a, b) => a - b),
    costCents,
  };
}

/** The tempo the draft opens at (the coach's ruling): the sheet's number in the unit the meter wants, else 80, or dotted quarter 60 in compound meters. */
export function draftTempo(ts: TimeSignature, bpm: number | null): Chart["tempo"] {
  if (isCompound(ts)) return { bpm: bpm ?? 60, unit: "1/4", dots: 1 };
  return { bpm: bpm ?? 80 };
}

const staffPosition = (row: RowId): number => KEY[row]?.staffPosition ?? 1.5;

/** The rows the grid shows: the editor's, with the hi-hat row swapped for the ride when the sheet plays a ride and no hats, plus anything else the sheet struck, in staff order. */
export function draftRows(reading: PhotoGrid): RowId[] {
  const used = new Set(reading.bars.flatMap((b) => Object.keys(b.rows)));
  const base = editorRows(reading.twoVoices ? "hands-feet" : "one").map((row) => (row === "hihat" && used.has("ride") && !used.has("hihat") ? "ride" : row));
  return [...new Set([...base, ...used])].sort((a, b) => staffPosition(a) - staffPosition(b) || a.localeCompare(b));
}

function cellsOf(bar: PhotoBar, rows: RowId[], ts: TimeSignature): Record<RowId, GridCell[]> {
  const slots = slotCount(ts, bar.resolution);
  const cells: Record<RowId, GridCell[]> = {};
  for (const row of rows) cells[row] = Array.from({ length: slots }, (_, slot) => ({ on: bar.rows[row]?.[slot] === "x", art: [] }));
  for (const m of bar.marks) {
    const cell = cells[m.row]?.[m.slot];
    if (!cell || !cell.on) continue;
    if (m.mark === "R" || m.mark === "L") {
      cell.sticking = m.mark as Sticking;
      continue;
    }
    const fits = (m.mark === "open" || m.mark === "closed") ? isCymbalRow(m.row) : m.mark === "crossStick" ? m.row === "snare" : m.mark === "accent" || !isCymbalRow(m.row);
    if (!fits) continue;
    // Marks that cannot both be true of one note give way to the last one read, the way the editor's
    // own palette does: a hi-hat is open or closed, never both, and a note is accented or ghosted.
    for (const pair of [["open", "closed"], ["accent", "ghost"]]) {
      if (pair.includes(m.mark)) cell.art = cell.art.filter((a) => !pair.includes(a));
    }
    if (!cell.art.includes(m.mark as Articulation)) cell.art.push(m.mark as Articulation);
  }
  return cells;
}

/** The reply as the editor's grid: the same cells a teacher would have tapped. */
export function gridFromReading(reading: PhotoGrid): Grid {
  const rows = draftRows(reading);
  const bars: GridBar[] = reading.bars.map((bar) => {
    const out: GridBar = { resolution: bar.resolution, cells: cellsOf(bar, rows, reading.meter) };
    if (bar.label) out.label = bar.label;
    const extra: GridBar["extra"] = {};
    if (bar.repeatStart) extra.repeatStart = true;
    if (bar.repeatEnd !== undefined) extra.repeatEnd = bar.repeatEnd;
    if (Object.keys(extra).length) out.extra = extra;
    return out;
  });
  return { rows, bars, voicing: reading.twoVoices ? "hands-feet" : "one" };
}

/**
 * The draft as a record, with a fresh id, the sheet's heading or the auto
 * title (so the naming ask fires on Save exactly as for a new chart), the
 * rights of an imported chart, and where it came from in `x.import`.
 */
export function draftFromReading(reading: PhotoReading, id: string, now: number): PrivateChartRecord {
  const meta: GridMeta = {
    schemaVersion: "1.0",
    id,
    title: reading.title ?? NEW_CHART_TITLE,
    tempo: draftTempo(reading.grid.meter, reading.bpm),
    timeSignature: reading.grid.meter,
    rights: { source: "imported", status: "private" },
    x: { import: { source: "photo", uncertainBars: reading.uncertainBars } satisfies PhotoImportMark },
  };
  const chart = chartFromGrid(gridFromReading(reading.grid), meta);
  return { id, title: meta.title, chart, rightsSource: "imported", updatedAt: now, deletedAt: null };
}

/** Whether a chart came from a photo: the mark the draft carries in `x.import`. */
export function isFromPhoto(chart: Chart): boolean {
  const mark = (chart.x as { import?: unknown } | undefined)?.import;
  return isRecord(mark) && mark.source === "photo";
}

/** The bars a draft's chart says the reader doubted, read back from `x.import`; empty for any other chart. */
export function uncertainBarsOf(chart: Chart): number[] {
  const mark = (chart.x as { import?: unknown } | undefined)?.import;
  if (!isRecord(mark) || mark.source !== "photo" || !Array.isArray(mark.uncertainBars)) return [];
  return mark.uncertainBars.filter((i): i is number => isIndex(i) && i < chart.bars.length);
}

/** The chart with its doubted bars rewritten: what Save writes back, so a draft saved half-checked reopens showing what was never looked at. */
export function withUncertainBars(chart: Chart, bars: number[]): Chart {
  const x = (chart.x ?? {}) as Record<string, unknown>;
  const mark = isRecord(x.import) ? x.import : null;
  if (!mark || mark.source !== "photo") return chart;
  return { ...chart, x: { ...x, import: { ...mark, uncertainBars: [...bars].sort((a, b) => a - b) } } };
}

export type DraftCheck = { ok: true; record: PrivateChartRecord } | { ok: false; line: string };

/** The line shown when a reply cannot be opened: never the model's words, and never half a sheet. */
export const DRAFT_REFUSED = "That reading did not come out as a chart Bar Line can hold. Try the photo again, or type the bars.";

/**
 * The two checks this side runs before the editor may open: the record
 * validator (shape and the nine rules) and the editor's own subset check. The
 * refusal names the bar where it can, so the teacher can photograph the sheet
 * again with that exercise covered.
 */
export function checkDraft(reading: PhotoReading, id: string, now: number): DraftCheck {
  const record = validatePrivateChartRecord(draftFromReading(reading, id, now));
  if (!record) return { ok: false, line: DRAFT_REFUSED };
  const read: GridResult = gridFromChart(record.chart);
  if (!read.ok) return { ok: false, line: read.bar === undefined ? read.message : `${read.message.replace(/\.$/, "")}, in bar ${read.bar + 1}.` };
  return { ok: true, record };
}
