import { describe, expect, it } from "vitest";
import type { Chart, Event } from "@barline/chart-schema";
import { validateChart } from "barline-engrave";
import { CHARTS } from "../charts";
import { newChartDocument } from "../myCharts";
import {
  EDITOR_REFUSAL,
  addBar,
  chartFromGrid,
  gridFromChart,
  newGrid,
  roundTrip,
  setVoicing,
  wantsTwoVoices,
  editorRows,
  setBarLabel,
  setBarResolution,
  setRepeatEnd,
  setRepeatStart,
  deleteBar,
  setCellArt,
  swapHatRow,
  toggleCell,
  type Grid,
  type GridMeta,
} from "./grid";
import teacherBeats from "../../../../packages/chart-schema/fixtures/teacher-beats.chart.json";

const TEACHER = teacherBeats as unknown as Chart;

/** The charts the notation expert named: chart to grid to chart must be the same document. */
const ROUND_TRIP = [
  "1-crash-on-one-two-bar-phrase",
  "1-eighth-note-kick-and-of-2",
  "1-four-on-the-floor",
  "1-quarter-note-hats",
  "1-ride-beat-hihat-foot",
  "2-four-bar-groove-snare-floor-fill",
  "2-half-time-snare-on-3",
  "2-kick-doubles-groove",
  "2-open-hihat-and-of-4",
  "4-linear-funk",
];

/** A catalogue chart by the slug of its file, which is the tail of its title-free id in the library. */
const bySlug = (slug: string): Chart => {
  const found = CATALOGUE[slug];
  if (!found) throw new Error(`no catalogue chart ${slug}`);
  return found;
};

const files = import.meta.glob<Chart>("../../../../packages/chart-schema/fixtures/catalogue/*.chart.json", { eager: true, import: "default" });
const CATALOGUE: Record<string, Chart> = Object.fromEntries(
  Object.entries(files).map(([path, chart]) => [path.split("/").pop()!.replace(".chart.json", ""), chart]),
);

/** A bar's events written the short way, for reading a rule table at a glance. */
const shorthand = (chart: Chart, bar = 0): string[] =>
  (chart.bars[bar]!.voices[0]!.events as Event[]).map((e) => {
    const value = e.dur + (e.dots ? ".".repeat(e.dots) : "");
    return e.rest ? `${value} rest` : `${value} ${(e.notes ?? []).map((n) => n.drum).join("+")}`;
  });

const META: GridMeta = { schemaVersion: "1.0", id: "test", title: "Test", tempo: { bpm: 80 }, timeSignature: { num: 4, den: 4 }, rights: { source: "original", status: "private" } };

/** A one-bar grid at a resolution with the given slots struck on one row, hats cleared. */
function bar(resolution: "1/8" | "1/16", hits: Record<string, number[]>): Grid {
  let grid = setBarResolution(newGrid(), 0, resolution);
  const slots = grid.bars[0]!.cells.hihat!.length;
  for (let slot = 0; slot < slots; slot++) if (grid.bars[0]!.cells.hihat![slot]!.on) grid = toggleCell(grid, 0, "hihat", slot);
  for (const [row, at] of Object.entries(hits)) for (const slot of at) grid = toggleCell(grid, 0, row, slot);
  return grid;
}

describe("chart to grid to chart", () => {
  it("is the same document for the teacher's lesson sheet", () => {
    const trip = roundTrip(TEACHER);
    expect(trip.ok).toBe(true);
    if (!trip.ok) return;
    expect(trip.chart).toEqual(TEACHER);
    expect(trip.same).toBe(true);
  });

  for (const slug of ROUND_TRIP) {
    it(`is the same document for ${slug}`, () => {
      const chart = bySlug(slug);
      const trip = roundTrip(chart);
      expect(trip.ok).toBe(true);
      if (!trip.ok) return;
      expect(trip.chart).toEqual(chart);
      expect(trip.same).toBe(true);
    });
  }

  it("passes the bar's own fields through untouched", () => {
    const chart = bySlug("2-four-bar-groove-snare-floor-fill");
    const read = gridFromChart(chart);
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    expect(read.grid.bars[0]!.label).toBe("Groove");
    expect(read.grid.bars[0]!.extra).toEqual({ repeatStart: true });
    expect(read.grid.bars[1]!.extra).toEqual({ simile: true });
    expect(read.grid.bars[3]!.extra).toEqual({ text: "fill on 4", repeatEnd: 2 });
    const back = chartFromGrid(read.grid, read.meta);
    expect(back.bars[3]!.text).toBe("fill on 4");
    expect(back.bars[3]!.repeatEnd).toBe(2);
    expect(back.bars[1]!.simile).toBe(true);
  });

  it("reads the bar that mixes eighths with a sixteenth fill at sixteenths, and the plain bars at eighths", () => {
    const read = gridFromChart(bySlug("2-four-bar-groove-snare-floor-fill"));
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    expect(read.grid.bars.map((b) => b.resolution)).toEqual(["1/8", "1/8", "1/8", "1/16"]);
  });

  it("gives the ride chart a ride row in place of the hi-hat row, and keeps the hi-hat foot", () => {
    const read = gridFromChart(bySlug("1-ride-beat-hihat-foot"));
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    expect(read.grid.rows).toEqual(["crash", "ride", "tom1", "snare", "floor", "kick", "hhfoot"]);
  });

  it("keeps a note order a chart wrote that is not staff order", () => {
    const chart = bySlug("1-four-on-the-floor");
    const read = gridFromChart(chart);
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    // This chart writes the kick before the snare; the round trip may not quietly reorder it.
    expect(read.grid.bars[0]!.order).toEqual({ 2: ["hihat", "kick", "snare"], 6: ["hihat", "kick", "snare"] });
    expect(chartFromGrid(read.grid, read.meta)).toEqual(chart);
  });

  it("every chart it writes passes the eight rules", () => {
    for (const slug of ROUND_TRIP) {
      const read = gridFromChart(bySlug(slug));
      expect(read.ok).toBe(true);
      if (!read.ok) continue;
      expect(validateChart(chartFromGrid(read.grid, read.meta))).toEqual([]);
    }
    const teacher = gridFromChart(TEACHER);
    expect(teacher.ok && validateChart(chartFromGrid(teacher.grid, teacher.meta))).toEqual([]);
  });
});

