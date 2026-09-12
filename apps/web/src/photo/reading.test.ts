import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import type { Chart } from "@barline/chart-schema";
import { validateChart } from "barline-engrave";
import { gridFromChart, roundTrip } from "../editor/grid";
import { validatePrivateChartRecord } from "../sync/records";
import { DRAFT_REFUSED, checkDraft, draftFromReading, draftRows, draftTempo, gridFromReading, uncertainBarsOf, validatePhotoReading, withUncertainBars, type PhotoBar, type PhotoReading } from "./reading";

/**
 * The reply becomes a chart with the editor's own rule: the grid the API
 * would answer for the teacher's sheet must come back as the fixture, bar
 * for bar, and open in the editor unchanged. Then every way a reply can be
 * off the shape, and what a draft carries.
 */

const TEACHER = JSON.parse(readFileSync(new URL("../../../../packages/chart-schema/fixtures/teacher-beats.chart.json", import.meta.url), "utf8")) as Chart;
const ID = "22222222-0000-0000-0000-000000000002";
const NOW = 1_700_000_000_000;

/** The teacher's six bars as the API answers them: one string per struck row. */
const KICKS = ["x...x...", "x...xx..", "xx..xx..", "x..xx...", "x.x.x.x.", "x..x.x.."];
const teacherBars = (): PhotoBar[] => KICKS.map((kick, i) => ({ label: `Beat ${i + 1}`, resolution: "1/8", rows: { hihat: "xxxxxxxx", snare: "..x...x.", kick }, marks: [] }));
const teacherReading = (over: Partial<PhotoReading> = {}): PhotoReading => ({
  grid: { meter: { num: 4, den: 4 }, twoVoices: false, bars: teacherBars() },
  title: "The money beat and five kick variations",
  bpm: 80,
  uncertainBars: [4],
  costCents: 4,
  ...over,
});

describe("the teacher's sheet, read as a grid", () => {
  it("comes back as the fixture bar for bar, through the editor's own rule", () => {
    const record = draftFromReading(teacherReading(), ID, NOW);
    expect(record.chart.bars).toEqual(TEACHER.bars);
    expect(record.chart.tempo).toEqual({ bpm: 80 });
    expect(record.chart.timeSignature).toEqual({ num: 4, den: 4 });
    expect(record.title).toBe("The money beat and five kick variations");
    expect(record.rightsSource).toBe("imported");
    expect(record.chart.rights).toEqual({ source: "imported", status: "private" });
    expect(record.chart.x).toEqual({ import: { source: "photo", uncertainBars: [4] } });
    expect(validateChart(record.chart)).toEqual([]);
  });

  it("opens in the editor as itself: reading it and writing it back changes nothing", () => {
    const record = draftFromReading(teacherReading(), ID, NOW);
    const trip = roundTrip(record.chart);
    expect(trip.ok && trip.same).toBe(true);
    // The same rows and the same struck cells as the grid the reply described. The editor's read also
    // recovers that every attack was written at the bar's own unit (`uniform`), which is the chart
    // saying what it was written as; the cells are what the reply carried.
    const read = gridFromChart(record.chart);
    const mine = gridFromReading(teacherReading().grid);
    expect(read.ok && read.grid.rows).toEqual(mine.rows);
    expect(read.ok && read.grid.bars.map((b) => b.cells)).toEqual(mine.bars.map((b) => b.cells));
    expect(read.ok && read.grid.bars.map((b) => b.label)).toEqual(mine.bars.map((b) => b.label));
  });

  it("passes the record validator with x.import kept, which is what the editor saves back", () => {
    const record = validatePrivateChartRecord(draftFromReading(teacherReading(), ID, NOW));
    expect(record).not.toBeNull();
    expect(record!.chart.x).toEqual({ import: { source: "photo", uncertainBars: [4] } });
  });

  it("checkDraft hands the record over, and refuses in the editor's words when the chart cannot open", () => {
    const ok = checkDraft(teacherReading(), ID, NOW);
    expect(ok.ok).toBe(true);
    expect(ok.ok && ok.record.id).toBe(ID);
    // The editor's own line, and the bar where the reason was found. A reading the API bounded cannot
    // produce either of these; they are what a broken reply meets, and the teacher reads a plain sentence.
    const noBars = checkDraft(teacherReading({ grid: { meter: { num: 4, den: 4 }, twoVoices: false, bars: [] } }), ID, NOW);
    expect(noBars).toEqual({ ok: false, line: "This chart uses notation the editor cannot edit yet: it has no bars." });
    const overTitle = checkDraft(teacherReading({ title: "x".repeat(121) }), ID, NOW);
    expect(overTitle).toEqual({ ok: false, line: DRAFT_REFUSED });
  });
});

