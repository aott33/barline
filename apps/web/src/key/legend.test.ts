import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { Bar, Chart, TimeSignature } from "@barline/chart-schema";
import { F, SP, engrave, type Shapes } from "barline-engrave";
import { ONE_VOICE_RESTS, TWO_VOICE_RESTS, drumKeyRow, marksExcerpt, restRows, restShapes, restsNote, signsExcerpt, usedRests, usedSigns } from "./legend";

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