describe("refusing what the editor cannot edit", () => {
  const refusal = (chart: Chart) => {
    const read = gridFromChart(chart);
    expect(read.ok).toBe(false);
    return read.ok ? null : read;
  };
  const oneBar = (events: Event[]): Chart => ({ ...(META as Chart), bars: [{ voices: [{ stem: "up", events }] }] });

  it("refuses a down voice that is not the feet, rather than moving the drum", () => {
    // `stem` belongs to the voice, not the drum, and the chart model lets an author
    // put a floor tom ostinato on down stems. Coercing it into the up voice on save
    // would move a drum somebody put there on purpose.
    const chart: Chart = {
      ...(META as Chart),
      bars: [{ voices: [
        { stem: "up", events: [{ dur: "1/1", rest: true }] },
        { stem: "down", events: [{ dur: "1/4", notes: [{ drum: "floor" }] }, { dur: "1/2", rest: true }, { dur: "1/4", rest: true }] },
      ] }],
    };
    const out = refusal(chart);
    expect(out?.reason).toBe("voicing");
    expect(out?.message).toContain("floor");
  });

  const twoVoiceBar = (up: Event[], down: Event[], upStem: "up" | "down" = "up") =>
    ({ ...(META as Chart), bars: [{ voices: [{ stem: upStem, events: up }, { stem: "down" as const, events: down }] }] } as Chart);
  const whole: Event[] = [{ dur: "1/1", rest: true }];

  it("refuses two voices that are not one stem up and one stem down", () => {
    const out = refusal(twoVoiceBar(whole, whole, "down"));
    expect(out?.reason).toBe("voicing");
    expect(out?.message).toContain("one stem up and one stem down");
  });

  it("refuses a foot written on up stems while a down voice exists", () => {
    // The hands' beam would claim the kick, which is the lie two voices remove.
    const out = refusal(twoVoiceBar([{ dur: "1/4", notes: [{ drum: "kick" }] }, { dur: "1/2", rest: true }, { dur: "1/4", rest: true }], whole));
    expect(out?.reason).toBe("voicing");
    expect(out?.message).toContain("kick");
  });

  it("refuses a third voice rather than dropping it", () => {
    const chart: Chart = { ...(META as Chart), bars: [{ voices: [
      { stem: "up", events: whole }, { stem: "down", events: whole }, { stem: "up", events: whole },
    ] }] } as Chart;
    const out = refusal(chart);
    expect(out?.reason).toBe("voices");
    expect(out?.message).toContain("more than two voices");
  });

  it("refuses a chart that writes some bars in one voice and some in two", () => {
    const one = { voices: [{ stem: "up" as const, events: [{ dur: "1/1", rest: true }] }] };
    const two = { voices: [
      { stem: "up" as const, events: [{ dur: "1/1", rest: true }] },
      { stem: "down" as const, events: [{ dur: "1/1", rest: true }] },
    ] };
    const out = refusal({ ...(META as Chart), bars: [one, two] } as Chart);
    expect(out?.reason).toBe("voicing");
    expect(out?.message).toContain("some bars are written in one voice and some in two");
  });

  it("refuses a stem-down voice", () => {
    const chart: Chart = { ...(META as Chart), bars: [{ voices: [{ stem: "down", events: [{ dur: "1/1", rest: true }] }] }] };
    expect(refusal(chart)?.reason).toBe("stem");
  });

  it("refuses tuplets", () => {
    const chart: Chart = {
      ...(META as Chart),
      bars: [{ voices: [{ stem: "up", events: [
        { tuplet: { actual: 3, normal: 2, base: "1/8" }, events: [{ dur: "1/8", notes: [{ drum: "snare" }] }, { dur: "1/8", notes: [{ drum: "snare" }] }, { dur: "1/8", notes: [{ drum: "snare" }] }] },
        { dur: "1/4", rest: true }, { dur: "1/4", rest: true }, { dur: "1/4", rest: true },
      ] }] }],
    };
    const out = refusal(chart);
    expect(out?.reason).toBe("tuplet");
    expect(out?.message).toContain("triplets");
  });

  it("refuses ties and tremolo", () => {
    expect(refusal(oneBar([{ dur: "1/2", notes: [{ drum: "crash" }], tie: true }, { dur: "1/2", notes: [{ drum: "crash" }] }]))?.reason).toBe("tie");
    expect(refusal(oneBar([{ dur: "1/1", notes: [{ drum: "snare" }], tremolo: 3 }]))?.reason).toBe("tremolo");
  });

  it("opens sticking rather than refusing it, and hands it back unchanged", () => {
    const chart = oneBar([
      { dur: "1/4", notes: [{ drum: "snare", sticking: "R" }] },
      { dur: "1/4", notes: [{ drum: "snare", sticking: "L" }] },
      { dur: "1/4", notes: [{ drum: "snare", sticking: "R" }] },
      { dur: "1/4", notes: [{ drum: "snare", sticking: "L" }] },
    ]);
    const read = gridFromChart(chart);
    expect("reason" in read).toBe(false);
    if ("reason" in read) return;
    expect(read.grid.bars[0]!.cells.snare!.filter((c) => c.on).map((c) => c.sticking)).toEqual(["R", "L", "R", "L"]);
    const trip = roundTrip(chart);
    expect(trip.ok && trip.same).toBe(true);
  });

  it("keeps sticking through a change of resolution, which is where a copy would drop it", () => {
    // Every cell copy goes through one helper for this reason: eighths to sixteenths
    // and back rebuilds every cell, and a copy that forgot a field would lose the hand.
    const chart = oneBar([
      { dur: "1/4", notes: [{ drum: "snare", sticking: "R" }] },
      { dur: "1/4", notes: [{ drum: "snare", sticking: "L" }] },
      { dur: "1/2", rest: true },
    ]);
    const read = gridFromChart(chart);
    if ("reason" in read) throw new Error("refused");
    const finer = setBarResolution(read.grid, 0, "1/16");
    const back = setBarResolution(finer, 0, "1/8");
    expect(back.bars[0]!.cells.snare!.filter((c) => c.on).map((c) => c.sticking)).toEqual(["R", "L"]);
  });

  it("refuses a mark outside the set it keeps, naming the mark", () => {
    const out = refusal(oneBar([{ dur: "1/1", notes: [{ drum: "snare", art: ["rimshot"] }] }]));
    expect(out?.reason).toBe("articulation");
    expect(out?.message).toBe(`${EDITOR_REFUSAL}: it uses the rimshot mark.`);
  });

  it("refuses a meter the first cut does not write, and anything finer than sixteenths", () => {
    const three = CATALOGUE["2-three-four-beat"]!;
    const out = refusal(three);
    expect(out?.reason).toBe("meter");
    expect(out?.message).toContain("4/4");
    const fine: Chart = { ...(META as Chart), bars: [{ voices: [{ stem: "up", events: [
      { dur: "1/32", notes: [{ drum: "snare" }] }, { dur: "1/32", notes: [{ drum: "snare" }] }, { dur: "1/16", rest: true },
      { dur: "1/8", rest: true }, { dur: "1/4", rest: true }, { dur: "1/4", rest: true }, { dur: "1/4", rest: true },
    ] }] }] };
    expect(refusal(fine)?.reason).toBe("resolution");
  });

  it("refuses the sextuplet chart, which is what the second cut is tested against", () => {
    const out = refusal(CATALOGUE["4-sextuplet-fill"]!);
    expect(out?.message.startsWith(EDITOR_REFUSAL)).toBe(true);
  });

  it("keeps a ghost, a flam and a cross-stick that are already in a chart", () => {
    const chart = oneBar([
      { dur: "1/4", notes: [{ drum: "snare", art: ["ghost"] }] },
      { dur: "1/4", notes: [{ drum: "snare", art: ["flam"] }] },
      { dur: "1/4", notes: [{ drum: "snare", art: ["crossStick"] }] },
      { dur: "1/4", notes: [{ drum: "snare", art: ["accent"] }] },
    ]);
    const read = gridFromChart(chart);
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    expect(read.grid.bars[0]!.cells.snare![0]!.art).toEqual(["ghost"]);
    expect(chartFromGrid(read.grid, read.meta)).toEqual(chart);
  });
});

