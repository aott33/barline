import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { Bar, Chart, Event, TimeSignature } from "@barline/chart-schema";
import { F, SP, engrave, type Shapes } from "barline-engrave";
import { ONE_VOICE_RESTS, TWO_VOICE_RESTS, drumKeyRow, markRows, marksExcerpt, restRows, restShapes, restsNote, signsExcerpt, usedMarks, usedRests, usedSigns } from "./legend";

const fixture = (name: string): Chart => JSON.parse(readFileSync(new URL(`../../../../packages/chart-schema/fixtures/${name}`, import.meta.url), "utf8"));

describe("notation help legends", () => {
  it("lists the drums a chart uses, low to high", () => {
    const row = drumKeyRow(fixture("teacher-beats.chart.json"));
    expect(row.labels.map((l) => l.lines.join(" "))).toEqual(["Kick", "Snare", "Hi-hat"]);
  });
  it("explains the repeat-bar sign and the repeat count when the chart uses them", () => {
    const signs = usedSigns(fixture("example-ghost-groove.chart.json"));
    expect(signs.map((s) => s.label)).toEqual(["Repeat bar", "Repeat sign"]);
    expect(signs[1]!.muted).toBe("go back to the opening sign, 3 times in total");
    const legend = signsExcerpt(fixture("example-ghost-groove.chart.json"))!;
    expect(legend.labels.length).toBe(2);
    // the x3 count survives the crop so the reader sees the sign they see in the chart
    expect(legend.shapes.some((s) => s.t === "text" && s.s === "x3")).toBe(true);
  });
  it("omits the signs row for a chart without repeats", () => {
    expect(signsExcerpt(fixture("teacher-beats.chart.json"))).toBeNull();
    expect(marksExcerpt(fixture("teacher-beats.chart.json"))).toBeNull();
  });
});

const chartOf = (ts: TimeSignature, bars: Bar[]): Chart => ({ schemaVersion: "1.0", id: "t", title: "t", timeSignature: ts, tempo: { bpm: 90 }, bars });
const hats = (n: number): Bar["voices"][number] => ({ stem: "up", events: Array.from({ length: n }, () => ({ dur: "1/8" as const, notes: [{ drum: "hihat" }] })) });