describe("a draft's title, tempo and rows", () => {
  it("uses the auto title when the sheet has no heading, so the naming ask fires on Save", () => {
    expect(draftFromReading(teacherReading({ title: null }), ID, NOW).title).toBe("New chart");
  });

  it("writes the tempo in the unit the meter wants, and the defaults the coach ruled", () => {
    expect(draftTempo({ num: 4, den: 4 }, 96)).toEqual({ bpm: 96 });
    expect(draftTempo({ num: 4, den: 4 }, null)).toEqual({ bpm: 80 });
    expect(draftTempo({ num: 6, den: 8 }, 64)).toEqual({ bpm: 64, unit: "1/4", dots: 1 });
    expect(draftTempo({ num: 12, den: 8 }, null)).toEqual({ bpm: 60, unit: "1/4", dots: 1 });
  });

  it("shows the ride in the hi-hat row's place when the sheet plays a ride and no hats, and the foot row only with two voices", () => {
    const ride: PhotoBar = { resolution: "1/8", rows: { ride: "x.x.x.x.", kick: "x...x...", snare: "..x...x." }, marks: [] };
    expect(draftRows({ meter: { num: 4, den: 4 }, twoVoices: false, bars: [ride] })).toEqual(["crash", "ride", "tom1", "snare", "floor", "kick"]);
    expect(draftRows({ meter: { num: 4, den: 4 }, twoVoices: true, bars: [ride] })).toEqual(["crash", "ride", "tom1", "snare", "floor", "kick", "hhfoot"]);
    const both: PhotoBar = { resolution: "1/8", rows: { ride: "x.x.x.x.", hihat: ".x.x.x.x" }, marks: [] };
    expect(draftRows({ meter: { num: 4, den: 4 }, twoVoices: false, bars: [both] })).toEqual(["crash", "hihat", "ride", "tom1", "snare", "floor", "kick"]);
  });

  it("writes two voices, marks and sticking where the reply has them, and drops a mark that cannot sit on its row", () => {
    const bar: PhotoBar = {
      resolution: "1/16",
      rows: { hihat: "x.x.x.x.x.x.x.x.", snare: "....x.......x...", kick: "x.........x.x...", hhfoot: "..x...x...x...x." },
      marks: [
        { row: "hihat", slot: 0, mark: "open" }, { row: "snare", slot: 4, mark: "accent" }, { row: "snare", slot: 4, mark: "R" },
        { row: "kick", slot: 0, mark: "open" }, { row: "hihat", slot: 2, mark: "ghost" }, { row: "snare", slot: 12, mark: "crossStick" },
      ],
    };
    const record = draftFromReading(teacherReading({ grid: { meter: { num: 4, den: 4 }, twoVoices: true, bars: [bar] }, uncertainBars: [] }), ID, NOW);
    expect(validateChart(record.chart)).toEqual([]);
    const [up, down] = record.chart.bars[0]!.voices;
    expect(up!.stem).toBe("up");
    expect(down!.stem).toBe("down");
    const notes = (up!.events as { notes?: { drum: string; art?: string[]; sticking?: string }[] }[]).flatMap((e) => e.notes ?? []);
    expect(notes.find((n) => n.drum === "hihat" && n.art)).toEqual({ drum: "hihat", art: ["open"] });
    expect(notes.find((n) => n.drum === "snare" && n.sticking)).toEqual({ drum: "snare", art: ["accent"], sticking: "R" });
    expect(notes.some((n) => n.drum === "hihat" && n.art?.includes("ghost"))).toBe(false);
    expect(notes.filter((n) => n.drum === "snare").at(-1)).toEqual({ drum: "snare", art: ["crossStick"] });
    const feet = (down!.events as { notes?: { drum: string; art?: string[] }[] }[]).flatMap((e) => e.notes ?? []);
    expect(feet.map((n) => n.drum)).toEqual(["kick", "hhfoot", "hhfoot", "kick", "hhfoot", "kick", "hhfoot"]);
    expect(feet[0]!.art).toBeUndefined();
    expect(gridFromChart(record.chart).ok).toBe(true);
  });

  it("carries the repeats the reply names, and the chart still validates", () => {
    const bars = teacherBars();
    bars[0]!.repeatStart = true;
    bars[5]!.repeatEnd = 4;
    const record = draftFromReading(teacherReading({ grid: { meter: { num: 4, den: 4 }, twoVoices: false, bars } }), ID, NOW);
    expect(record.chart.bars[0]!.repeatStart).toBe(true);
    expect(record.chart.bars[5]!.repeatEnd).toBe(4);
    expect(validateChart(record.chart)).toEqual([]);
  });
});