describe("the note value rule", () => {
  it("writes a dotted eighth for a hit on the beat followed by a hit on the a", () => {
    const grid = bar("1/16", { kick: [0, 3] });
    expect(shorthand(chartFromGrid(grid, META))).toEqual(["1/8. kick", "1/16 kick", "1/4 rest", "1/4 rest", "1/4 rest"]);
  });

  it("writes a sixteenth and an eighth rest for a hit on the e alone", () => {
    const grid = bar("1/16", { kick: [1] });
    expect(shorthand(chartFromGrid(grid, META))).toEqual(["1/16 rest", "1/16 kick", "1/8 rest", "1/4 rest", "1/4 rest", "1/4 rest"]);
  });

  it("writes only a sixteenth from the a, never across the barline of the beat", () => {
    const grid = bar("1/16", { kick: [3, 4] });
    expect(shorthand(chartFromGrid(grid, META))).toEqual(["1/8. rest", "1/16 kick", "1/4 kick", "1/4 rest", "1/4 rest"]);
  });

  it("writes a sixteenth or an eighth from the +, and never past the beat", () => {
    expect(shorthand(chartFromGrid(bar("1/16", { kick: [2] }), META))).toEqual(["1/8 rest", "1/8 kick", "1/4 rest", "1/4 rest", "1/4 rest"]);
    expect(shorthand(chartFromGrid(bar("1/16", { kick: [2, 3] }), META))).toEqual(["1/8 rest", "1/16 kick", "1/16 kick", "1/4 rest", "1/4 rest", "1/4 rest"]);
  });

  it("keeps a voice the chart wrote at one uniform value uniform", () => {
    // A linear groove: every attack one short stroke, and the reader follows an
    // unbroken line of sixteenths between the limbs. Filling to the next note
    // would give four identical strokes four different values.
    const chart = bySlug("4-linear-funk");
    const read = gridFromChart(chart);
    if (!read.ok) throw new Error(read.message);
    expect(read.grid.bars.map((b) => b.uniform)).toEqual([["up", "down"], ["up", "down"]]);
    const feet = (chartFromGrid(read.grid, read.meta).bars[0]!.voices[1]!.events as Event[])
      .map((e) => e.dur + (e.dots ? "." : "") + (e.rest ? " rest" : " kick"));
    expect(feet).toEqual([
      "1/16 kick", "1/16 rest", "1/8 rest", "1/8 rest",
      "1/16 kick", "1/16 rest", "1/8 rest",
      "1/16 kick", "1/16 rest", "1/16 rest",
      "1/16 kick", "1/8 rest",
    ]);
  });

  it("forgets the recorded spelling when the bar's unit changes", () => {
    const read = gridFromChart(bySlug("4-linear-funk"));
    if (!read.ok) throw new Error(read.message);
    // Written at sixteenths; at eighths that value means something else.
    expect(setBarResolution(read.grid, 0, "1/8").bars[0]!.uniform).toBeUndefined();
    expect(setBarResolution(read.grid, 0, "1/16").bars[0]!.uniform).toEqual(["up", "down"]);
  });

  it("does not pin a spelling on a chart that never chose one", () => {
    // Recovered from what the author wrote, so a new chart falls back on the rule.
    expect(newGrid().bars[0]!.uniform).toBeUndefined();
    const read = gridFromChart(bySlug("3-bossa-cross-stick"));
    if (!read.ok) throw new Error(read.message);
    // The bossa's feet mix a dotted quarter with an eighth, so the flag stays off
    // and the dotted quarter is written by the rule.
    expect(read.grid.bars[0]!.uniform).toEqual(["up"]);
  });

  it("writes a dotted quarter from a beat to the and of the next one", () => {
    // The long short bass figure, drawn as one gesture in two symbols rather than
    // as note, gap, note. It stays inside its own half bar and beat 3 keeps its attack.
    expect(shorthand(chartFromGrid(bar("1/8", { kick: [0, 3, 4, 7] }), META)))
      .toEqual(["1/4. kick", "1/8 kick", "1/4. kick", "1/8 kick"]);
  });

  it("takes the extra step only to meet a note, never to fill a gap", () => {
    // A kick on 1 with nothing until beat 3 is a quarter and a quarter rest.
    // Writing it as a dotted quarter and an eighth rest would claim a length
    // nothing asked for, and would move every chart that has ever been saved.
    expect(shorthand(chartFromGrid(bar("1/8", { kick: [0, 4] }), META)))
      .toEqual(["1/4 kick", "1/4 rest", "1/4 kick", "1/4 rest"]);
  });

  it("refuses the dotted quarter from beat 2, which would swallow beat 3", () => {
    expect(shorthand(chartFromGrid(bar("1/8", { kick: [2, 5] }), META)))
      .toEqual(["1/4 rest", "1/4 kick", "1/8 rest", "1/8 kick", "1/4 rest"]);
  });

  it("gives rests no such step: they stop at the beat", () => {
    // Deliberately stricter than notes, and what a publisher prints.
    expect(shorthand(chartFromGrid(bar("1/16", { snare: [3] }), META)))
      .toEqual(["1/8. rest", "1/16 snare", "1/4 rest", "1/4 rest", "1/4 rest"]);
  });

  it("writes a quarter from the beat when the beat is otherwise empty", () => {
    const grid = bar("1/16", { kick: [0, 4, 8, 12] });
    expect(shorthand(chartFromGrid(grid, META))).toEqual(["1/4 kick", "1/4 kick", "1/4 kick", "1/4 kick"]);
  });

  it("fills an empty beat with one quarter rest, never a half rest joining two beats", () => {
    const grid = bar("1/8", { kick: [0] });
    expect(shorthand(chartFromGrid(grid, META))).toEqual(["1/4 kick", "1/4 rest", "1/4 rest", "1/4 rest"]);
  });

  it("writes a wholly empty bar as a single whole rest", () => {
    const grid = bar("1/8", {});
    expect(shorthand(chartFromGrid(grid, META))).toEqual(["1/1 rest"]);
  });

  it("yields eighths, quarters and eighth or quarter rests only on an eighth grid", () => {
    // Beats 2 and 3 are struck on the beat and empty on the +, so each is one quarter note, not an eighth and an eighth rest.
    const grid = bar("1/8", { hihat: [0, 1, 2, 4, 6, 7], kick: [0], snare: [4] });
    expect(shorthand(chartFromGrid(grid, META))).toEqual([
      "1/8 hihat+kick", "1/8 hihat", "1/4 hihat", "1/4 hihat+snare", "1/8 hihat", "1/8 hihat",
    ]);
    const empty = bar("1/8", { hihat: [1], snare: [5] });
    expect(shorthand(chartFromGrid(empty, META))).toEqual(["1/8 rest", "1/8 hihat", "1/4 rest", "1/8 rest", "1/8 snare", "1/4 rest"]);
  });

  it("writes every note in staff order, top to bottom", () => {
    const grid = bar("1/8", { hihat: [0], snare: [0], kick: [0], crash: [0] });
    expect(shorthand(chartFromGrid(grid, META))[0]).toBe("1/4 crash+hihat+snare+kick");
  });

  it("makes a chart the eight rules pass, whatever is tapped in", () => {
    const cases: Record<string, number[]>[] = [{ kick: [0, 3] }, { kick: [1] }, { snare: [5, 7], kick: [0, 10] }, {}];
    for (const hits of cases) {
      expect(validateChart(chartFromGrid(bar("1/16", hits), META))).toEqual([]);
    }
  });
});