describe("rests in the key", () => {
  it("lists each rest value once with the teacher's name and how long to wait, and says the two heights when the feet have their own stems", () => {
    // The owner's groove: hi-hat eighths above, the kick with quarter rests on 2 and 4 on its own stem.
    const chart = chartOf({ num: 4, den: 4 }, [{
      voices: [hats(8), { stem: "down", events: [
        { dur: "1/8", notes: [{ drum: "kick" }] }, { dur: "1/8", notes: [{ drum: "kick" }] }, { dur: "1/4", rest: true },
        { dur: "1/4", notes: [{ drum: "kick" }] }, { dur: "1/4", rest: true },
      ] }],
    }]);
    expect(usedRests(chart).map((r) => [r.label, r.muted])).toEqual([["Quarter rest", "Wait one beat"]]);
    expect(restsNote(chart)).toBe(TWO_VOICE_RESTS);
    expect(restRows(chart).map((r) => r.label)).toEqual(["Quarter rest"]);
    expect(restRows(chart)[0]!.legend.shapes.some((s) => s.t === "path")).toBe(true);
  });

  it("orders longest first, the dotted value before its plain one, and counts in beats where the chart counts quarters", () => {
    const chart = chartOf({ num: 4, den: 4 }, [
      { voices: [{ stem: "up", events: [
        { dur: "1/8", rest: true }, { dur: "1/8", notes: [{ drum: "snare" }] }, { dur: "1/4", dots: 1, rest: true }, { dur: "1/8", notes: [{ drum: "snare" }] },
        { dur: "1/16", rest: true }, { dur: "1/16", notes: [{ drum: "snare" }] }, { dur: "1/8", notes: [{ drum: "snare" }] }, { dur: "1/4", rest: true },
      ] }] },
      { voices: [{ stem: "up", events: [{ dur: "1/2", rest: true }, { dur: "1/2", notes: [{ drum: "snare" }] }] }] },
    ]);
    expect(usedRests(chart).map((r) => [r.label, r.muted])).toEqual([
      ["Half rest", "Wait two beats"], ["Dotted quarter rest", "Wait a beat and a half"], ["Quarter rest", "Wait one beat"],
      ["Eighth rest", "Wait half a beat"], ["Sixteenth rest", "Wait a quarter of a beat"],
    ]);
    expect(restsNote(chart)).toBe(ONE_VOICE_RESTS);
  });

  it("calls a voice that is one rest of the bar a whole rest whatever it is written as, and counts in counts under an eighth meter", () => {
    // A dotted half rest alone in 3/4 prints as a whole rest, and so does a written 1/1; the key says the same.
    const three = chartOf({ num: 3, den: 4 }, [{ voices: [{ stem: "up", events: [{ dur: "1/2", dots: 1, rest: true }] }] }]);
    expect(usedRests(three).map((r) => [r.label, r.muted, r.dots])).toEqual([["Whole rest", "Wait the whole bar", 0]]);
    const six = chartOf({ num: 6, den: 8 }, [
      { voices: [{ stem: "up", events: [{ dur: "1/1", rest: true }] }] },
      { voices: [{ stem: "up", events: [
        { dur: "1/8", notes: [{ drum: "snare" }] }, { dur: "1/8", rest: true }, { dur: "1/8", notes: [{ drum: "snare" }] },
        { dur: "1/4", dots: 1, rest: true },
      ] }] },
    ]);
    expect(usedRests(six).map((r) => [r.label, r.muted])).toEqual([
      ["Whole rest", "Wait the whole bar"], ["Dotted quarter rest", "Wait one beat, three counts"], ["Eighth rest", "Wait one count"],
    ]);
    // 7/8 counts in eighths too, but three of them are not a beat there.
    const seven = chartOf({ num: 7, den: 8 }, [{ voices: [{ stem: "up", events: [
      { dur: "1/4", notes: [{ drum: "snare" }] }, { dur: "1/4", rest: true }, { dur: "1/4", dots: 1, rest: true },
    ] }] }]);
    expect(usedRests(seven).map((r) => [r.label, r.muted])).toEqual([["Dotted quarter rest", "Wait three counts"], ["Quarter rest", "Wait two counts"]]);
    // A bar's meter carries forward to the bars after it, the way the engraver reads it.
    const change = chartOf({ num: 4, den: 4 }, [
      { timeSignature: { num: 3, den: 4 }, voices: [{ stem: "up", events: [{ dur: "1/4", notes: [{ drum: "snare" }] }, { dur: "1/2", notes: [{ drum: "snare" }] }] }] },
      { voices: [{ stem: "up", events: [{ dur: "1/2", dots: 1, rest: true }] }] },
    ]);
    expect(usedRests(change).map((r) => r.label)).toEqual(["Whole rest"]);
  });

  it("counts a rest inside a triplet as the plain eighth rest the reader sees, and says nothing for a chart without rests", () => {
    const shuffle = chartOf({ num: 4, den: 4 }, [{ voices: [{ stem: "up", events: [
      { tuplet: { actual: 3, normal: 2, base: "1/8" }, events: [{ dur: "1/8", notes: [{ drum: "snare" }] }, { dur: "1/8", rest: true }, { dur: "1/8", notes: [{ drum: "snare" }] }] },
      { dur: "1/4", notes: [{ drum: "snare" }] }, { dur: "1/2", notes: [{ drum: "snare" }] },
    ] }] }]);
    // The label is the plain one the reader sees under the 3; the length is the real third of a beat.
    expect(usedRests(shuffle).map((r) => [r.label, r.muted])).toEqual([["Eighth rest", "Wait a third of a beat"]]);
    expect(usedRests(fixture("catalogue/4-half-time-shuffle-ghost-notes.chart.json")).find((r) => r.label === "Eighth rest")!.muted).toBe("Wait a third of a beat");
    // With a plain eighth rest in the chart as well, the plain length wins the row.
    const both = chartOf({ num: 4, den: 4 }, [...shuffle.bars, { voices: [{ stem: "up", events: [{ dur: "1/8", rest: true }, { dur: "1/8", notes: [{ drum: "snare" }] }, { dur: "1/2", rest: true }, { dur: "1/4", notes: [{ drum: "snare" }] }] }] }]);
    expect(usedRests(both).map((r) => [r.label, r.muted])).toEqual([["Half rest", "Wait two beats"], ["Eighth rest", "Wait half a beat"]]);
    expect(usedRests(fixture("teacher-beats.chart.json"))).toEqual([]);
    expect(restsNote(fixture("teacher-beats.chart.json"))).toBeNull();
    expect(restRows(fixture("teacher-beats.chart.json"))).toEqual([]);
  });

  it("draws every rest at the height the engraver gives it in a single voice", () => {
    // The key duplicates the engraver's height rule rather than engraving a rest, because a lone rest that fills
    // its bar prints as a whole rest. This holds the two together: a quarter rest and a whole rest engraved in a
    // real bar land on the same lines as the key's.
    const yOf = (S: Shapes) => S.map((s) => (s.t === "rect" ? s.y : s.t === "circle" ? s.cy : s.t === "path" ? Number(/,(-?[\d.]+)/.exec(s.d)![1]) : NaN));
    const quarter = engrave(chartOf({ num: 2, den: 4 }, [{ voices: [{ stem: "up", events: [{ dur: "1/4", rest: true }, { dur: "1/4", notes: [{ drum: "snare" }] }] }] }]), { width: 400 });
    const box = quarter.boxes[0]!;
    const engravedQuarter = quarter.shapes.filter((s) => s.t === "path" && s.w === 3.6);
    const keyQuarter: Shapes = [];
    restShapes(keyQuarter, { written: F(1, 4), dots: 0, whole: false }, 0, box.staffTop);
    expect(yOf(keyQuarter.filter((s) => s.t === "path" && s.w === 3.6))).toEqual(yOf(engravedQuarter));
    expect(yOf(engravedQuarter)[0]).toBe(box.staffTop + 2 * SP - 13);

    const whole = engrave(chartOf({ num: 4, den: 4 }, [{ voices: [{ stem: "up", events: [{ dur: "1/1", rest: true }] }] }]), { width: 400 });
    const keyWhole: Shapes = [];
    restShapes(keyWhole, { written: F(1, 1), dots: 0, whole: true }, 0, whole.boxes[0]!.staffTop);
    expect(yOf(keyWhole)).toEqual(yOf(whole.shapes.filter((s) => s.t === "rect" && s.h === 4.5)));

    // The half rest sits on its own line and the dot has its own offset in the engraver, so both are held too.
    const half = engrave(chartOf({ num: 4, den: 4 }, [{ voices: [{ stem: "up", events: [{ dur: "1/2", rest: true }, { dur: "1/2", notes: [{ drum: "snare" }] }] }] }]), { width: 400 });
    const keyHalf: Shapes = [];
    restShapes(keyHalf, { written: F(1, 2), dots: 0, whole: false }, 0, half.boxes[0]!.staffTop);
    expect(yOf(keyHalf)).toEqual(yOf(half.shapes.filter((s) => s.t === "rect" && s.h === 4.5)));
    const dotted = engrave(chartOf({ num: 4, den: 4 }, [{ voices: [{ stem: "up", events: [
      { dur: "1/8", dots: 1, rest: true }, { dur: "1/16", notes: [{ drum: "snare" }] }, { dur: "1/4", notes: [{ drum: "snare" }] }, { dur: "1/2", notes: [{ drum: "snare" }] },
    ] }] }]), { width: 400 });
    const keyDotted: Shapes = [];
    restShapes(keyDotted, { written: F(1, 8), dots: 1, whole: false }, 0, dotted.boxes[0]!.staffTop);
    const dotsOf = (S: Shapes) => S.filter((s) => s.t === "circle" && s.r === 1.8).map((s) => (s.t === "circle" ? s.cy : NaN));
    expect(dotsOf(keyDotted)).toEqual(dotsOf(dotted.shapes));
  });
});

