import type { Articulation, Bar, Chart, Duration, Event, Note, TimeSignature, Voice, VoiceItem } from "@barline/chart-schema";
import { isTuplet } from "@barline/chart-schema";
import { F, Frac, KEY, barContexts, barLength, beatGroups, isCompound, placeVoice, quarterBpm, tempoMarkOf } from "barline-engrave";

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
 * - A note that starts ON a beat may reach one step further, to the half beat
 *   after the next beat, as long as it stays inside its own half bar: a kick on
 *   1 held to the "and" of 2 is a dotted quarter, which is the shape of the
 *   long short bass figure on the page. The same figure from beat 2 would
 *   swallow beat 3 and is refused. Rests never get this step.
 * - So on a sixteenth grid, from the beat you may write 1/16, 1/8, a dotted
 *   1/8, 1/4 or a dotted 1/4; from the "e" or the "a" only 1/16; from the "+"
 *   only 1/16 or 1/8. A hit on the beat followed by a hit on the "a" is a
 *   dotted eighth. A hit on the "e" followed by nothing until beat 2 is a
 *   sixteenth plus an eighth rest, not a dotted eighth.
 * - Each remaining stretch is filled with the fewest rests obeying the same
 *   boundaries, largest first, left to right: an empty beat is one quarter
 *   rest, never a half rest joining two beats; a wholly empty bar is a single
 *   whole rest.
 * - On an eighth grid the same rule yields eighths, quarters and eighth or
 *   quarter rests only.
 *
 * - The rule is the default, not the law. Where a voice was written at one
 *   uniform value, the bar's own unit with no dots, that is what the author
 *   chose and it is written back, not re-derived: a linear groove prints every
 *   attack at the subdivision so the reader can follow one unbroken line
 *   between the limbs. The catalogue is what a publisher would print, and the
 *   editor reproduces it; the rule fills in only where there is nothing to
 *   reproduce, which is every chart a drummer starts here.
 *
 * A chart read in comes back out unchanged (`gridFromChart` then
 * `chartFromGrid` is the identity) for everything the editor can hold, which
 * `roundTrip` checks and the tests pin to the fixtures. Bar fields the editor
 * has no control for (text, simile, repeats, the dynamic, an ending) travel
 * in `extra` and are written back untouched.
 *
 * One thing is written that was not read: `tags.limbs`, which every chart out
 * of here carries because it is derived from the notes rather than asked for
 * (`limbsOf`). A chart that already names its limbs keeps the same answer, so
 * the identity holds across the catalogue; a chart that named none gains them,
 * which is the point of deriving them.
 */

// ---- Shape ---------------------------------------------------------------

/**
 * How finely a bar is divided, per bar as the owner decided (D1): eighths,
 * sixteenths, or eighth-note triplets (M3-59), three cells a beat in a simple
 * meter. Time is exact: a triplet cell is a twelfth of a whole note, never a
 * rounded eighth.
 */
export type Resolution = "1/8" | "1/16" | "1/12";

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
  /**
   * Voices this bar wrote at one uniform value, the bar's own grid unit, with
   * no dots. Written back that way instead of by the note value rule.
   *
   * A linear groove is the case. Every attack is one short stroke and the
   * reader follows a single unbroken line of sixteenths as it passes between
   * limbs, so a publisher prints every attack at the subdivision and fills the
   * rest with rests. The fill-to-the-next-note rule would give four identical
   * strokes four different values, and would write the same accented backbeat
   * as a sixteenth on 2 and an eighth on 4 in one bar, for a reason the reader
   * cannot see from the part.
   *
   * This is what the author wrote, recovered rather than re-derived, and it
   * sits beside `order` and `extra` for the same reason those exist. The
   * catalogue is what a publisher would print; the editor reproduces it and
   * falls back on its own rule only where the author left nothing to
   * reproduce, which is every new chart.
   */
  uniform?: Voice["stem"][];
}

/** The feet. In two-voice writing these are the down voice and nothing else is. */
export const FOOT_ROWS: RowId[] = ["kick", "hhfoot"];
export const isFootRow = (row: RowId): boolean => FOOT_ROWS.includes(row);

/**
 * How the chart is written: one voice with everything on up stems, which is
 * the beginner teaching style, or hands on up stems with the feet on their own
 * down stems.
 *
 * One choice for the whole chart, not per bar, on the notation expert's ruling.
 * Multi-voice writing on one staff is a reading convention declared for a part,
 * not a property of a bar, and the engraver decides rest heights per bar, so a
 * chart that mixed them would make rests jump between neighbouring bars of one
 * system. The format keeps `bar.voices` per bar because an import and the
 * conventions sheet need it; the editor simply refuses to author a mix.
 */
export type Voicing = "one" | "hands-feet";

/** Rows top to bottom, the bars, and how the chart is written. */
export interface Grid {
  rows: RowId[];
  bars: GridBar[];
  /** Absent means "one", so a grid written before this existed still reads. */
  voicing?: Voicing;
}

/** Everything in a chart that is not its bars: the title, the tempo, the meter, the rights. */
export type GridMeta = Omit<Chart, "bars">;

/** Why a chart cannot be opened in the editor. */
export type RefusalReason = "bars" | "voices" | "voicing" | "stem" | "tuplet" | "tie" | "tremolo" | "sticking" | "articulation" | "meter" | "resolution" | "ending";

/** The one line a drummer sees when a chart is outside the editor's subset. */
export const EDITOR_REFUSAL = "This chart uses notation the editor cannot edit yet";