describe("tapping the teacher's sheet", () => {
  /** The kick and snare slots of each bar of the lesson sheet, on the eighth grid. */
  const SHEET: { label: string; kick: number[]; snare: number[] }[] = [
    { label: "Beat 1", kick: [0, 4], snare: [2, 6] },
    { label: "Beat 2", kick: [0, 4, 5], snare: [2, 6] },
    { label: "Beat 3", kick: [0, 1, 4, 5], snare: [2, 6] },
    { label: "Beat 4", kick: [0, 3, 4], snare: [2, 6] },
    { label: "Beat 5", kick: [0, 2, 4, 6], snare: [2, 6] },
    { label: "Beat 6", kick: [0, 3, 5], snare: [2, 6] },
  ];

  it("reproduces the fixture bar for bar, built by taps and not by loading it", () => {
    let grid = newGrid();
    for (let i = 1; i < SHEET.length; i++) grid = addBar(grid, i - 1);
    SHEET.forEach((line, index) => {
      grid = setBarLabel(grid, index, line.label);
      for (const slot of line.kick) grid = toggleCell(grid, index, "kick", slot);
      for (const slot of line.snare) grid = toggleCell(grid, index, "snare", slot);
    });
    const { bars: _bars, ...meta } = TEACHER;
    const built = chartFromGrid(grid, meta);
    expect(built.bars).toHaveLength(6);
    built.bars.forEach((made, index) => expect([index, made]).toEqual([index, TEACHER.bars[index]]));
    expect(built).toEqual(TEACHER);
    expect(validateChart(built)).toEqual([]);
  });
});