describe("a dot, a tie and a tuplet in the key", () => {
  const catalogue = (name: string) => fixture(`catalogue/${name}`);
  const labels = (c: Chart) => usedMarks(c).map((m) => m.label);

  it("gives a chart a Dot row for its first dotted note, drawn with the note that fills out its beat", () => {
    const bossa = catalogue("3-bossa-cross-stick.chart.json");
    const dot = usedMarks(bossa).find((m) => m.label === "Dot")!;
    expect(dot.muted).toBe("Kick");
    expect(dot.ts).toEqual({ num: 2, den: 4 });
    expect((dot.bar.voices[0]!.events as Event[]).map((e) => [e.dur, e.dots ?? 0])).toEqual([["1/4", 1], ["1/8", 0]]);
    const hats = catalogue("3-sixteenth-hihat-open-hats.chart.json");
    expect(usedMarks(hats).find((m) => m.label === "Dot")!.ts).toEqual({ num: 1, den: 4 });
    // A double dotted note keeps both dots, and the filler is what the dots leave.
    const twice = chartOf({ num: 4, den: 4 }, [{ voices: [{ stem: "up", events: [{ dur: "1/4", dots: 2, notes: [{ drum: "snare" }] }, { dur: "1/16", notes: [{ drum: "snare" }] }, { dur: "1/2", notes: [{ drum: "snare" }] }] }] }]);
    const twiceDot = usedMarks(twice).find((m) => m.label === "Dot")!;
    expect((twiceDot.bar.voices[0]!.events as Event[]).map((e) => [e.dur, e.dots ?? 0])).toEqual([["1/4", 2], ["1/16", 0]]);
    expect(twiceDot.ts).toEqual({ num: 2, den: 4 });
    // A dotted rest is not a dot on a note: the rests row says what it is.
    const rested = chartOf({ num: 4, den: 4 }, [{ voices: [{ stem: "up", events: [{ dur: "1/4", dots: 1, rest: true }, { dur: "1/8", notes: [{ drum: "snare" }] }, { dur: "1/2", notes: [{ drum: "snare" }] }] }] }]);
    expect(labels(rested)).toEqual([]);
  });

  it("gives a chart with a tie one Tie row, an eighth held into a quarter on the cymbal it ties", () => {
    const sheet = fixture("conventions-sheet.chart.json");
    const tie = usedMarks(sheet).find((m) => m.label === "Tie")!;
    expect(tie.ts).toEqual({ num: 3, den: 8 });
    expect((tie.bar.voices[0]!.events as Event[]).map((e) => [e.dur, !!e.tie])).toEqual([["1/8", true], ["1/4", false]]);
    expect(labels(catalogue("2-shuffle-hihat-backbeat.chart.json"))).not.toContain("Tie");
  });

  it("names the tuplet the chart has and draws the chart's own first clean one, after the head marks and before sticking", () => {
    const shuffle = catalogue("2-shuffle-hihat-backbeat.chart.json");
    const trip = usedMarks(shuffle).find((m) => m.label === "Triplet")!;
    expect(trip.ts).toEqual({ num: 1, den: 4 });
    // The shuffle's own figure under the 3, a quarter and an eighth, not three even notes it never plays.
    const inner = (trip.bar.voices[0]!.events[0] as { events: { dur: string }[] }).events.map((e) => e.dur);
    expect(inner).toEqual(["1/4", "1/8"]);
    expect(labels(catalogue("4-sextuplet-fill.chart.json"))).toContain("Sextuplet");
    const sheetMarks = usedMarks(fixture("conventions-sheet.chart.json"));
    expect(sheetMarks.map((m) => m.label).filter((l) => l.endsWith("riplet") || l === "Sextuplet")).toEqual(["Triplet", "Quarter-note triplet", "Sextuplet"]);
    // A quarter-note triplet spans two beats, so its row says so and takes no meaning line from the one-beat triplet.
    const quarterTrip = sheetMarks.find((m) => m.label === "Quarter-note triplet")!;
    expect(quarterTrip.ts).toEqual({ num: 2, den: 4 });
    expect(quarterTrip.muted).toMatch(/, three notes over two beats$/);
    expect(sheetMarks.find((m) => m.label === "Sextuplet")!.width).toBe(120);
    // Other shapes: a triplet over sixteenths fits an eighth, and an odd one is named by its numbers.
    const odd = chartOf({ num: 4, den: 4 }, [{ voices: [{ stem: "up", events: [
      { tuplet: { actual: 3, normal: 2, base: "1/16" }, events: [{ dur: "1/16", notes: [{ drum: "snare" }] }, { dur: "1/16", notes: [{ drum: "snare" }] }, { dur: "1/16", notes: [{ drum: "snare" }] }] },
      { dur: "1/8", notes: [{ drum: "snare" }] },
      { tuplet: { actual: 5, normal: 4, base: "1/16" }, events: Array.from({ length: 5 }, () => ({ dur: "1/16" as const, notes: [{ drum: "snare" }] })) },
      { dur: "1/2", notes: [{ drum: "snare" }] },
    ] }] }]);
    expect(usedMarks(odd).map((m) => [m.label, m.muted, m.ts])).toEqual([["Triplet", "Snare", { num: 1, den: 8 }], ["Tuplet", "5 in the space of 4", { num: 1, den: 4 }]]);
    // Order: head marks, the roll, then the length marks, then sticking and dynamics.
    const ghost = catalogue("4-half-time-shuffle-ghost-notes.chart.json");
    const order = labels(ghost);
    expect(order.indexOf("Ghost note")).toBeLessThan(order.indexOf("Triplet"));
    const withSticking = chartOf({ num: 4, den: 4 }, [{ voices: [{ stem: "up", events: [
      { tuplet: { actual: 3, normal: 2, base: "1/8" }, events: [{ dur: "1/8", notes: [{ drum: "snare", sticking: "R" }] }, { dur: "1/8", notes: [{ drum: "snare" }] }, { dur: "1/8", notes: [{ drum: "snare" }] }] },
      { dur: "1/4", notes: [{ drum: "snare" }] }, { dur: "1/2", notes: [{ drum: "snare" }] },
    ] }] }]);
    expect(labels(withSticking)).toEqual(["Triplet", "Sticking"]);
    // A tuplet with a rest in it is drawn as even notes; the rest has its own row.
    const rested = chartOf({ num: 4, den: 4 }, [{ voices: [{ stem: "up", events: [
      { tuplet: { actual: 3, normal: 2, base: "1/8" }, events: [{ dur: "1/8", notes: [{ drum: "snare" }] }, { dur: "1/8", rest: true }, { dur: "1/8", notes: [{ drum: "snare" }] }] },
      { dur: "1/4", notes: [{ drum: "snare" }] }, { dur: "1/2", notes: [{ drum: "snare" }] },
    ] }] }]);
    const even = (usedMarks(rested)[0]!.bar.voices[0]!.events[0] as { events: { rest?: boolean }[] }).events;
    expect(even.every((e) => !e.rest)).toBe(true);
  });

  it("engraves each length mark in its own meter, so the 3 and the tie survive the crop", () => {
    const rows = markRows(catalogue("2-shuffle-hihat-backbeat.chart.json"));
    const trip = rows.find((r) => r.label === "Triplet")!;
    expect(trip.legend.shapes.some((s) => s.t === "text" && s.s === "3")).toBe(true);
    const tie = markRows(fixture("conventions-sheet.chart.json")).find((r) => r.label === "Tie")!;
    // The arc is the one unfilled path in the row; flags and heads are filled.
    expect(tie.legend.shapes.some((s) => s.t === "path" && !s.fill)).toBe(true);
    const dot = markRows(catalogue("3-bossa-cross-stick.chart.json")).find((r) => r.label === "Dot")!;
    expect(dot.legend.shapes.some((s) => s.t === "circle")).toBe(true);
  });
});