describe("validatePhotoReading", () => {
  const good = () => JSON.parse(JSON.stringify(teacherReading())) as Record<string, unknown>;

  it("keeps a good reply, trims the title and sorts the uncertain bars", () => {
    const reply = good();
    reply.title = "  Six beats ";
    reply.uncertainBars = [5, 1, 1];
    const reading = validatePhotoReading(reply)!;
    expect(reading.title).toBe("Six beats");
    expect(reading.uncertainBars).toEqual([1, 5]);
    expect(reading.grid.bars).toHaveLength(6);
    expect(reading.grid.bars[0]).toEqual({ label: "Beat 1", resolution: "1/8", rows: { hihat: "xxxxxxxx", snare: "..x...x.", kick: "x...x..." }, marks: [] });
  });

  it("reads a null title and tempo as none, and an empty heading as none", () => {
    const reply = good();
    reply.title = null;
    reply.bpm = null;
    expect(validatePhotoReading(reply)).toMatchObject({ title: null, bpm: null });
    reply.title = "   ";
    expect(validatePhotoReading(reply)!.title).toBeNull();
  });

  it("drops a reply that is off the shape, field by field", () => {
    const bad = (mutate: (r: Record<string, unknown>) => void): PhotoReading | null => { const r = good(); mutate(r); return validatePhotoReading(r); };
    const bar = (r: Record<string, unknown>, i = 0) => ((r.grid as { bars: Record<string, unknown>[] }).bars[i]!);
    expect(validatePhotoReading(null)).toBeNull();
    expect(validatePhotoReading("grid")).toBeNull();
    expect(bad((r) => { (r.grid as Record<string, unknown>).meter = { num: 5, den: 4 }; })).toBeNull();
    expect(bad((r) => { (r.grid as Record<string, unknown>).bars = []; })).toBeNull();
    expect(bad((r) => { (r.grid as Record<string, unknown>).bars = Array.from({ length: 33 }, () => bar(good())); })).toBeNull();
    expect(bad((r) => { (r.grid as Record<string, unknown>).twoVoices = "no"; })).toBeNull();
    expect(bad((r) => { bar(r).resolution = "1/32"; })).toBeNull();
    expect(bad((r) => { (bar(r).rows as Record<string, string>).kick = "x...x.."; })).toBeNull(); // seven slots in 4/4 eighths
    expect(bad((r) => { (bar(r).rows as Record<string, string>).kick = "x...o..."; })).toBeNull(); // not x or dot
    expect(bad((r) => { (bar(r).rows as Record<string, string>).cowbell = "x.x.x.x."; })).toBeNull(); // no such row
    expect(bad((r) => { bar(r).marks = [{ row: "snare", slot: 0, mark: "accent" }]; })).toBeNull(); // not struck there
    expect(bad((r) => { bar(r).marks = [{ row: "snare", slot: 2, mark: "marcato" }]; })).toBeNull(); // not a mark the editor has
    expect(bad((r) => { bar(r).marks = [{ row: "snare", slot: 9, mark: "accent" }]; })).toBeNull(); // off the bar
    expect(bad((r) => { bar(r).marks = [{ row: "snare", slot: 2, mark: "accent" }, { row: "snare", slot: 2, mark: "accent" }]; })).toBeNull(); // the same mark twice on one note
    expect(bad((r) => { bar(r).label = "x".repeat(41); })).toBeNull();
    expect(bad((r) => { bar(r).repeatEnd = 9; })).toBeNull();
    expect(bad((r) => { r.title = "x".repeat(121); })).toBeNull();
    expect(bad((r) => { r.bpm = 20; })).toBeNull();
    expect(bad((r) => { r.bpm = 80.5; })).toBeNull();
    expect(bad((r) => { r.uncertainBars = [6]; })).toBeNull(); // past the last bar
    expect(bad((r) => { r.uncertainBars = "4"; })).toBeNull();
    expect(bad((r) => { r.costCents = -1; })).toBeNull();
    // And the good one still passes, so the checks above failed for their own reasons.
    expect(bad(() => undefined)).not.toBeNull();
  });

  it("lets marks that cannot both be true of one note give way rather than writing both", () => {
    // The schema draws whatever it is given, so a hi-hat that is open and closed at once has to be
    // settled here: the last mark read wins, as a tap in the editor's own palette does.
    const both = teacherReading();
    both.grid.bars[0]!.marks = [{ row: "hihat", slot: 0, mark: "open" }, { row: "hihat", slot: 0, mark: "closed" }];
    const record = draftFromReading(both, ID, NOW);
    const first = (record.chart.bars[0]!.voices[0]!.events as { notes?: { drum: string; art?: string[] }[] }[])[0]!.notes!.find((n) => n.drum === "hihat")!;
    expect(first.art).toEqual(["closed"]);
    expect(validateChart(record.chart)).toEqual([]);
    const accent = teacherReading();
    accent.grid.bars[0]!.marks = [{ row: "snare", slot: 2, mark: "ghost" }, { row: "snare", slot: 2, mark: "accent" }];
    const snare = draftFromReading(accent, ID, NOW).chart.bars[0]!.voices[0]!.events as { notes?: { drum: string; art?: string[] }[] }[];
    expect(snare.flatMap((e) => e.notes ?? []).find((n) => n.drum === "snare")!.art).toEqual(["accent"]);
  });

  it("takes a bar with the repeat fields and a mark with sticking", () => {
    const reply = good();
    const bar = (reply.grid as { bars: Record<string, unknown>[] }).bars[0]!;
    bar.repeatStart = true;
    bar.repeatEnd = 2;
    bar.marks = [{ row: "snare", slot: 2, mark: "L" }];
    expect(validatePhotoReading(reply)!.grid.bars[0]).toMatchObject({ repeatStart: true, repeatEnd: 2, marks: [{ row: "snare", slot: 2, mark: "L" }] });
  });
});

describe("the doubted bars a chart carries", () => {
  it("are read back from x.import and written back on Save, and are nothing for any other chart", () => {
    const record = draftFromReading(teacherReading({ uncertainBars: [1, 4] }), ID, NOW);
    expect(uncertainBarsOf(record.chart)).toEqual([1, 4]);
    const saved = withUncertainBars(record.chart, [4]);
    expect(uncertainBarsOf(saved)).toEqual([4]);
    expect(saved.x).toEqual({ import: { source: "photo", uncertainBars: [4] } });
    expect(uncertainBarsOf(TEACHER)).toEqual([]);
    expect(withUncertainBars(TEACHER, [0])).toBe(TEACHER);
    // An index past the chart's bars, from a hand-edited data file, is ignored.
    expect(uncertainBarsOf({ ...TEACHER, x: { import: { source: "photo", uncertainBars: [1, 99, -1, "2"] } } })).toEqual([1]);
  });
});