describe("editing the grid", () => {
  it("starts a new chart with the hi-hat row filled on all eight eighths", () => {
    const grid = newGrid();
    expect(grid.rows).toEqual(["crash", "hihat", "tom1", "snare", "floor", "kick"]);
    expect(grid.bars[0]!.cells.hihat!.map((c) => c.on)).toEqual([true, true, true, true, true, true, true, true]);
    expect(grid.bars[0]!.cells.kick!.every((c) => !c.on)).toBe(true);
    // The same chart M3-3 writes for a new chart, so the store and the editor agree.
    expect(chartFromGrid(grid, { ...(newChartDocument("abc") as Chart) }).bars).toEqual(newChartDocument("abc").bars);
  });

  it("switches one bar to sixteenths, keeping the hits that still land on an eighth", () => {
    let grid = newGrid();
    grid = toggleCell(grid, 0, "kick", 0);
    grid = setBarResolution(grid, 0, "1/16");
    expect(grid.bars[0]!.cells.kick!.length).toBe(16);
    expect(grid.bars[0]!.cells.kick![0]!.on).toBe(true);
    expect(grid.bars[0]!.cells.hihat!.filter((c) => c.on)).toHaveLength(8);
    grid = toggleCell(grid, 0, "kick", 3);
    grid = setBarResolution(grid, 0, "1/8");
    expect(grid.bars[0]!.cells.kick!.filter((c) => c.on)).toHaveLength(1);
  });

  it("swaps the hi-hat row for the ride and back, across every bar", () => {
    let grid = addBar(newGrid(), 0);
    grid = swapHatRow(grid);
    expect(grid.rows).toEqual(["crash", "ride", "tom1", "snare", "floor", "kick"]);
    expect(grid.bars.every((b) => b.cells.ride!.filter((c) => c.on).length === 8)).toBe(true);
    expect(grid.bars[0]!.cells.hihat).toBeUndefined();
    grid = swapHatRow(grid);
    expect(grid.rows).toEqual(["crash", "hihat", "tom1", "snare", "floor", "kick"]);
  });

  it("keeps accent and ghost apart on one note", () => {
    let grid = newGrid();
    grid = toggleCell(grid, 0, "snare", 2);
    grid = setCellArt(grid, 0, "snare", 2, "ghost", true);
    grid = setCellArt(grid, 0, "snare", 2, "accent", true);
    expect(grid.bars[0]!.cells.snare![2]!.art).toEqual(["accent"]);
    expect(validateChart(chartFromGrid(grid, META))).toEqual([]);
  });

  it("clears the marks when a cell is turned off", () => {
    let grid = toggleCell(newGrid(), 0, "snare", 2);
    grid = setCellArt(grid, 0, "snare", 2, "accent", true);
    grid = toggleCell(grid, 0, "snare", 2);
    expect(grid.bars[0]!.cells.snare![2]).toEqual({ on: false, art: [] });
  });
});