export interface GridRefusal {
  ok: false;
  reason: RefusalReason;
  /** The reason as a clause, for a screen that wants its own sentence around it. */
  why: string;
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

/**
 * The rows a teacher can tap, which is six in the beginner style and seven once
 * the feet are on their own stems. The hi-hat foot only appears with two voices,
 * because writing a foot part is the other half of what two voices are for, and
 * because six rows is the portrait limit for the single-voice screen a beginner
 * sees. Reading is unaffected: a chart's own drums are added to the rows anyway.
 */
export const editorRows = (voicing: Voicing): RowId[] => (voicing === "hands-feet" ? [...EDITOR_ROWS, "hhfoot"] : EDITOR_ROWS);

/**
 * Turns hands-and-feet writing on or off. It moves no notes: the feet rows are
 * the same rows either way and only the written chart changes, so it is
 * reversible and lossless, and belongs in the undo history like any other edit.
 *
 * The one row that comes and goes is the hi-hat foot, which the beginner screen
 * does not show. Switching back drops it only while it is empty, so a teacher
 * who wrote a foot part and changed their mind still has it.
 */
export function setVoicing(grid: Grid, voicing: Voicing): Grid {
  if ((grid.voicing ?? "one") === voicing) return grid;
  const keepFoot = voicing === "hands-feet" || grid.bars.some((bar) => bar.cells["hhfoot"]?.some((c) => c.on));
  // Only the hi-hat foot comes and goes. Unioning the whole editor row list would
  // hand a ride chart a hi-hat row back, which kills the ride swap and leaves a
  // dead row; and reordering rows here would undo an order the chart itself set.
  // The foot is the lowest thing on the staff, so the end of the list is its place.
  const rows = keepFoot
    ? grid.rows.includes("hhfoot") ? grid.rows : [...grid.rows, "hhfoot"]
    : grid.rows.filter((r) => r !== "hhfoot");
  return { ...grid, voicing, rows, bars: grid.bars.map((bar) => withRows(bar, rows)) };
}

/** Gives a bar an empty lane for every row it does not have one for, and forgets the lanes no row asks for. */
function withRows(bar: GridBar, rows: RowId[]): GridBar {
  const slots = Object.values(bar.cells)[0]?.length ?? 0;
  const cells: Record<RowId, GridCell[]> = {};
  for (const row of rows) cells[row] = bar.cells[row]?.map(copyCell) ?? Array.from({ length: slots }, () => ({ on: false, art: [] }));
  return { ...bar, cells };
}

/**
 * Whether the single voice is now telling a lie: a slot where a foot plays and
 * no hand does. The single voice beams that foot in with the hands, so the beam
 * says a hand played it. That is the moment to offer two voices, and the only
 * moment: the switch is never thrown for the teacher, because what is stored has
 * to be what the author chose rather than what the notes imply.
 */
export function wantsTwoVoices(grid: Grid): boolean {
  if ((grid.voicing ?? "one") === "hands-feet") return false;
  return grid.bars.some((bar) =>
    Object.values(bar.cells)[0]?.some((_, slot) =>
      grid.rows.some((r) => isFootRow(r) && bar.cells[r]?.[slot]?.on) &&
      !grid.rows.some((r) => !isFootRow(r) && bar.cells[r]?.[slot]?.on)) ?? false);
}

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
  { len: F(3, 2), dur: "1/1", dots: 1 },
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
/** The largest written value inside `len`. A compound-meter rest is never a dotted eighth (the notation expert's rule 2.3d). */
const largestWithin = (len: Frac, noDottedEighth = false) => WRITTEN.find((w) => w.len.lte(len) && !(noDottedEighth && w.len.eq(F(3, 16))));

/** An event with the written value, without the trailing `dots: 0` a chart would not carry. */
const written = (w: { dur: Duration; dots: number }): { dur: Duration; dots?: number } => (w.dots ? { dur: w.dur, dots: w.dots } : { dur: w.dur });

// ---- The boundary rule ---------------------------------------------------

const SIXTEENTH = F(1, 16);
const EIGHTH = F(1, 8);

/** The unit one slot of a bar is worth. */
const TWELFTH = F(1, 12);
export const slotLength = (resolution: Resolution): Frac => (resolution === "1/8" ? EIGHTH : resolution === "1/16" ? SIXTEENTH : TWELFTH);
/** The 3:2 wrapper the triplet grid writes, one per beat: three eighths in the time of two. */
const TRIPLET = { actual: 3, normal: 2, base: "1/8" as Duration };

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
  if (isCompound(ts)) {
    // A compound beat has no half. Its boundaries are its three eighth divisions
    // (the notation expert's rule 2.3): from a division a note or rest may run to
    // the end of the beat, from anywhere else only to the next division.
    const division = F(1, ts.den);
    for (let k = 1; ; k++) {
      const at = group.start.add(division.mul(k));
      if (at.gte(group.end)) return group.end;
      if (pos.lt(at)) return pos.sub(group.start).div(division).d === 1 ? group.end : at;
    }
  }
  const half = group.start.add(group.end.sub(group.start).div(2));
  if (pos.eq(group.start) || pos.eq(half)) return group.end;
  return pos.lt(half) ? half : group.end;
}

/** The middle of a compound beat at sixteenth resolution: the one place the dotted eighth pair may straddle a division. */
function compoundMidpoint(ts: TimeSignature, pos: Frac): { mid: Frac; end: Frac } | undefined {
  if (!isCompound(ts)) return undefined;
  const group = beatGroups(ts).find((g) => pos.gte(g.start) && pos.lt(g.end));
  if (!group) return undefined;
  return { mid: group.start.add(group.end.sub(group.start).div(2)), end: group.end };
}

/**
 * Where a note starting at `pos` ends, given the next onset (or the end of the
 * bar). A note may reach one step further than a rest: a note that starts on a
 * beat may run to the half beat after the next beat, so a kick on 1 held to the
 * "and" of 2 is a dotted quarter rather than a quarter, an eighth rest and an
 * eighth. That is the shape of the long short bass figure on the page.
 *
 * The extra step is only ever taken to MEET a note. A gap that ends anywhere
 * else keeps the ordinary limit, so a kick on 1 with nothing until beat 3 is
 * still a quarter and a quarter rest, not a dotted quarter and an eighth rest.
 *
 * The condition is the middle of the bar, not the beat. A dotted quarter from
 * beat 1 or from beat 3 stays inside its own half bar and every beat still has
 * a visible attack; the same figure from beat 2 would swallow beat 3, so it is
 * refused. A bar with an odd number of beats has no middle to protect.
 *
 * Rests keep the stricter rule, which is deliberate and is what a publisher
 * prints: a dotted eighth rest inside a beat is ordinary, a dotted quarter rest
 * across a beat is not.
 *
 * Simple meters only. In a compound meter the beat is already a dotted value,
 * so half of the next one is not a value anybody writes.
 */
function noteEnd(ts: TimeSignature, pos: Frac, next: Frac): Frac {
  const limit = limitFrom(ts, pos);
  // From the midpoint of a compound beat a note may run to the beat's end and only
  // there: the dotted eighth pair (rule 2.3c). Anything shorter from there is a sixteenth.
  const compound = compoundMidpoint(ts, pos);
  if (compound && pos.eq(compound.mid)) return next.gte(compound.end) ? compound.end : pos.add(SIXTEENTH);
  if (next.lte(limit)) return next;
  if (isCompound(ts)) return limit;
  const groups = beatGroups(ts);
  const at = groups.findIndex((g) => pos.eq(g.start));
  const after = at < 0 ? undefined : groups[at + 1];
  if (!after) return limit;
  const reach = after.start.add(after.end.sub(after.start).div(2));
  if (!next.eq(reach)) return limit;
  const length = barLength(ts);
  const mid = length.div(F(2, 1));
  // The middle is protected in a bar of four or more beats. 2/4 has no half bar to keep
  // whole, and its dotted quarter from beat 1 is the standard figure (rule 2.2).
  if (groups.length >= 4 && groups.length % 2 === 0 && pos.lt(mid) && mid.lt(reach)) return limit;
  return reach;
}


