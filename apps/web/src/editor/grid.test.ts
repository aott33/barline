import { describe, expect, it } from "vitest";
import type { VoiceItem, Chart, Event, TimeSignature } from "@barline/chart-schema";
import { validateChart } from "barline-engrave";
import { CHARTS } from "../charts";
import { newChartDocument } from "../myCharts";
import {
  EDITOR_REFUSAL,
  addBar,
  chartFromGrid,
  gridFromChart,
  limbsOf,
  subdivisionOf,
  newGrid,
  withDerivedTags,
  roundTrip,
  setVoicing,
  wantsTwoVoices,
  editorRows,
  setBarLabel,
  setBarResolution,
  setRepeatEnd,
  setRepeatStart,
  setPassage,
  addPassage,
  passages,
  deleteBar,
  setTimeSignature,
  repeatAllowed,
  setCellArt,
  swapHatRow,
  toggleCell,
  type Grid,
  type GridMeta,
  type RowId,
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
  // The triplet grid (M3-59): the shuffle, the jazz ride and the half-time shuffle come back as written.
  "2-shuffle-hihat-backbeat",
  "3-jazz-swing-ride-hihat-foot",
  "4-half-time-shuffle-ghost-notes",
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

describe("the limbs a chart exercises", () => {
  const barOf = (events: Event[]): Chart => ({ ...(META as Chart), bars: [{ voices: [{ stem: "up", events }] }] });

  it("agrees with every limb a person tagged by hand across the catalogue", () => {
    // The rule was read off these charts rather than invented, so this is what makes it a rule and not a guess.
    // A disagreement here means either the rule is wrong or a new catalogue chart was tagged by a different one.
    const tagged = Object.entries(CATALOGUE).filter(([, chart]) => chart.tags?.limbs);
    expect(tagged.length).toBeGreaterThan(40);
    for (const [slug, chart] of tagged) {
      expect([slug, limbsOf(chart.bars)]).toEqual([slug, chart.tags!.limbs]);
    }
  });

  it("counts a single hand drum among feet as one hand, and a pad chart as two", () => {
    // A ride pattern over a kick is the right hand alone; the same drum with nothing on the feet is a pad
    // exercise, which is both hands on one surface. Without the second clause every pad chart loses a hand.
    const ride = barOf([{ dur: "1/4", notes: [{ drum: "ride" }, { drum: "kick" }] }, { dur: "1/4", notes: [{ drum: "ride" }] }, { dur: "1/4", notes: [{ drum: "ride" }, { drum: "kick" }] }, { dur: "1/4", notes: [{ drum: "ride" }] }]);
    expect(limbsOf(ride.bars)).toEqual(["RH", "RF"]);
    const pad = barOf([{ dur: "1/4", notes: [{ drum: "snare" }] }, { dur: "1/4", notes: [{ drum: "snare" }] }, { dur: "1/4", notes: [{ drum: "snare" }] }, { dur: "1/4", notes: [{ drum: "snare" }] }]);
    expect(limbsOf(pad.bars)).toEqual(["RH", "LH"]);
  });

  it("counts the left foot when the hi-hat is opened, even though it strikes nothing", () => {
    // The foot is what opens the hat. Five catalogue charts carry a left foot with no hi-hat foot note at all.
    const open = barOf([{ dur: "1/4", notes: [{ drum: "hihat", art: ["open"] }, { drum: "kick" }] }, { dur: "1/4", notes: [{ drum: "hihat" }, { drum: "snare" }] }, { dur: "1/4", notes: [{ drum: "hihat" }] }, { dur: "1/4", notes: [{ drum: "hihat" }, { drum: "snare" }] }]);
    expect(limbsOf(open.bars)).toEqual(["RH", "LH", "RF", "LF"]);
    const shut = barOf([{ dur: "1/4", notes: [{ drum: "hihat" }, { drum: "kick" }] }, { dur: "1/4", notes: [{ drum: "hihat" }, { drum: "snare" }] }, { dur: "1/4", notes: [{ drum: "hihat" }] }, { dur: "1/4", notes: [{ drum: "hihat" }, { drum: "snare" }] }]);
    expect(limbsOf(shut.bars)).toEqual(["RH", "LH", "RF"]);
  });

  it("does not put a foot on every hi-hat groove ever written just because the hats are marked closed", () => {
    // Some drummers write the closed mark on every hat as a reminder. A hat held shut is not a foot moving.
    const marked = barOf([{ dur: "1/4", notes: [{ drum: "hihat", art: ["closed"] }, { drum: "kick" }] }, { dur: "1/4", notes: [{ drum: "hihat", art: ["closed"] }, { drum: "snare" }] }, { dur: "1/4", notes: [{ drum: "hihat", art: ["closed"] }] }, { dur: "1/4", notes: [{ drum: "hihat", art: ["closed"] }, { drum: "snare" }] }]);
    expect(limbsOf(marked.bars)).toEqual(["RH", "LH", "RF"]);
  });

  it("reads the hands off the sticking when the chart wrote it, rather than guessing from the drums", () => {
    // A one-handed endurance study is all R. The drum-count rule would call it a pad chart and hand it a left hand.
    const oneHand = barOf([{ dur: "1/4", notes: [{ drum: "snare", sticking: "R" }] }, { dur: "1/4", notes: [{ drum: "snare", sticking: "R" }] }, { dur: "1/4", notes: [{ drum: "snare", sticking: "R" }] }, { dur: "1/4", notes: [{ drum: "snare", sticking: "R" }] }]);
    expect(limbsOf(oneHand.bars)).toEqual(["RH"]);
    // Sticking on some notes only is not an answer, so the drums decide as before.
    const partial = barOf([{ dur: "1/4", notes: [{ drum: "snare", sticking: "R" }] }, { dur: "1/4", notes: [{ drum: "snare" }] }, { dur: "1/4", notes: [{ drum: "snare", sticking: "R" }] }, { dur: "1/4", notes: [{ drum: "snare" }] }]);
    expect(limbsOf(partial.bars)).toEqual(["RH", "LH"]);
  });

  it("reads inside a tuplet, so a triplet chart is not a chart with no notes in it", () => {
    // The catalogue's four triplet charts hold every note inside a tuplet group. A walk that does not
    // descend into one reads them as empty, which is a mistake that looks like a clean pass.
    const shuffle = CATALOGUE["2-shuffle-hihat-backbeat"]!;
    expect(limbsOf(shuffle.bars)).toEqual(shuffle.tags!.limbs);
    expect(limbsOf(shuffle.bars).length).toBeGreaterThan(0);
  });

  it("is empty for a chart with no notes at all, so nothing is written rather than an empty list", () => {
    expect(limbsOf([{ voices: [{ stem: "up", events: [{ dur: "1/1", rest: true }] }] }])).toEqual([]);
    // A new chart in the editor is a bar of hi-hats and nothing else. That is one hand keeping time,
    // not a pad exercise, and it is the most common chart in the app, so the lone-drum clause must not catch it.
    const chart = chartFromGrid(newGrid(), { ...META });
    expect(chart.tags?.limbs).toEqual(["RH"]);
  });
});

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

  it("every chart it writes passes the nine rules", () => {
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

  it("opens eighth-note triplets on the triplet grid, and refuses every other tuplet", () => {
    const three = oneBar([
      { tuplet: { actual: 3, normal: 2, base: "1/8" }, events: [{ dur: "1/8", notes: [{ drum: "snare" }] }, { dur: "1/8", notes: [{ drum: "snare" }] }, { dur: "1/8", notes: [{ drum: "snare" }] }] },
      { dur: "1/4", notes: [{ drum: "snare" }] },
      { dur: "1/2", rest: true },
    ] as VoiceItem[] as Event[]);
    const read = gridFromChart(three);
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    expect(read.grid.bars[0]!.resolution).toBe("1/12");
    expect(read.grid.bars[0]!.cells.snare!.map((c) => c.on)).toEqual([true, true, true, true, false, false, false, false, false, false, false, false]);
    const six = oneBar([
      { tuplet: { actual: 6, normal: 4, base: "1/16" }, events: Array.from({ length: 6 }, () => ({ dur: "1/16", notes: [{ drum: "snare" }] })) },
      { dur: "1/4", notes: [{ drum: "snare" }] },
      { dur: "1/2", rest: true },
    ] as VoiceItem[] as Event[]);
    const out = refusal(six);
    expect(out?.reason).toBe("tuplet");
    expect(out?.message).toContain("tuplet");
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
    // Unchanged but for the tags it now derives: a pad chart is two hands, which this chart's own sticking says too, and four notes on the beat count in quarters.
    expect(trip.ok && trip.chart).toEqual({ ...chart, tags: { limbs: ["RH", "LH"], subdivision: "quarter" } });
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

  it("refuses 7/8 and 5/4 naming the meter, a meter change within the chart, an ending, and anything finer than sixteenths", () => {
    const seven = refusal(CATALOGUE["4-seven-eight-groove"]!);
    expect(seven?.reason).toBe("meter");
    expect(seven?.message).toBe(`${EDITOR_REFUSAL}: it is in 7/8.`);
    const five = refusal({ ...(META as Chart), timeSignature: { num: 5, den: 4 }, bars: [{ voices: [{ stem: "up", events: [{ dur: "1/1", rest: true }, { dur: "1/4", rest: true }] }] }] });
    expect(five?.message).toBe(`${EDITOR_REFUSAL}: it is in 5/4.`);
    const whole = { voices: [{ stem: "up" as const, events: [{ dur: "1/1" as const, rest: true }] }] };
    const changes = refusal({ ...(META as Chart), bars: [whole, { ...whole, timeSignature: { num: 3, den: 4 }, voices: [{ stem: "up", events: [{ dur: "1/2", dots: 1, rest: true }] }] }] });
    expect(changes?.reason).toBe("meter");
    expect(changes?.message).toContain("changes meter");
    expect(refusal({ ...(META as Chart), bars: [{ ...whole, repeatStart: true }, { ...whole, ending: 1, repeatEnd: 2 }, { ...whole, ending: 2 }] })?.reason).toBe("ending");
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
    expect(chartFromGrid(read.grid, read.meta)).toEqual({ ...chart, tags: { limbs: ["RH", "LH"], subdivision: "quarter" } });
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

  it("makes a chart the nine rules pass, whatever is tapped in", () => {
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

  it("keeps the count between 2 and 8, and the two signs are one object: taking either off takes the other", () => {
    expect(marks(setRepeatEnd(four(), 1, 1))).toEqual(["|:", ":|x2", "", ""]);
    expect(marks(setRepeatEnd(four(), 1, 20))).toEqual(["|:", ":|x8", "", ""]);
    const endOff = setRepeatEnd(setRepeatEnd(four(), 1, 2), 1, null);
    expect(marks(endOff)).toEqual(["", "", "", ""]);
    expect(endOff.bars[0]!.extra).toBeUndefined();
    expect(endOff.bars[1]!.extra).toBeUndefined();
    const startOff = setRepeatStart(setRepeatEnd(four(), 2, 3), 0, false);
    expect(marks(startOff)).toEqual(["", "", "", ""]);
  });

  it("a repeat cannot start inside another passage and cannot end inside one", () => {
    const grid = setRepeatEnd(setRepeatStart(four(), 0, true), 2, 2);
    expect(repeatAllowed(grid, 1)).toEqual({ start: false, end: false });
    expect(repeatAllowed(grid, 0)).toEqual({ start: true, end: false });
    expect(repeatAllowed(grid, 2)).toEqual({ start: false, end: true });
    expect(repeatAllowed(grid, 3)).toEqual({ start: true, end: true });
    expect(marks(setRepeatStart(grid, 1, true))).toEqual(marks(grid));
    expect(marks(setRepeatEnd(grid, 1, 2))).toEqual(marks(grid));
  });

  it("a start the teacher has not closed claims the bars after it: no second start after it, no end before it", () => {
    const open = setRepeatStart(four(), 1, true);
    expect(repeatAllowed(open, 2)).toEqual({ start: false, end: true });
    expect(repeatAllowed(open, 0)).toEqual({ start: true, end: false });
    expect(marks(setRepeatStart(open, 2, true))).toEqual(["", "|:", "", ""]);
    expect(marks(setRepeatEnd(open, 0, 2))).toEqual(["", "|:", "", ""]);
    const later = setRepeatStart(four(), 3, true);
    expect(marks(setRepeatEnd(later, 1, 2))).toEqual(["", "", "", "|:"]);
  });

  it("deleting the start bar of a two-bar passage puts both marks on the bar left, and the chart still validates", () => {
    const grid = deleteBar(setRepeatEnd(setRepeatStart(four(), 1, true), 2, 2), 1);
    expect(marks(grid)).toEqual(["", "|::|x2", ""]);
    expect(validateChart(chartFromGrid(grid, META))).toEqual([]);
  });

  it("deleting a start bar moves the start forward, deleting an end bar moves the end back, and a one-bar passage drops both", () => {
    const forward = deleteBar(setRepeatEnd(setRepeatStart(four(), 1, true), 3, 2), 1);
    expect(marks(forward)).toEqual(["", "|:", ":|x2"]);
    expect(validateChart(chartFromGrid(forward, META))).toEqual([]);
    const back = deleteBar(setRepeatEnd(setRepeatStart(four(), 0, true), 2, 3), 2);
    expect(marks(back)).toEqual(["|:", ":|x3", ""]);
    const one = deleteBar(setRepeatEnd(setRepeatStart(four(), 1, true), 1, 4), 1);
    expect(marks(one)).toEqual(["", "", ""]);
  });

  it("editing a bar clears simile on it and on the simile run after it, and never elsewhere", () => {
    const sim = (b: Grid["bars"][number]) => ({ ...b, extra: { simile: true } });
    const grid: Grid = { ...four(), bars: four().bars.map((b, i) => (i === 1 || i === 2 ? sim(b) : b)) };
    const similes = (g: Grid) => g.bars.map((b) => !!b.extra?.simile);
    expect(similes(grid)).toEqual([false, true, true, false]);
    expect(similes(toggleCell(grid, 2, "snare", 0))).toEqual([false, true, false, false]);
    expect(similes(toggleCell(grid, 0, "snare", 0))).toEqual([false, false, false, false]);
    expect(similes(toggleCell(grid, 3, "snare", 0))).toEqual([false, true, true, false]);
    expect(similes(setBarResolution(grid, 1, "1/16"))).toEqual([false, false, false, false]);
    expect(similes(setBarLabel(grid, 0, "A"))).toEqual([false, true, true, false]);
    expect(similes(deleteBar(grid, 0))).toEqual([false, false, false]);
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

describe("meters other than 4/4", () => {
  const TS: Record<string, TimeSignature> = { "2/4": { num: 2, den: 4 }, "3/4": { num: 3, den: 4 }, "6/8": { num: 6, den: 8 }, "12/8": { num: 12, den: 8 } };
  const metaIn = (m: string): GridMeta => setTimeSignature(newGrid(), META, TS[m]!).meta;
  /** A one-bar grid in a meter at a resolution with the given slots struck, hats cleared. */
  function barIn(m: string, resolution: "1/8" | "1/16", hits: Record<string, number[]>, voicing: "one" | "hands-feet" = "one"): Grid {
    let grid = setTimeSignature(newGrid(), META, TS[m]!).grid;
    grid = setBarResolution(grid, 0, resolution);
    grid = setVoicing(grid, voicing);
    for (let slot = 0; slot < grid.bars[0]!.cells.hihat!.length; slot++) if (grid.bars[0]!.cells.hihat![slot]!.on) grid = toggleCell(grid, 0, "hihat", slot);
    for (const [row, at] of Object.entries(hits)) for (const slot of at) grid = toggleCell(grid, 0, row, slot);
    return grid;
  }
  const events = (m: string, grid: Grid, voice = 0): string[] =>
    (chartFromGrid(grid, metaIn(m)).bars[0]!.voices[voice]!.events as Event[]).map((e) => `${e.dur}${e.dots ? "." : ""}${e.rest ? " rest" : ""}`);

  it("opens the 3/4 and 12/8 catalogue charts and hands them back unchanged", () => {
    for (const name of ["2-three-four-beat", "3-twelve-eight-blues-shuffle"]) {
      const trip = roundTrip(CATALOGUE[name]!);
      expect(trip.ok, name).toBe(true);
      expect(trip.ok && trip.same, name).toBe(true);
    }
  });

  it("a 6/8 bar of hats on every eighth is six eighths, never sixteenths and rests", () => {
    const grid = setTimeSignature(newGrid(), META, TS["6/8"]!).grid;
    expect(events("6/8", grid)).toEqual(["1/8", "1/8", "1/8", "1/8", "1/8", "1/8"]);
  });

  it("6/8: a kick on 1 held to beat 2 is a dotted quarter, and the values from each division", () => {
    expect(events("6/8", barIn("6/8", "1/8", { kick: [0, 3] }))).toEqual(["1/4.", "1/4."]);
    expect(events("6/8", barIn("6/8", "1/8", { kick: [0, 1] }))).toEqual(["1/8", "1/4", "1/4. rest"]);
    expect(events("6/8", barIn("6/8", "1/8", { kick: [0, 2] }))).toEqual(["1/4", "1/8", "1/4. rest"]);
    expect(events("6/8", barIn("6/8", "1/8", { kick: [1] }))).toEqual(["1/8 rest", "1/4", "1/4. rest"]);
  });

  it("6/8 at sixteenths: the dotted eighth pair, the sixteenth from the midpoint, and never a dotted eighth rest", () => {
    expect(events("6/8", barIn("6/8", "1/16", { snare: [0, 3] }))).toEqual(["1/8.", "1/8.", "1/4. rest"]);
    expect(events("6/8", barIn("6/8", "1/16", { snare: [3, 5] }))).toEqual(["1/8 rest", "1/16 rest", "1/16", "1/16 rest", "1/16", "1/4. rest"]);
    expect(events("6/8", barIn("6/8", "1/16", { snare: [3] }))).toEqual(["1/8 rest", "1/16 rest", "1/8.", "1/4. rest"]);
    expect(events("6/8", barIn("6/8", "1/16", { snare: [1] }))).toEqual(["1/16 rest", "1/16", "1/4 rest", "1/4. rest"]);
  });

  it("12/8: no reach across a beat, and the feet's empty half bar is two dotted quarter rests", () => {
    expect(events("12/8", barIn("12/8", "1/8", { kick: [0, 6] }))).toEqual(["1/4.", "1/4. rest", "1/4.", "1/4. rest"]);
    const feet = barIn("12/8", "1/8", { kick: [0, 3], hihat: [0, 3, 6, 9] }, "hands-feet");
    expect(events("12/8", feet, 1)).toEqual(["1/4.", "1/4.", "1/4. rest", "1/4. rest"]);
  });

  it("an empty bar is one rest of the bar's length in every meter, and validates", () => {
    for (const [m, want] of [["2/4", "1/2 rest"], ["3/4", "1/2. rest"], ["6/8", "1/2. rest"], ["12/8", "1/1. rest"]] as const) {
      const grid = barIn(m, "1/8", {});
      expect(events(m, grid), m).toEqual([want]);
      expect(validateChart(chartFromGrid(grid, metaIn(m))), m).toEqual([]);
    }
  });

  it("2/4 and 3/4 keep the simple-meter table, and the dotted quarter reach", () => {
    expect(events("2/4", barIn("2/4", "1/8", { kick: [0, 3] }))).toEqual(["1/4.", "1/8"]);
    expect(events("3/4", barIn("3/4", "1/8", { kick: [0, 3] }))).toEqual(["1/4.", "1/8", "1/4 rest"]);
    expect(events("3/4", barIn("3/4", "1/8", { kick: [2, 5] }))).toEqual(["1/4 rest", "1/4.", "1/8"]);
    expect(events("3/4", barIn("3/4", "1/8", { snare: [2] }))).toEqual(["1/4 rest", "1/4", "1/4 rest"]);
  });

  it("a bar added to a 3/4 chart has six slots at eighths and twelve at sixteenths", () => {
    const grid = addBar(setTimeSignature(newGrid(), META, TS["3/4"]!).grid, 0, TS["3/4"]!);
    expect(grid.bars[1]!.cells.hihat!.length).toBe(6);
    expect(setBarResolution(grid, 1, "1/16").bars[1]!.cells.hihat!.length).toBe(12);
    expect(grid.bars[1]!.cells.hihat!.every((c) => c.on)).toBe(true);
  });

  it("changing the meter keeps the leading slots, pads the rest, drops the uniform flag, and writes the tempo unit", () => {
    let grid = toggleCell(newGrid(), 0, "snare", 2);
    grid = { ...grid, bars: [{ ...grid.bars[0]!, uniform: ["up"] }] };
    const six = setTimeSignature(grid, META, TS["6/8"]!);
    expect(six.grid.bars[0]!.cells.snare!.length).toBe(6);
    expect(six.grid.bars[0]!.cells.snare![2]!.on).toBe(true);
    expect(six.grid.bars[0]!.uniform).toBeUndefined();
    expect(six.meta.timeSignature).toEqual({ num: 6, den: 8 });
    expect(six.meta.tempo).toEqual({ bpm: 80, unit: "1/4", dots: 1 });
    const twelve = setTimeSignature(six.grid, six.meta, TS["12/8"]!);
    expect(twelve.grid.bars[0]!.cells.snare!.length).toBe(12);
    expect(twelve.grid.bars[0]!.cells.snare!.slice(6).every((c) => !c.on)).toBe(true);
    const back = setTimeSignature(twelve.grid, twelve.meta, { num: 4, den: 4 });
    expect(back.meta.tempo).toEqual({ bpm: 80 });
    expect(back.grid.bars[0]!.cells.snare!.length).toBe(8);
  });

  it("a meter change drops a bar-level meter the chart arrived with, and converts a tempo in another unit", () => {
    const read = gridFromChart({ ...(META as Chart), tempo: { bpm: 120, unit: "1/8" }, bars: [{ timeSignature: { num: 4, den: 4 }, voices: [{ stem: "up", events: [{ dur: "1/1", rest: true }] }] }] });
    if (!read.ok) throw new Error(read.message);
    const three = setTimeSignature(read.grid, read.meta, TS["3/4"]!);
    expect(three.grid.bars[0]!.extra).toBeUndefined();
    expect(validateChart(chartFromGrid(three.grid, three.meta))).toEqual([]);
    expect(three.meta.tempo).toEqual({ bpm: 60 });
    const twelve = setTimeSignature(read.grid, read.meta, TS["12/8"]!);
    expect(twelve.meta.tempo).toEqual({ bpm: 40, unit: "1/4", dots: 1 });
  });

  it("every chart written in every accepted meter passes the nine rules, with marks and two voices too", () => {
    for (const m of Object.keys(TS)) {
      for (const res of ["1/8", "1/16"] as const) {
        const slots = barIn(m, res, {}).bars[0]!.cells.hihat!.length;
        for (let a = 0; a < slots; a++) for (let b = a; b < slots; b++) {
          const hands = barIn(m, res, { snare: [a, b === a ? a : b], hihat: [b] });
          expect(validateChart(chartFromGrid(hands, metaIn(m))), `${m} ${res} ${a} ${b}`).toEqual([]);
          const feet = setCellArt(barIn(m, res, { kick: [a, b === a ? a : b], hihat: [a] }, "hands-feet"), 0, "hihat", a, "accent", true);
          expect(validateChart(chartFromGrid(feet, metaIn(m))), `${m} ${res} feet ${a} ${b}`).toEqual([]);
        }
      }
    }
  });
});

describe("a passage as one line", () => {
  const four = () => addBar(addBar(addBar(newGrid(), 0), 1), 2);
  const marks = (grid: Grid) => grid.bars.map((b) => `${b.extra?.repeatStart ? "|:" : ""}${b.extra?.repeatEnd ? `:|x${b.extra.repeatEnd}` : ""}`);

  it("adds a repeat over the whole chart, and another over the bars left after it", () => {
    const one = addPassage(four());
    expect(marks(one)).toEqual(["|:", "", "", ":|x2"]);
    expect(passages(one)).toEqual([{ start: 0, end: 3, count: 2 }]);
    const shorter = setPassage(one, 0, { start: 0, end: 1, count: 4 });
    expect(marks(shorter)).toEqual(["|:", ":|x4", "", ""]);
    const two = addPassage(shorter);
    expect(marks(two)).toEqual(["|:", ":|x4", "|:", ":|x2"]);
    expect(marks(addPassage(two))).toEqual(marks(two));
  });

  it("moves a passage's ends with the steppers, clamped inside the chart and outside its neighbours", () => {
    const two = addPassage(setPassage(addPassage(four()), 0, { start: 0, end: 1, count: 2 }));
    // The second passage cannot reach back into the first, nor past the last bar.
    expect(marks(setPassage(two, 1, { start: 0, end: 9, count: 2 }))).toEqual(["|:", ":|x2", "|:", ":|x2"]);
    // The first cannot reach forward into the second; its end follows a start moved past it.
    expect(marks(setPassage(two, 0, { start: 0, end: 3, count: 2 }))).toEqual(["|:", ":|x2", "|:", ":|x2"]);
    expect(marks(setPassage(two, 0, { start: 1, end: 0, count: 2 }))).toEqual(["", "|::|x2", "|:", ":|x2"]);
    expect(marks(setPassage(two, 1, { start: 2, end: 3, count: 20 }))).toEqual(["|:", ":|x2", "|:", ":|x8"]);
    expect(validateChart(chartFromGrid(setPassage(two, 1, { start: 3, end: 3, count: 3 }), META))).toEqual([]);
  });

  it("removes a passage and leaves the others and the bar's other fields alone", () => {
    const two = addPassage(setPassage(addPassage(four()), 0, { start: 0, end: 1, count: 2 }));
    const withText: Grid = { ...two, bars: two.bars.map((b, i) => (i === 3 ? { ...b, extra: { ...(b.extra ?? {}), text: "fill" } } : b)) };
    const gone = setPassage(withText, 1, null);
    expect(marks(gone)).toEqual(["|:", ":|x2", "", ""]);
    expect(gone.bars[3]!.extra).toEqual({ text: "fill" });
    expect(setPassage(gone, 5, null)).toBe(gone);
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

describe("the triplet grid", () => {
  const refusal = (chart: Chart) => { const r = gridFromChart(chart); return "reason" in r ? r : null; };
  const oneBar = (events: VoiceItem[]): Chart => ({ ...(META as Chart), bars: [{ voices: [{ stem: "up", events }] }] });
  const cell = (grid: Grid, row: RowId, slot: number, on = true): Grid => (on === grid.bars[0]!.cells[row]![slot]!.on ? grid : toggleCell(grid, 0, row, slot));
  /** A 4/4 triplet bar with the hat row cleared, so a test sets exactly the cells it names. */
  const blank = (): Grid => {
    let grid = setBarResolution(newGrid(), 0, "1/12");
    for (let slot = 0; slot < 12; slot++) grid = cell(grid, "hihat", slot, false);
    return grid;
  };
  const beat = (grid: Grid, ...struck: number[]): VoiceItem => {
    let g = grid;
    for (const k of struck) g = cell(g, "snare", k);
    return chartFromGrid(g, META as GridMeta).bars[0]!.voices[0]!.events[0]!;
  };
  const wrapped = (inner: (Event | { rest: true })[]): VoiceItem => ({ tuplet: { actual: 3, normal: 2, base: "1/8" }, events: inner.map((e) => ("rest" in e && e.rest ? { dur: "1/8", rest: true } : e)) as Event[] });
  const snare = (dur: Event["dur"]): Event => ({ dur, notes: [{ drum: "snare" }] });

  it("writes each beat by the notation expert's table: a plain quarter, or one wrapper over eighths, never a wrapper of rests", () => {
    expect(beat(blank(), 0)).toEqual(snare("1/4"));
    expect(beat(blank(), 0, 2)).toEqual(wrapped([snare("1/4"), snare("1/8")]));
    expect(beat(blank(), 0, 1)).toEqual(wrapped([snare("1/8"), snare("1/4")]));
    expect(beat(blank(), 1)).toEqual(wrapped([{ rest: true }, snare("1/4")]));
    expect(beat(blank(), 2)).toEqual(wrapped([{ rest: true }, { rest: true }, snare("1/8")]));
    expect(beat(blank(), 1, 2)).toEqual(wrapped([{ rest: true }, snare("1/8"), snare("1/8")]));
    expect(beat(blank(), 0, 1, 2)).toEqual(wrapped([snare("1/8"), snare("1/8"), snare("1/8")]));
    // An empty bar is a whole rest, and an empty beat a quarter rest, as on any grid; no bracket key is written.
    expect(chartFromGrid(blank(), META as GridMeta).bars[0]!.voices[0]!.events).toEqual([{ dur: "1/1", rest: true }]);
    const second = chartFromGrid(cell(blank(), "snare", 3), META as GridMeta).bars[0]!.voices[0]!.events;
    // The hands keep one quarter rest per empty beat, as on any grid; the feet's half-bar rest is the feet's.
    expect(second).toEqual([{ dur: "1/4", rest: true }, snare("1/4"), { dur: "1/4", rest: true }, { dur: "1/4", rest: true }]);
    expect(JSON.stringify(beat(blank(), 0, 2))).not.toContain("bracket");
  });

  it("reads back what it wrote, passes the format's rules, and counts in triplets on save", () => {
    let grid = blank();
    for (const k of [0, 2, 3, 5, 6, 8, 9, 11]) grid = cell(grid, "hihat", k);
    grid = cell(grid, "snare", 3); grid = cell(grid, "snare", 9); grid = cell(grid, "kick", 0); grid = cell(grid, "kick", 6);
    const chart = chartFromGrid(grid, META as GridMeta);
    expect(validateChart(chart)).toEqual([]);
    expect(chart.tags?.subdivision).toBe("triplet");
    const trip = roundTrip(chart);
    expect(trip.ok && trip.same).toBe(true);
    const read = gridFromChart(chart);
    expect(read.ok && read.grid.bars[0]!.resolution).toBe("1/12");
  });

  it("still refuses a straight bar with one triplet beat, a sextuplet, a gospel fill, and a triplet in six", () => {
    // The triplet fill is two straight beats then two of triplets (and endings besides): still outside the editor.
    expect(refusal(CATALOGUE["3-triplet-fill-around-kit"]!)).not.toBeNull();
    const mixed = oneBar([snare("1/8"), snare("1/8"), snare("1/4"), snare("1/4"), wrapped([snare("1/8"), snare("1/8"), snare("1/8")])]);
    expect(refusal(mixed)?.reason).toBe("resolution");
    expect(refusal(mixed)?.message).toContain("mixes triplets");
    expect(refusal(CATALOGUE["4-sextuplet-fill"]!)?.reason).toBe("tuplet");
    // The gospel fill is refused on its first mark before its sextuplets are reached: still outside, either way.
    expect(refusal(CATALOGUE["5-gospel-fill-hihat-foot"]!)).not.toBeNull();
    const six: Chart = { ...(META as Chart), timeSignature: { num: 6, den: 8 }, bars: [{ voices: [{ stem: "up", events: [
      { tuplet: { actual: 3, normal: 2, base: "1/8" }, events: [snare("1/8"), snare("1/8"), snare("1/8")] } as unknown as Event,
      { dur: "1/4", dots: 1, notes: [{ drum: "snare" }] },
      { dur: "1/8", rest: true },
    ] }] }] };
    expect(refusal(six)?.reason).toBe("tuplet");
  });

  it("sees a hand drum hidden inside a feet wrapper, and a foot inside a hands wrapper, and refuses the voicing", () => {
    // A wrapper in the down voice carrying a snare would be moved to the hands on save: the check reads inside it.
    const two = (up: VoiceItem[], down: VoiceItem[]): Chart => ({ ...(META as Chart), bars: [{ voices: [{ stem: "up", events: up }, { stem: "down", events: down }] }] });
    const kick = (dur: Event["dur"]): Event => ({ dur, notes: [{ drum: "kick" }] });
    const feetWithSnare = two([snare("1/4"), snare("1/4"), snare("1/4"), snare("1/4")], [wrapped([kick("1/4"), snare("1/8")]), kick("1/4"), { dur: "1/2", rest: true }]);
    expect(refusal(feetWithSnare)?.reason).toBe("voicing");
    const handsWithKick = two([wrapped([snare("1/4"), kick("1/8")]), snare("1/4"), { dur: "1/2", rest: true }], [kick("1/4"), kick("1/4"), kick("1/4"), kick("1/4")]);
    expect(refusal(handsWithKick)?.reason).toBe("voicing");
  });

  it("never leaves a triplet bar in six or twelve, whichever way the meter goes", () => {
    let grid = setBarResolution(newGrid(), 0, "1/12");
    grid = addBar(grid, 0);
    const six = setTimeSignature(grid, META as GridMeta, { num: 6, den: 8 });
    expect(six.grid.bars.map((b) => b.resolution)).toEqual(["1/8", "1/8"]);
    const twelve = setTimeSignature(grid, META as GridMeta, { num: 12, den: 8 });
    expect(twelve.grid.bars.map((b) => b.resolution)).toEqual(["1/8", "1/8"]);
    // Back in four the bars stay on eighths: straightening is not undone by a meter change.
    const four = setTimeSignature(six.grid, six.meta, { num: 4, den: 4 });
    expect(four.grid.bars.map((b) => b.resolution)).toEqual(["1/8", "1/8"]);
  });

  it("swings an eighth bar to triplets and straightens it back, keeping the beat and its half and dropping the rest", () => {
    // 8ths to Trips: the beat stays, the "and" becomes the third cell, so a straight hat becomes the shuffle hat.
    const eighths = newGrid();
    const trips = setBarResolution(eighths, 0, "1/12");
    expect(trips.bars[0]!.resolution).toBe("1/12");
    expect(trips.bars[0]!.cells.hihat!.map((c) => c.on)).toEqual([true, false, true, true, false, true, true, false, true, true, false, true]);
    // Trips to 8ths drops the middle cell and the shuffle hat is straight eighths again.
    const middle = cell(trips, "snare", 1);
    const back = setBarResolution(middle, 0, "1/8");
    expect(back.bars[0]!.cells.hihat!.map((c) => c.on)).toEqual([true, true, true, true, true, true, true, true]);
    expect(back.bars[0]!.cells.snare!.some((c) => c.on)).toBe(false);
    // 16ths to Trips keeps the beat and the "+", dropping e and a; Trips to 16ths drops the middle cell.
    let sixteenths = setBarResolution(newGrid(), 0, "1/16");
    sixteenths = cell(sixteenths, "snare", 1); sixteenths = cell(sixteenths, "snare", 2); sixteenths = cell(sixteenths, "snare", 3);
    const fromSixteenths = setBarResolution(sixteenths, 0, "1/12");
    expect(fromSixteenths.bars[0]!.cells.snare!.slice(0, 3).map((c) => c.on)).toEqual([false, false, true]);
    const toSixteenths = setBarResolution(cell(fromSixteenths, "snare", 1), 0, "1/16");
    expect(toSixteenths.bars[0]!.cells.snare!.slice(0, 4).map((c) => c.on)).toEqual([false, false, true, false]);
    // A bar added after a triplet bar is a triplet bar with the shuffle hat.
    const added = addBar(trips, 0);
    expect(added.bars[1]!.resolution).toBe("1/12");
    expect(added.bars[1]!.cells.hihat!.map((c) => c.on)).toEqual(trips.bars[0]!.cells.hihat!.map((c) => c.on));
    // A meter change to six takes a triplet bar back to eighths first, since the beat there is already three eighths.
    const inSix = setTimeSignature(trips, META as GridMeta, { num: 6, den: 8 });
    expect(inSix.grid.bars[0]!.resolution).toBe("1/8");
  });
});

describe("the subdivision a chart counts in", () => {
  const barOf = (events: VoiceItem[], ts?: { num: number; den: number }): Chart => ({ ...(META as Chart), ...(ts ? { timeSignature: ts } : {}), bars: [{ voices: [{ stem: "up", events }] }] } as Chart);
  const hit = (dur: Event["dur"], drum = "snare"): Event => ({ dur, notes: [{ drum }] });
  const tuplet = (base: Event["dur"], actual: number, normal: number): VoiceItem => ({ tuplet: { actual, normal, base }, events: Array.from({ length: actual }, () => hit(base)) });

  it("agrees with every subdivision a person tagged by hand across the catalogue", () => {
    // The notation expert's rule, measured against the catalogue: six charts were retagged on the ruling, the rest already agreed.
    const tagged = Object.entries(CATALOGUE).filter(([, chart]) => chart.tags?.subdivision);
    expect(tagged.length).toBeGreaterThan(40);
    for (const [slug, chart] of tagged) {
      expect([slug, subdivisionOf(chart)]).toEqual([slug, chart.tags!.subdivision]);
    }
  });

  it("reads the grid off where a note lands, never its written value, and straight grids nest", () => {
    expect(subdivisionOf(barOf([hit("1/4"), hit("1/4"), hit("1/4"), hit("1/4")]))).toBe("quarter");
    // A dotted quarter then an eighth: the eighth lands off the beat, so the bar is counted in eighths.
    expect(subdivisionOf(barOf([{ dur: "1/4", dots: 1, notes: [{ drum: "snare" }] }, hit("1/8"), hit("1/2")]))).toBe("eighth");
    // One sixteenth in a bar of eighths is sixteenths: it changes how that beat is counted, and there is no threshold.
    expect(subdivisionOf(barOf([hit("1/8"), hit("1/8"), hit("1/8"), hit("1/16"), hit("1/16"), hit("1/4"), hit("1/4")]))).toBe("sixteenth");
    // A rest never counts, and a chart with nothing struck counts in nothing.
    expect(subdivisionOf(barOf([{ dur: "1/8", rest: true }, hit("1/8"), hit("1/4"), hit("1/2")]))).toBe("eighth");
    expect(subdivisionOf(barOf([{ dur: "1/1", rest: true }]))).toBeUndefined();
  });

  it("counts an x/8 meter in eighths, so a 12/8 bar of dotted quarters is eighth and never quarter, and a bar's own meter is read", () => {
    const dotted: Event = { dur: "1/4", dots: 1, notes: [{ drum: "kick" }] };
    expect(subdivisionOf(barOf([dotted, dotted, dotted, dotted], { num: 12, den: 8 }))).toBe("eighth");
    expect(subdivisionOf(barOf([dotted, dotted], { num: 6, den: 8 }))).toBe("eighth");
    // A 4/4 chart whose second bar is its own 6/8: that bar's unit is the floor there, through the bar's own meter.
    const quarters = barOf([hit("1/4"), hit("1/4"), hit("1/4"), hit("1/4")]);
    const twoMeters: Chart = { ...quarters, bars: [quarters.bars[0]!, { timeSignature: { num: 6, den: 8 }, voices: [{ stem: "up", events: [dotted, dotted] }] }] };
    expect(subdivisionOf(twoMeters)).toBe("eighth");
    expect(subdivisionOf(barOf([hit("1/4"), hit("1/4"), hit("1/4"), hit("1/4")]))).toBe("quarter");
  });

  it("takes a tuplet's grid whatever its position, calls sixteenths beside a tuplet mixed, and has no word for the rest", () => {
    // An eighth triplet over quarters is triplet: the triplet is what the chart adds.
    expect(subdivisionOf(barOf([hit("1/4"), hit("1/4"), hit("1/4"), tuplet("1/8", 3, 2)]))).toBe("triplet");
    expect(subdivisionOf(barOf([hit("1/4"), hit("1/4"), hit("1/4"), tuplet("1/16", 6, 4)]))).toBe("sextuplet");
    expect(subdivisionOf(barOf([hit("1/8"), hit("1/16"), hit("1/16"), hit("1/4"), hit("1/4"), tuplet("1/8", 3, 2)]))).toBe("mixed");
    // A quintuplet, and a note landing on a thirty-second: grids the tag has no word for.
    expect(subdivisionOf(barOf([hit("1/4"), hit("1/4"), hit("1/4"), tuplet("1/16", 5, 4)]))).toBe("mixed");
    expect(subdivisionOf(barOf([hit("1/32"), hit("1/32"), hit("1/16"), hit("1/8"), hit("1/4"), hit("1/2")]))).toBe("mixed");
  });
});

describe("withDerivedTags", () => {
  it("writes the limbs a chart plays, hands back one that already names them, and drops a stale tag when the notes are gone", () => {
    const money = CHARTS.find((c) => c.title.startsWith("The money beat"))!;
    expect(withDerivedTags(money)).toEqual(money);
    const fresh = newChartDocument("11111111-0000-0000-0000-000000000031", "Untagged");
    const bar = money.bars[0]!;
    const tagged = withDerivedTags({ ...fresh, bars: [bar] });
    expect(tagged.tags?.limbs).toEqual(money.tags!.limbs);
    expect(tagged.tags?.subdivision).toBe(money.tags!.subdivision);
    // Every note deleted: the limbs the chart used to name go with them, and a tag bag left empty goes too.
    const silent = { ...tagged, bars: [{ voices: [{ stem: "up" as const, events: [{ dur: "1/4" as const, rest: true }] }] }] };
    const settled = withDerivedTags(silent);
    expect(settled.tags?.limbs).toBeUndefined();
    expect(settled.tags?.subdivision).toBeUndefined();
    expect("tags" in settled).toBe(false);
    // A chart with other tags keeps them and loses only the stale limbs and subdivision.
    const kept = withDerivedTags({ ...silent, tags: { limbs: ["RH"], subdivision: "eighth", difficulty: 1 } });
    expect(kept.tags).toEqual({ difficulty: 1 });
  });
});