describe("the repeat marks a teacher writes", () => {
  /** Four bars of a plain grid. */
  const four = () => addBar(addBar(addBar(newGrid(), 0), 1), 2);
  const marks = (grid: Grid) => grid.bars.map((b) => `${b.extra?.repeatStart ? "|:" : ""}${b.extra?.repeatEnd ? `:|x${b.extra.repeatEnd}` : ""}`);

  it("repeat to here with no start writes the start on bar 1, and stores the passage the format's way", () => {
    const grid = setRepeatEnd(four(), 1, 2);
    expect(marks(grid)).toEqual(["|:", ":|x2", "", ""]);
    const chart = chartFromGrid(grid, META);
    expect(chart.bars[0]!.repeatStart).toBe(true);
    expect(chart.bars[1]!.repeatEnd).toBe(2);
    expect(validateChart(chart)).toEqual([]);
    expect(roundTrip(chart)).toMatchObject({ ok: true, same: true });
  });

  it("a second passage starts after the first one ends, not on bar 1", () => {
    const grid = setRepeatEnd(setRepeatEnd(four(), 1, 2), 3, 4);
    expect(marks(grid)).toEqual(["|:", ":|x2", "|:", ":|x4"]);
    expect(validateChart(chartFromGrid(grid, META))).toEqual([]);
  });

  it("a start the teacher placed is kept rather than moved", () => {
    const grid = setRepeatEnd(setRepeatStart(four(), 2, true), 3, 3);
    expect(marks(grid)).toEqual(["", "", "|:", ":|x3"]);
  });

  it("a one-bar repeat carries both marks on the bar", () => {
    const grid = setRepeatEnd(setRepeatStart(four(), 2, true), 2, 4);
    expect(marks(grid)).toEqual(["", "", "|::|x4", ""]);
    expect(validateChart(chartFromGrid(grid, META))).toEqual([]);
  });

  it("keeps the count between 2 and 8, and taking the end off leaves the start where it was", () => {
    expect(marks(setRepeatEnd(four(), 1, 1))).toEqual(["|:", ":|x2", "", ""]);
    expect(marks(setRepeatEnd(four(), 1, 20))).toEqual(["|:", ":|x8", "", ""]);
    const off = setRepeatEnd(setRepeatEnd(four(), 1, 2), 1, null);
    expect(marks(off)).toEqual(["|:", "", "", ""]);
    expect(off.bars[1]!.extra).toBeUndefined();
  });

  it("deleting the bar a repeat starts on moves the start to the bar that takes its place", () => {
    const grid = deleteBar(setRepeatEnd(setRepeatStart(four(), 1, true), 3, 2), 1);
    expect(marks(grid)).toEqual(["", "|:", ":|x2"]);
    expect(validateChart(chartFromGrid(grid, META))).toEqual([]);
  });

  it("deleting the last bar with a start on it drops the start with the bar", () => {
    const grid = deleteBar(setRepeatStart(four(), 3, true), 3);
    expect(marks(grid)).toEqual(["", "", ""]);
  });

  it("leaves a bar's other extra fields alone", () => {
    const withText: Grid = { ...four(), bars: four().bars.map((b, i) => (i === 1 ? { ...b, extra: { text: "fill on 4", simile: true } } : b)) };
    const grid = setRepeatEnd(setRepeatStart(withText, 1, true), 1, 2);
    expect(grid.bars[1]!.extra).toEqual({ text: "fill on 4", simile: true, repeatStart: true, repeatEnd: 2 });
    expect(setRepeatEnd(setRepeatStart(grid, 1, false), 1, null).bars[1]!.extra).toEqual({ text: "fill on 4", simile: true });
  });
});