// ---- Chart to grid -------------------------------------------------------

const refuse = (reason: RefusalReason, why: string, bar?: number): GridRefusal => ({ ok: false, reason, why, message: `${EDITOR_REFUSAL}: ${why}.`, ...(bar === undefined ? {} : { bar }) });

const BAR_EXTRA_KEYS = ["timeSignature", "tempo", "text", "dynamic", "repeatStart", "repeatEnd", "ending", "simile"] as const;

function barExtra(bar: Bar): BarExtra | undefined {
  const out: Record<string, unknown> = {};
  for (const key of BAR_EXTRA_KEYS) if (bar[key] !== undefined) out[key] = bar[key];
  return Object.keys(out).length ? (out as BarExtra) : undefined;
}

/**
 * Reads a chart into a grid, or says why it cannot. Refuses any tuplet but
 * eighth-note triplets on the beat in a simple meter, a bar that mixes those
 * with straight notes, tremolo, ties and any mark outside the kept set, plus
 * a meter the editor does not write and anything finer than sixteenths.
 */
export function gridFromChart(chart: Chart): GridResult {
  if (!chart.bars.length) return refuse("bars", "it has no bars");
  const ctx = barContexts(chart);
  const used = new Set<RowId>();
  /** Settled by the first bar, then every other bar has to agree with it. */
  let voicing: Voicing | null = null;
  const read: { ts: TimeSignature; resolution: Resolution; placed: ReturnType<typeof placeVoice>; bar: Bar }[] = [];

  for (const [index, bar] of chart.bars.entries()) {
    const ts = ctx[index]!.ts;
    if (!ACCEPTED_METERS.some((m) => m.num === ts.num && m.den === ts.den)) return refuse("meter", `it is in ${ts.num}/${ts.den}`, index);
    if (index > 0 && ctx[index]!.tsChanged) return refuse("meter", "it changes meter within the chart", index);
    if (bar.ending !== undefined) return refuse("ending", "it has first and second endings", index);
    if (!bar.voices.length) return refuse("voices", "a bar has no voice", index);
    if (bar.voices.length > 2) return refuse("voices", "it has more than two voices", index);
    // Voicing is one choice for a chart, so a chart that changes its mind between
    // bars is refused rather than silently rewritten into one style or the other.
    const barVoicing: Voicing = bar.voices.length === 2 ? "hands-feet" : "one";
    if (voicing === null) voicing = barVoicing;
    else if (voicing !== barVoicing) return refuse("voicing", "some bars are written in one voice and some in two", index);

    if (barVoicing === "one" && bar.voices[0]!.stem !== "up") return refuse("stem", "it has a stem-down voice", index);
    if (barVoicing === "hands-feet") {
      const up = bar.voices.find((v) => v.stem === "up");
      const down = bar.voices.find((v) => v.stem === "down");
      if (!up || !down) return refuse("voicing", "its two voices do not have one stem up and one stem down", index);
      // `stem` belongs to the voice rather than to the drum, and the chart model lets
      // an author put, say, a floor tom ostinato in the down voice. Coercing that into
      // the up voice on save would move a drum the author put somewhere on purpose,
      // so a chart that is not hands over feet is refused instead.
      // Placed rather than read off the items, so a drum inside a triplet wrapper is seen too (M3-59).
      const drumsIn = (v: Voice) => new Set(placeVoice(v).flatMap((p) => p.notes.map((n) => n.drum)));
      // A drum in both voices needs no check of its own: it is either a foot, which
      // the up-voice line catches, or it is not, which the down-voice line catches.
      const upDrums = drumsIn(up);
      const downDrums = drumsIn(down);
      for (const d of downDrums) if (!isFootRow(d)) return refuse("voicing", `its down voice is not only the feet: it has the ${d}`, index);
      for (const d of upDrums) if (isFootRow(d)) return refuse("voicing", `it writes the ${d} on up stems while a down voice exists`, index);
    }

    // The one tuplet the grid can hold (M3-59): eighth-note triplets, three to a beat, in a simple meter.
    // Anything else, a sextuplet, a quarter triplet, a triplet in six or twelve, is still outside the editor.
    let triplets = false;
    for (const item of bar.voices.flatMap((v) => v.events)) {
      const events: Event[] = isTuplet(item) ? item.events : [item];
      if (isTuplet(item)) {
        const t = item.tuplet;
        const shape = t.actual === TRIPLET.actual && t.normal === TRIPLET.normal && t.base === TRIPLET.base && !isCompound(ts)
          && item.events.every((e) => (e.dur === "1/8" || e.dur === "1/4") && !e.dots);
        if (!shape) return refuse("tuplet", "it has a tuplet the grid cannot hold", index);
        triplets = true;
      }
      for (const e of events) {
        if (e.tie) return refuse("tie", "it has tied notes", index);
        if (e.tremolo) return refuse("tremolo", "it has tremolo marks", index);
        for (const note of e.notes ?? []) {
          for (const art of note.art ?? []) if (!KEPT_ART.includes(art)) return refuse("articulation", `it uses the ${art} mark`, index);
        }
      }
    }

    const all = bar.voices.flatMap((v) => placeVoice(v));
    // A triplet group is one beat: it starts on the beat and runs to its end, which the 3:2 over eighths already sums to.
    for (const p of all) if (p.tuplet && p.tuplet.index === 0 && p.pos.div(F(1, 4)).d !== 1) return refuse("tuplet", "it has a triplet that does not start on the beat", index);
    const placed = all.filter((p) => !p.rest && p.notes.length > 0);
    let resolution: Resolution = triplets ? "1/12" : "1/8";
    for (const p of placed) {
      // The slot number is the onset over the slot length; a whole number means the onset lands on the grid.
      if (triplets) {
        if (p.pos.div(TWELFTH).d !== 1) return refuse("resolution", "it mixes triplets with straight eighths or sixteenths", index);
      } else {
        if (p.pos.div(SIXTEENTH).d !== 1) return refuse("resolution", "its notes are finer than sixteenths", index);
        if (p.pos.div(EIGHTH).d !== 1) resolution = "1/16";
      }
      for (const note of p.notes) used.add(note.drum);
    }
    read.push({ ts, resolution, placed, bar });
  }

  // The hi-hat row shows the ride when the chart plays a ride and no hats.
  const base = editorRows(voicing ?? "one").map((row) => (row === "hihat" && used.has("ride") && !used.has("hihat") ? "ride" : row));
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

  read.forEach(({ resolution, bar }, index) => {
    // A triplet bar is written by its own rule and never at one uniform value, so there is nothing to remember.
    if (resolution === "1/12") return;
    const unit = slotLength(resolution).toString();
    const uniform = bar.voices
      .filter((v) => {
        const events = v.events as Event[];
        const notes = events.filter((e) => !e.rest);
        return notes.length > 0 && notes.every((e) => e.dur === unit && !e.dots);
      })
      .map((v) => v.stem);
    if (uniform.length) bars[index]!.uniform = uniform;
  });

  read.forEach(({ bar }, index) => {
    const grid = bars[index]!;
    if (bar.section !== undefined) grid.label = bar.section;
    const extra = barExtra(bar);
    if (extra) grid.extra = extra;
  });

  const { bars: _bars, ...meta } = chart;
  return { ok: true, grid: { rows, bars, voicing: voicing ?? "one" }, meta };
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
function eventsOf(bar: GridBar, rows: RowId[], ts: TimeSignature, meta: GridMeta, halfRests = false, uniform = false): VoiceItem[] {
  const unit = slotLength(bar.resolution);
  const length = barLength(ts);
  const slots = slotCount(ts, bar.resolution);
  const onsets = Array.from({ length: slots }, (_, i) => i).filter((slot) => rows.some((row) => bar.cells[row]?.[slot]?.on));
  const events: VoiceItem[] = [];

  /**
   * Fewest rests from `at` to `to`, largest first, obeying the same boundaries.
   *
   * In the feet voice a wholly empty half bar is one half rest, which is what a
   * drummer writes and what the conventions sheet prints. It never straddles the
   * middle of the bar: beats 1 and 2, or beats 3 and 4, never 2 and 3.
   *
   * The hands keep the module's own rule of one quarter rest per empty beat.
   * Consolidating there would respell every single-voice chart whose second half
   * is empty, so a chart saved before this change would reopen as changed and be
   * rewritten on the next save. The feet are new writing, so nothing moves.
   */
  const compound = isCompound(ts);
  // Half-bar rests belong to a bar of four (or more, evenly) simple beats. 3/4 has no
  // half bar and a compound half bar is two dotted quarter rests (rule 2.3d).
  const halves = halfRests && !compound && beatGroups(ts).length >= 4 && beatGroups(ts).length % 2 === 0;
  const rests = (at: Frac, to: Frac) => {
    const mid = length.div(F(2, 1));
    if (halves && ((at.eq(Frac.zero) && to.eq(mid)) || (at.eq(mid) && to.eq(length)))) {
      const w = exactWritten(to.sub(at));
      if (w) { events.push({ ...written(w), rest: true }); return; }
    }
    let pos = at;
    while (pos.lt(to)) {
      const room = (limitFrom(ts, pos).lt(to) ? limitFrom(ts, pos) : to).sub(pos);
      const w = largestWithin(room, compound);
      if (!w) return;
      events.push({ ...written(w), rest: true });
      pos = pos.add(w.len);
    }
  };

  // A wholly empty bar is one rest of the bar's length, which the engraver draws as a
  // centred whole rest in any meter: how a drummer writes silence (rule 2.5).
  if (!onsets.length) {
    const whole = exactWritten(length);
    if (whole) events.push({ ...written(whole), rest: true });
    else rests(Frac.zero, length);
    return events;
  }

  if (bar.resolution === "1/12") {
    // The triplet grid (M3-59), one beat at a time, by the notation expert's rule. An empty beat is a rest the
    // ordinary rule spells (so the feet's empty half bar is still one half rest); a beat with only its first
    // cell struck is a plain quarter, no wrapper; anything else is one 3:2 wrapper over eighths, each note
    // running to the next struck cell or the end of the beat, each empty cell before a note an explicit
    // eighth rest, and never a wrapper holding only rests.
    let cursor = Frac.zero;
    const beats = slots / 3;
    for (let beat = 0; beat < beats; beat++) {
      const at = F(beat, 4);
      const struck = [0, 1, 2].filter((k) => onsets.includes(beat * 3 + k));
      if (!struck.length) continue;
      rests(cursor, at);
      if (struck.length === 1 && struck[0] === 0) {
        events.push({ dur: "1/4", notes: notesAt(bar, rows, beat * 3, meta) });
      } else {
        const inner: Event[] = [];
        for (let k = 0; k < struck[0]!; k++) inner.push({ dur: "1/8", rest: true });
        struck.forEach((k, i) => {
          const to = i + 1 < struck.length ? struck[i + 1]! : 3;
          inner.push({ dur: to - k === 2 ? "1/4" : "1/8", notes: notesAt(bar, rows, beat * 3 + k, meta) });
        });
        events.push({ tuplet: { ...TRIPLET }, events: inner });
      }
      cursor = at.add(F(1, 4));
    }
    rests(cursor, length);
    return events;
  }

  let cursor = Frac.zero;
  onsets.forEach((slot, i) => {
    const pos = unit.mul(slot);
    rests(cursor, pos);
    const next = i + 1 < onsets.length ? unit.mul(onsets[i + 1]!) : length;
    const end = uniform ? pos.add(unit) : noteEnd(ts, pos, next);
    const span = end.sub(pos);
    const w = exactWritten(span) ?? largestWithin(span);
    if (!w) return;
    events.push({ ...written(w), notes: notesAt(bar, rows, slot, meta) });
    cursor = pos.add(w.len);
  });
  rests(cursor, length);
  return events;
}

const isUniform = (bar: GridBar, stem: Voice["stem"]): boolean => bar.uniform?.includes(stem) ?? false;

/** One of the four limbs a chart can exercise, as `tags.limbs` holds them. */
export type Limb = NonNullable<NonNullable<Chart["tags"]>["limbs"]>[number];

/**
 * The hi-hat marks the left foot has to move for. `closed` is deliberately not
 * one of them: some drummers write it on every hat as a reminder, and a hat
 * merely held shut is every hi-hat groove ever written, so counting it would
 * put a left foot on all of them. Opening one takes the foot off.
 */
const HAT_FOOT_MARKS: readonly Articulation[] = ["open", "halfOpen"];

/**
 * Which limbs a chart exercises (M3-9.1), for the practice finder's facet and
 * for a drummer's own chart to describe itself the way a catalogue chart does.
 *
 * Derived from the catalogue rather than invented. The catalogue's charts are
 * tagged by hand, so this rule was read back off them and it reproduces the
 * limbs a person chose on all forty five of them. Two of its clauses are not
 * the obvious ones, and both were found by the catalogue disagreeing.
 *
 * The left hand is not simply the second hand. A ride pattern over a kick and
 * a hi-hat foot is played with one hand, so a single hand drum among feet is
 * the right hand on its own. A pad exercise strikes one drum with both hands,
 * so a lone drum with no feet at all is two hands. A lone cymbal is not: a bar
 * of hi-hats and nothing else is one hand keeping time, and that is the chart
 * every new one in the editor starts as.
 *
 * The left foot plays whenever the hi-hat is opened, whether or not a hi-hat
 * foot note is ever written. Five catalogue charts carry a left foot that
 * strikes nothing at all, and that is why.
 *
 * Sticking beats all of it. A chart whose every note says which hand plays it
 * has already answered the question, so the letters are read instead of the
 * drums guessed at: without that, a one-handed endurance study written all R
 * would be handed a left hand it never uses.
 *
 * Known and left alone: a chart whose only second surface is a crash the
 * time-keeping hand reaches for is counted as two hands. It is rare, and the
 * alternative is guessing at which hand crashed.
 */
export function limbsOf(bars: readonly Bar[]): Limb[] {
  const hands = new Set<string>();
  const sticking = new Set<string>();
  let kick = false;
  let leftFoot = false;
  let sounded = 0;
  const visit = (items: readonly Voice["events"][number][]): void => {
    for (const item of items) {
      if (isTuplet(item)) {
        visit(item.events);
        continue;
      }
      for (const note of item.notes ?? []) {
        sounded += 1;
        if (note.sticking) sticking.add(note.sticking);
        if (note.drum === "kick") kick = true;
        else if (note.drum === "hhfoot") leftFoot = true;
        else hands.add(note.drum);
        if (note.drum === "hihat" && note.art?.some((a) => HAT_FOOT_MARKS.includes(a))) leftFoot = true;
      }
    }
  };
  for (const bar of bars) for (const voice of bar.voices) visit(voice.events);
  const limbs: Limb[] = [];
  const written = sounded > 0 && sticking.size > 0 && countStuck(bars) === sounded;
  if (written) {
    if (sticking.has("R")) limbs.push("RH");
    if (sticking.has("L")) limbs.push("LH");
  } else {
    // One drum with nothing on the feet is a pad exercise, which is both hands on one surface. One
    // cymbal is not: a bar of hi-hats and nothing else is one hand keeping time.
    const lonePad = hands.size === 1 && !kick && !leftFoot && ![...hands].every((drum) => isCymbalRow(drum));
    if (hands.size) limbs.push("RH");
    if (hands.size > 1 || lonePad) limbs.push("LH");
  }
  if (kick) limbs.push("RF");
  if (leftFoot) limbs.push("LF");
  return limbs;
}

/** How many sounded notes say which hand plays them, so "every note" can be told from "some notes". */
function countStuck(bars: readonly Bar[]): number {
  let stuck = 0;
  const visit = (items: readonly Voice["events"][number][]): void => {
    for (const item of items) {
      if (isTuplet(item)) visit(item.events);
      else for (const note of item.notes ?? []) if (note.sticking) stuck += 1;
    }
  };
  for (const bar of bars) for (const voice of bar.voices) visit(voice.events);
  return stuck;
}

/** The grid as a chart the engraver can draw and the transport can play. Every chart this makes passes `validateChart`. */
export function chartFromGrid(grid: Grid, meta: GridMeta): Chart {
  const ts = meta.timeSignature ?? { num: 4, den: 4 };
  const bars: Bar[] = grid.bars.map((bar) => {
    const barTs = bar.extra?.timeSignature ?? ts;
    // Always [up, down]. Nothing enforces the order in the format, the whole
    // catalogue already writes it this way, and it keeps a round trip comparable.
    const voices: Voice[] = grid.voicing === "hands-feet"
      ? [
          { stem: "up", events: eventsOf(bar, grid.rows.filter((r) => !isFootRow(r)), barTs, meta, false, isUniform(bar, "up")) },
          { stem: "down", events: eventsOf(bar, grid.rows.filter(isFootRow), barTs, meta, true, isUniform(bar, "down")) },
        ]
      : [{ stem: "up", events: eventsOf(bar, grid.rows, barTs, meta, false, isUniform(bar, "up")) }];
    return bar.label === undefined
      ? { ...(bar.extra ?? {}), voices }
      : { ...(bar.extra ?? {}), section: bar.label, voices };
  });
  return withDerivedTags({ ...meta, bars });
}

/** The counting grid a chart is in, as `tags.subdivision` holds it. */
export type Subdivision = NonNullable<NonNullable<Chart["tags"]>["subdivision"]>;

const QUARTER_GRID = F(1, 4);
/** The straight grids, coarsest first, so the finer of two is the later one. */
const STRAIGHT: readonly Subdivision[] = ["quarter", "eighth", "sixteenth"];
/** Whether a position lands on this grid: divisible by its unit, with nothing left over. */
const onGrid = (pos: Frac, unit: Frac): boolean => pos.div(unit).d === 1;

/**
 * The subdivision a chart counts in (M3-9.5), on the notation expert's
 * ruling: the one grid a student can count the whole chart in. Straight grids
 * nest, so eighths beside sixteenths is sixteenths and never mixed; "mixed"
 * is for two grids that do not nest, straight sixteenths beside a triplet or
 * sextuplet, or a ratio the tag has no word for. Read off every struck note
 * (rests never count): a note outside a tuplet takes the grid of its onset
 * in the bar, quarter, eighth or sixteenth, since where it lands is what is
 * counted and the written value never matters; a note inside a tuplet takes
 * the tuplet's grid, whatever its position, a quarter or eighth triplet
 * being triplet and a sixteenth triplet or sextuplet being sextuplet. The
 * coarsest grid a bar can contribute is its own unit, so 6/8, 12/8 and 7/8
 * are counted in eighths and a 12/8 shuffle of dotted-quarter kicks is
 * eighth, never quarter. No recurrence threshold: a lone sixteenth does
 * change how that beat is counted, and a threshold would make the tag flip
 * when a second bar is added, which no one can explain at the kit.
 *
 * The rule was measured against every catalogue chart and agrees with all
 * of them, six of which were retagged on the ruling. A chart with no struck
 * note has no subdivision.
 */
export function subdivisionOf(chart: Chart): Subdivision | undefined {
  const contexts = barContexts(chart);
  const seen = new Set<Subdivision>();
  chart.bars.forEach((bar, i) => {
    // The floor per meter: the coarsest grid a bar can contribute is its own unit, so x/8 is counted in eighths and x/16 in sixteenths.
    const den = contexts[i]!.ts.den;
    const floor = STRAIGHT.indexOf(den >= 16 ? "sixteenth" : den >= 8 ? "eighth" : "quarter");
    for (const voice of bar.voices) {
      for (const p of placeVoice(voice)) {
        if (p.rest || p.notes.length === 0) continue;
        if (p.tuplet) {
          // The real length of one inner base note: base scaled by normal over actual.
          const unit = Frac.parse(p.tuplet.base).mul(F(p.tuplet.normal, p.tuplet.actual));
          seen.add(unit.eq(F(1, 6)) || unit.eq(F(1, 12)) ? "triplet" : unit.eq(F(1, 24)) ? "sextuplet" : "mixed");
          continue;
        }
        const grid: Subdivision = onGrid(p.pos, QUARTER_GRID) ? "quarter" : onGrid(p.pos, EIGHTH) ? "eighth" : onGrid(p.pos, SIXTEENTH) ? "sixteenth" : "mixed";
        seen.add(grid === "mixed" ? grid : STRAIGHT[Math.max(STRAIGHT.indexOf(grid), floor)]!);
      }
    }
  });
  if (seen.size === 0) return undefined;
  if (seen.has("mixed")) return "mixed";
  const tuplet: Subdivision | null = seen.has("sextuplet") ? "sextuplet" : seen.has("triplet") ? "triplet" : null;
  const straight: Subdivision | null = seen.has("sixteenth") ? "sixteenth" : seen.has("eighth") ? "eighth" : seen.has("quarter") ? "quarter" : null;
  // Eighths and quarters under a triplet fill do not make it mixed: the triplet is what the chart adds. Sixteenths do.
  if (tuplet) return straight === "sixteenth" ? "mixed" : tuplet;
  return straight ?? undefined;
}

/**
 * A chart with the tags the app works out from its own notes, which is what a
 * save writes (M3-9.1). One place, so the editor's preview, a photo draft and
 * the check for unsaved work all see the same chart.
 *
 * Recomputed rather than kept: a chart that gains a kick has gained a foot,
 * a chart that gains a sixteenth is counted in sixteenths, and a stale tag is
 * worse than none. A chart that already names its limbs and its subdivision
 * and still plays the same ones is handed back untouched.
 */
export function withDerivedTags(chart: Chart): Chart {
  const limbs = limbsOf(chart.bars);
  const subdivision = subdivisionOf(chart);
  const { limbs: staleLimbs, subdivision: staleSubdivision, ...rest } = chart.tags ?? {};
  // A chart whose notes were all deleted names no limbs and counts in nothing: the old tags go with them rather than staying on.
  const tags: NonNullable<Chart["tags"]> = { ...rest };
  if (limbs.length) tags.limbs = limbs;
  if (subdivision) tags.subdivision = subdivision;
  if (Object.keys(tags).length) return { ...chart, tags };
  if (staleLimbs === undefined && staleSubdivision === undefined && chart.tags === undefined) return chart;
  const { tags: _dropped, ...bare } = chart;
  return bare;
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
  // Every eighth, or on the triplet grid the first and third cell of each beat: the shuffle hat, which is what
  // switching an eighth bar to triplets gives too.
  const struck = (slot: number) => (resolution === "1/12" ? slot % 3 !== 1 : slot % (resolution === "1/8" ? 1 : 2) === 0);
  const cells: Record<RowId, GridCell[]> = {};
  for (const row of rows) cells[row] = Array.from({ length: slots }, (_, slot) => ({ on: row === hat && struck(slot), art: [] }));
  return { resolution, cells };
}

/** A new chart's grid: one bar of 4/4 eighths with the hi-hat row already filled. */
export const newGrid = (): Grid => ({ rows: [...EDITOR_ROWS], bars: [emptyBar(EDITOR_ROWS, "1/8", "hihat")], voicing: "one" });

/** Turns one cell on or off. An edited slot goes back to staff order, so a remembered order never outlives the notes it described. */
/**
 * A bar that was edited stops claiming to repeat the one before it, and so do
 * the simile bars after it, which claimed to repeat what was just changed. Their
 * stored content is complete, as the format requires, so they simply show it.
 * The editor never writes simile (the notation expert's rule 3.5).
 */
function revealed(grid: Grid, index: number): Grid {
  const bars = grid.bars.map((bar, i) => {
    if (i < index || !bar.extra?.simile) return bar;
    if (i > index && !grid.bars.slice(index + 1, i).every((b) => b.extra?.simile)) return bar;
    return withExtra(bar, { simile: undefined });
  });
  return bars.some((bar, i) => bar !== grid.bars[i]) ? { ...grid, bars } : grid;
}

export function toggleCell(grid: Grid, index: number, row: RowId, slot: number): Grid {
  return mapBar(revealed(grid, index), index, (bar) => {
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
  return mapBar(revealed(grid, index), index, (bar) => {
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
  return mapBar(revealed(grid, index), index, (bar) => {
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

/**
 * Cells a beat on each grid in a simple meter, and where a cell goes when the
 * grid changes to or from triplets (M3-59): the beat stays the beat, and the
 * half of the beat and the third cell of a triplet swap places, because
 * "shuffle it" is what a drummer means by taking an eighth bar to triplets and
 * straightening it is the way back. The second cell of a triplet, and the e
 * and a of a sixteenth bar, have no home on the other grid and are dropped.
 */
export const PER_BEAT: Record<Resolution, number> = { "1/8": 2, "1/16": 4, "1/12": 3 };
// A quarter beat throughout: the triplet grid exists in simple meters only, the pad never offers it in six or
// twelve, and a meter change to those straightens every triplet bar first (setTimeSignature).
const SWING: Record<string, Record<number, number>> = {
  "1/8>1/12": { 0: 0, 1: 2 }, "1/16>1/12": { 0: 0, 2: 2 },
  "1/12>1/8": { 0: 0, 2: 1 }, "1/12>1/16": { 0: 0, 2: 2 },
};

/**
 * Switches one bar between eighths, sixteenths and triplets. Between eighths
 * and sixteenths, narrowing keeps what still lands on an eighth; to or from
 * triplets the beat and its half keep their notes and the rest are dropped.
 */
export function setBarResolution(grid: Grid, index: number, resolution: Resolution): Grid {
  if (grid.bars[index]?.resolution === resolution) return grid;
  return mapBar(revealed(grid, index), index, (bar) => {
    const swing = SWING[`${bar.resolution}>${resolution}`];
    const cells: Record<RowId, GridCell[]> = {};
    const order: Record<number, RowId[]> = {};
    if (swing) {
      const from = PER_BEAT[bar.resolution], to = PER_BEAT[resolution];
      const target = (slot: number): number | undefined => {
        const k = swing[slot % from];
        return k === undefined ? undefined : Math.floor(slot / from) * to + k;
      };
      for (const [row, slots] of Object.entries(bar.cells)) {
        const next: GridCell[] = Array.from({ length: (slots.length / from) * to }, () => ({ on: false, art: [] }));
        slots.forEach((cell, slot) => { const t = target(slot); if (t !== undefined) next[t] = copyCell(cell); });
        cells[row] = next;
      }
      for (const [slot, rows] of Object.entries(bar.order ?? {})) { const t = target(Number(slot)); if (t !== undefined) order[t] = rows; }
    } else {
      const widen = resolution === "1/16";
      for (const [row, slots] of Object.entries(bar.cells)) {
        cells[row] = widen
          ? slots.flatMap((cell) => [copyCell(cell), { on: false, art: [] as Articulation[] }])
          : slots.filter((_, i) => i % 2 === 0).map(copyCell);
      }
      for (const [slot, rows] of Object.entries(bar.order ?? {})) {
        const at = Number(slot);
        if (widen) order[at * 2] = rows;
        else if (at % 2 === 0) order[at / 2] = rows;
      }
    }
    // The recorded spelling was about the old unit, so it does not survive a change
    // of unit: writing every note at the new one is not what the author chose.
    const { uniform: _drop, ...rest } = bar;
    return withOrder({ ...rest, resolution, cells }, order);
  });
}

/** Adds a bar after the one named, filled like a new chart's bar. */
export function addBar(grid: Grid, after: number, ts: TimeSignature = { num: 4, den: 4 }): Grid {
  const at = Math.min(Math.max(after, -1), grid.bars.length - 1);
  const like = grid.bars[at] ?? grid.bars[grid.bars.length - 1];
  const bar = emptyBar(grid.rows, like?.resolution ?? "1/8", hatRow(grid), ts);
  const bars = [...grid.bars];
  bars.splice(at + 1, 0, bar);
  return { ...grid, bars };
}

/** Removes a bar. The last bar stays: a chart with no bars is not a chart. */
export function deleteBar(grid: Grid, index: number): Grid {
  if (grid.bars.length <= 1) return grid;
  const gone = grid.bars[index]!;
  // The simile bars after the deleted one claimed to repeat it; they show what they hold.
  const shown = revealed(grid, index).bars;
  const bars = shown.filter((_, i) => i !== index);
  // The notation expert's rule 3.4: a start moves to the next bar of its passage, an end
  // moves back to the previous bar of its passage, a one-bar passage goes with the bar.
  // The result always passes rule 6; the validator never gets an orphan to catch.
  const start = gone.extra?.repeatStart, end = gone.extra?.repeatEnd;
  // The next bar takes the start even when it is the passage's end: a one-bar passage carries both marks.
  if (start && !end && index < bars.length) bars[index] = withExtra(bars[index]!, { repeatStart: true });
  if (end && !start && index > 0 && !bars[index - 1]!.extra?.repeatEnd) bars[index - 1] = withExtra(bars[index - 1]!, { repeatEnd: end });
  return { ...grid, bars };
}

// ---- Repeats -------------------------------------------------------------

/** The most times a repeated passage plays, on the drum-coach's ruling; the format's floor is 2. */
export const REPEAT_MIN = 2;
export const REPEAT_MAX = 8;

/** A bar with some of its extra fields set, or dropped where the value is undefined; an empty extra is no extra. */
function withExtra(bar: GridBar, changes: Partial<BarExtra>): GridBar {
  const extra: Record<string, unknown> = { ...(bar.extra ?? {}) };
  for (const [key, value] of Object.entries(changes)) {
    if (value === undefined) delete extra[key];
    else extra[key] = value;
  }
  const { extra: _dropped, ...rest } = bar;
  return Object.keys(extra).length ? { ...rest, extra: extra as BarExtra } : rest;
}

/**
 * The two repeat marks a teacher writes (M3-5, the drum-coach's ruling): "repeat
 * from here" on one bar and "repeat to here, played N times" on a later one. The
 * format's `repeatEnd` is the total count and 2 prints as dots alone, which is
 * what a teacher inks around a two-bar beat; a number appears above 2. Endings
 * are not offered: "three times then the fill" is written out as four bars.
 */
/** A repeated passage: where it starts, where it ends (null while the teacher has only placed the start), and the count. */
export interface Passage { start: number; end: number | null; count: number }

/** The passages of a grid by one scan: a start opens, an end closes. They never nest or overlap (rule 3.3). */
export function passages(grid: Grid): Passage[] {
  const out: Passage[] = [];
  let open: Passage | null = null;
  grid.bars.forEach((bar, i) => {
    if (bar.extra?.repeatStart) { open = { start: i, end: null, count: REPEAT_MIN }; out.push(open); }
    if (bar.extra?.repeatEnd) {
      if (open) { open.end = i; open.count = bar.extra.repeatEnd; open = null; }
      else out.push({ start: 0, end: i, count: bar.extra.repeatEnd });
    }
  });
  return out;
}

/** Whether a bar may take each sign: never strictly inside another passage, so passages never nest. */
/**
 * A passage as one line (M3-72, the drum-coach's ask): "Repeat bars 1 to 8, play 2
 * times", edited by steppers rather than by a mark under each bar. The passage at
 * `index` in `passages(grid)` is rewritten to `next`, clamped inside the chart and
 * outside its neighbours so passages never nest or overlap, or removed with null.
 */
export function setPassage(grid: Grid, index: number, next: { start: number; end: number; count: number } | null): Grid {
  const all = passages(grid);
  const p = all[index];
  if (!p) return grid;
  let out = mapBar(grid, p.start, (bar) => withExtra(bar, { repeatStart: undefined }));
  if (p.end !== null) out = mapBar(out, p.end, (bar) => withExtra(bar, { repeatEnd: undefined }));
  if (!next) return out;
  const lo = index > 0 ? (all[index - 1]!.end ?? all[index - 1]!.start) + 1 : 0;
  const hi = index + 1 < all.length ? all[index + 1]!.start - 1 : grid.bars.length - 1;
  if (lo > hi) return out;
  const start = Math.min(hi, Math.max(lo, Math.round(next.start)));
  const end = Math.min(hi, Math.max(start, Math.round(next.end)));
  const count = Math.min(REPEAT_MAX, Math.max(REPEAT_MIN, Math.round(next.count)));
  out = mapBar(out, start, (bar) => withExtra(bar, { repeatStart: true }));
  return mapBar(out, end, (bar) => withExtra(bar, { repeatEnd: count }));
}

/** A new passage over the bars after the last one, or the whole chart, played twice; the grid unchanged when no bar is free. */
export function addPassage(grid: Grid): Grid {
  const all = passages(grid);
  const last = all[all.length - 1];
  const start = last ? (last.end ?? last.start) + 1 : 0;
  if (start > grid.bars.length - 1) return grid;
  let out = mapBar(grid, start, (bar) => withExtra(bar, { repeatStart: true }));
  return mapBar(out, grid.bars.length - 1, (bar) => withExtra(bar, { repeatEnd: REPEAT_MIN }));
}

export function repeatAllowed(grid: Grid, index: number): { start: boolean; end: boolean } {
  const bar = grid.bars[index];
  const all = passages(grid);
  const closed = all.filter((p): p is Passage & { end: number } => p.end !== null);
  // A start the teacher has placed and not yet closed claims every bar after it for its
  // end, so no second start may follow it and no end may sit before it.
  const open = all.find((p) => p.end === null);
  return {
    start: !!bar?.extra?.repeatStart || (!closed.some((p) => p.start < index && index <= p.end) && !(open && index > open.start)),
    end: !!bar?.extra?.repeatEnd || (!closed.some((p) => p.start <= index && index < p.end) && !(open && index < open.start)),
  };
}

/** The passage a bar belongs to, by its start or its end. */
const passageAt = (grid: Grid, index: number): Passage | undefined => passages(grid).find((p) => p.start === index || p.end === index);

/**
 * "Repeat from here". Off takes the passage's end with it: the two signs are one
 * object in the editor even though the format stores two flags (rule 3.3).
 */
export function setRepeatStart(grid: Grid, index: number, on: boolean): Grid {
  if (!on) {
    const passage = passageAt(grid, index);
    let next = mapBar(grid, index, (bar) => withExtra(bar, { repeatStart: undefined }));
    if (passage?.start === index && passage.end !== null) next = mapBar(next, passage.end, (bar) => withExtra(bar, { repeatEnd: undefined }));
    return next;
  }
  if (!repeatAllowed(grid, index).start) return grid;
  return mapBar(grid, index, (bar) => withExtra(bar, { repeatStart: true }));
}

/**
 * "Repeat to here", `count` times, or off with null, which takes the start with
 * it. A passage needs a start: when no start stands open before this bar, the
 * start is written on the bar after the previous passage, or on bar 1, so what
 * is stored always says where the repeat begins (rule 6) and the teacher sees it.
 */
export function setRepeatEnd(grid: Grid, index: number, count: number | null): Grid {
  if (count === null) {
    const passage = passageAt(grid, index);
    let next = mapBar(grid, index, (bar) => withExtra(bar, { repeatEnd: undefined }));
    if (passage?.end === index) next = mapBar(next, passage.start, (bar) => withExtra(bar, { repeatStart: undefined }));
    return next;
  }
  if (!repeatAllowed(grid, index).end) return grid;
  const times = Math.min(REPEAT_MAX, Math.max(REPEAT_MIN, Math.round(count)));
  let next = mapBar(grid, index, (bar) => withExtra(bar, { repeatEnd: times }));
  let from = 0;
  for (let i = index - 1; i >= 0; i--) if (next.bars[i]!.extra?.repeatEnd) { from = i + 1; break; }
  const started = next.bars.slice(from, index + 1).some((bar) => bar.extra?.repeatStart);
  if (!started) next = mapBar(next, from, (bar) => withExtra(bar, { repeatStart: true }));
  return next;
}

// ---- Meters --------------------------------------------------------------

/**
 * The meters the editor writes, in the order the control shows them, on the
 * drum-coach's ruling: 4/4 for nearly everything, then the slow ballad in six,
 * the waltz, and the slow blues in twelve. The editor also reads 2/4, which
 * the notation supports cleanly, but never offers it: a teacher writes 2/4 as
 * a short bar inside a 4/4 chart, which is a per-bar change this cut does not
 * make. 5/4 and 7/8 are refused until there is a control for their grouping.
 */
export const METER_OPTIONS: TimeSignature[] = [{ num: 4, den: 4 }, { num: 3, den: 4 }, { num: 6, den: 8 }, { num: 12, den: 8 }];
const ACCEPTED_METERS: TimeSignature[] = [...METER_OPTIONS, { num: 2, den: 4 }];

export const meterLabel = (ts: TimeSignature): string => `${ts.num}/${ts.den}`;
export const sameMeter = (a: TimeSignature, b: TimeSignature): boolean => a.num === b.num && a.den === b.den;

/**
 * One meter for the whole chart, never per bar. Every bar is re-slotted at its
 * own resolution: the leading slots are kept, the rest padded with empty cells,
 * and the recorded spelling dropped, as a change of resolution does. The tempo
 * follows the meter (rule 1.5): 6/8 and 12/8 count dotted quarters, keeping the
 * number, and a simple meter counts plain quarters again.
 */
export function setTimeSignature(grid: Grid, meta: GridMeta, ts: TimeSignature): { grid: Grid; meta: GridMeta } {
  // A triplet bar has no place in six or twelve, where the beat is already three eighths: it goes back to eighths first.
  const straight = isCompound(ts) ? grid.bars.reduce((g, bar, i) => (bar.resolution === "1/12" ? setBarResolution(g, i, "1/8") : g), grid) : grid;
  const bars = straight.bars.map((bar) => {
    const slots = slotCount(ts, bar.resolution);
    const cells: Record<RowId, GridCell[]> = {};
    for (const [row, had] of Object.entries(bar.cells)) cells[row] = Array.from({ length: slots }, (_, i) => (had[i] ? copyCell(had[i]!) : { on: false, art: [] }));
    const order: Record<number, RowId[]> = {};
    for (const [slot, rows] of Object.entries(bar.order ?? {})) if (Number(slot) < slots) order[Number(slot)] = rows;
    const { uniform: _drop, ...rest } = bar;
    // One meter for the chart: a bar-level meter a chart arrived with would otherwise be written back under the new slot count.
    return withOrder(withExtra({ ...rest, cells }, { timeSignature: undefined }), order);
  });
  // The number is kept between the plain quarter and the dotted quarter, which is what a
  // teacher means by "the same tempo"; any other unit is converted so the speed survives.
  const mark = tempoMarkOf(meta.tempo);
  const plainUnit = mark.unit === "1/4" && mark.dots <= 1;
  const { unit: _u, dots: _d, ...plain } = meta.tempo ?? { bpm: mark.bpm };
  const bpm = plainUnit ? plain.bpm : Math.max(1, Math.round(quarterBpm(mark) / (isCompound(ts) ? 1.5 : 1)));
  const tempo = isCompound(ts) ? { ...plain, bpm, unit: "1/4" as const, dots: 1 } : { ...plain, bpm };
  return { grid: { ...grid, bars }, meta: { ...meta, timeSignature: { num: ts.num, den: ts.den }, tempo } };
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
  // Spread, never a fresh literal: a literal drops every field the Grid grows later,
  // and dropping `voicing` would put the feet back on the hands' stems on one tap.
  return { ...grid, rows, bars };
}