describe("the rudiment sheets the editor used to turn away", () => {
  /**
   * Sticking was the single biggest one-feature win in the catalogue: five charts
   * were blocked by it and by nothing else, and they are exactly the pad and
   * paradiddle sheets a teacher hands out in month two. Measured, not guessed:
   * every other blocker either appears with a second one or opens a single chart.
   */
  const STICKING_SHEETS = [
    "1-one-beat-snare-fill-on-beat-4",
    "2-flam-study-flams-on-the-beats-singles-between",
    "2-single-stroke-roll-quarters-eighths-sixteenths",
    "3-pad-double-strokes",
    "4-paradiddle-accents-through-four-inversions",
  ];

  for (const name of STICKING_SHEETS) {
    it(`opens ${name} and hands it back unchanged`, () => {
      const chart = CATALOGUE[name];
      expect(chart, `${name} is missing from the catalogue`).toBeTruthy();
      const trip = roundTrip(chart!);
      expect(trip.ok, `refused: ${trip.ok ? "" : trip.refusal.message}`).toBe(true);
      expect(trip.ok && trip.same).toBe(true);
    });
  }

  it("keeps which hand plays each note, not just the fact that some hand did", () => {
    const read = gridFromChart(CATALOGUE["3-pad-double-strokes"]!);
    if ("reason" in read) throw new Error(read.message);
    const hands = read.grid.bars[0]!.cells.snare!.filter((c) => c.on).map((c) => c.sticking);
    expect(hands.length).toBeGreaterThan(0);
    expect(hands.every((h) => h === "R" || h === "L")).toBe(true);
    // A double stroke sheet is RRLL, so both hands are written and they are not alternating singles.
    expect(new Set(hands).size).toBe(2);
  });
});

describe("hands on up stems, feet on down stems", () => {
  /**
   * The largest unlock in the catalogue. Ruled by the notation expert: one choice
   * per chart rather than per bar, set by the teacher rather than inferred from
   * the notes, and off by default so the beginner style and the teacher-beats
   * reference are untouched.
   */
  const TWO_VOICE = ["3-bossa-cross-stick", "3-paradiddle-kick-1-3", "4-linear-funk", "3-sixteenth-hihat-open-hats", "4-snare-displacement-groove"];

  for (const name of TWO_VOICE) {
    it(`opens ${name} and hands it back unchanged`, () => {
      const trip = roundTrip(CATALOGUE[name]!);
      expect(trip.ok, trip.ok ? "" : trip.refusal.message).toBe(true);
      expect(trip.ok && trip.same).toBe(true);
    });
  }

  it("reads the voicing off the chart, and a one-voice chart stays one voice", () => {
    const two = gridFromChart(CATALOGUE["3-paradiddle-kick-1-3"]!);
    if ("reason" in two) throw new Error(two.message);
    expect(two.grid.voicing).toBe("hands-feet");
    const one = gridFromChart(teacherBeats as Chart);
    if ("reason" in one) throw new Error(one.message);
    expect(one.grid.voicing).toBe("one");
  });

  it("writes the feet as their own voice, with their own rests", () => {
    // The expert's worked answer: a kick on 1 and 3, in 4/4, as a down voice.
    const grid = setVoicing(bar("1/8", { kick: [0, 4] }), "hands-feet");
    const chart = chartFromGrid(grid, META);
    const [up, down] = chart.bars[0]!.voices;
    expect(up!.stem).toBe("up");
    expect(down!.stem).toBe("down");
    expect(shorthand(chart, 0)).toEqual(["1/1 rest"]);
    const feet = (down!.events as Event[]).map((e) => e.dur + (e.rest ? " rest" : " kick"));
    expect(feet).toEqual(["1/4 kick", "1/4 rest", "1/4 kick", "1/4 rest"]);
  });

  it("gives the feet a half rest for an empty half bar, and leaves the hands alone", () => {
    // What a drummer writes and what the conventions sheet prints, and it never
    // straddles the middle of the bar: beats 1 and 2, or 3 and 4, never 2 and 3.
    const grid = setVoicing(bar("1/16", { kick: [3, 4], snare: [4] }), "hands-feet");
    const chart = chartFromGrid(grid, META);
    const feet = (chart.bars[0]!.voices[1]!.events as Event[]).map((e) => e.dur + (e.dots ? "." : "") + (e.rest ? " rest" : " kick"));
    expect(feet).toEqual(["1/8. rest", "1/16 kick", "1/4 kick", "1/2 rest"]);
    // The hands keep one quarter rest per empty beat: consolidating there would
    // respell every single-voice chart whose second half is empty.
    expect(shorthand(chart)).toEqual(["1/4 rest", "1/4 snare", "1/4 rest", "1/4 rest"]);
  });

  it("a voice with nothing in it is a whole rest, not a missing voice", () => {
    // A voice that is present must be complete for the bar. A whole rest under a
    // full groove is what a publisher prints for a bar where the feet are out.
    const grid = setVoicing(bar("1/8", { snare: [2, 6] }), "hands-feet");
    const down = chartFromGrid(grid, META).bars[0]!.voices.find((v) => v.stem === "down")!;
    expect(down.events).toEqual([{ dur: "1/1", rest: true }]);
  });

  it("turning it on and off again moves no cells", () => {
    const start = bar("1/16", { kick: [0, 6], snare: [4, 12], hihat: [0, 2, 4, 6, 8, 10, 12, 14] });
    const back = setVoicing(setVoicing(start, "hands-feet"), "one");
    expect(chartFromGrid(back, META)).toEqual(chartFromGrid(start, META));
  });

  it("offers two voices exactly when the single voice would start lying", () => {
    // A slot where a foot plays and no hand does: the single voice beams that kick
    // in with the hands, so the beam says a hand played it.
    expect(wantsTwoVoices(bar("1/8", { kick: [0], hihat: [0, 2, 4, 6] }))).toBe(false);
    expect(wantsTwoVoices(bar("1/8", { kick: [1], hihat: [0, 2, 4, 6] }))).toBe(true);
    // Never once it is already on: the switch is the teacher's, not the notes'.
    expect(wantsTwoVoices(setVoicing(bar("1/8", { kick: [1] }), "hands-feet"))).toBe(false);
  });

  it("gives the hi-hat foot a row only once the feet have their own stems", () => {
    expect(editorRows("one")).not.toContain("hhfoot");
    expect(editorRows("hands-feet")).toContain("hhfoot");
  });

  it("gives a new row an empty lane in every bar, so there is something to tap", () => {
    const grid = setVoicing(bar("1/8", { kick: [0, 4] }), "hands-feet");
    expect(grid.rows).toContain("hhfoot");
    // A row without a lane is a row the pad cannot draw.
    for (const b of grid.bars) expect(b.cells["hhfoot"]).toHaveLength(b.cells.kick!.length);
    expect(grid.bars[0]!.cells["hhfoot"]!.every((c) => !c.on)).toBe(true);
  });

  it("survives every edit, since a dropped voicing puts the feet back on the hands' stems", () => {
    const start = setVoicing(bar("1/8", { kick: [0, 4], snare: [4] }), "hands-feet");
    const ops: [string, (g: Grid) => Grid][] = [
      ["swapHatRow", swapHatRow],
      ["toggleCell", (g) => toggleCell(g, 0, "snare", 2)],
      ["setCellArt", (g) => setCellArt(g, 0, "snare", 4, "accent", true)],
      ["setBarResolution", (g) => setBarResolution(g, 0, "1/16")],
      ["setBarLabel", (g) => setBarLabel(g, 0, "Groove")],
      ["addBar", (g) => addBar(g, 0)],
    ];
    for (const [name, op] of ops) expect(op(start).voicing, name).toBe("hands-feet");
  });

  it("does not hand a ride chart its hi-hat row back", () => {
    // Both rows present is a dead eighth row and a permanent no-op swap.
    const ride = toggleCell(swapHatRow(newGrid()), 0, "kick", 0);
    const on = setVoicing(ride, "hands-feet");
    expect(on.rows).not.toContain("hihat");
    expect(on.rows).toContain("ride");
    expect(setVoicing(on, "one").rows).not.toContain("hihat");
  });

  it("keeps a written foot part when the feet go back onto one stem", () => {
    let grid = setVoicing(bar("1/8", { kick: [0, 4] }), "hands-feet");
    grid = toggleCell(grid, 0, "hhfoot", 2);
    const back = setVoicing(grid, "one");
    // Dropping the row here would throw away notes the teacher wrote.
    expect(back.rows).toContain("hhfoot");
    expect(back.bars[0]!.cells["hhfoot"]![2]!.on).toBe(true);
  });
});
