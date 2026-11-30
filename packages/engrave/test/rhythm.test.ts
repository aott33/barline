import { readFileSync, readdirSync } from "node:fs";
import type { Chart, TimeSignature, Voice } from "@barline/chart-schema";
import { F } from "../src/rational";
import schema from "@barline/chart-schema/schema";
import { KEY, barContexts, beamGroups, beamLevel, beatGroups, countLabels, placeVoice, quarterBpm, tempoMarkOf, voiceLength } from "../src/rhythm";
import { validateChart } from "../src/validate";

const fixture = (name: string): Chart => JSON.parse(readFileSync(new URL(`../../chart-schema/fixtures/${name}`, import.meta.url), "utf8"));
const eighths = (n: number, drum = "hihat"): Voice => ({ stem: "up", events: Array.from({ length: n }, () => ({ dur: "1/8", notes: [{ drum }] })) });

describe("placement", () => {
  it("positions events exactly", () => {
    const p = placeVoice(eighths(8));
    expect(p.map((x) => x.pos.toString())).toEqual(["0/1", "1/8", "1/4", "3/8", "1/2", "5/8", "3/4", "7/8"]);
    expect(voiceLength(eighths(8)).eq(F(1))).toBe(true);
  });
  it("scales tuplets", () => {
    const v: Voice = { stem: "up", events: [{ tuplet: { actual: 3, normal: 2, base: "1/8" }, events: [{ dur: "1/8", notes: [{ drum: "snare" }] }, { dur: "1/8", notes: [{ drum: "snare" }] }, { dur: "1/8", notes: [{ drum: "snare" }] }] }, { dur: "1/4", rest: true }, { dur: "1/2", rest: true }] };
    const p = placeVoice(v);
    expect(p[1]!.pos.toString()).toBe("1/12");
    expect(p[3]!.pos.toString()).toBe("1/4");
    expect(voiceLength(v).eq(F(1))).toBe(true);
  });
  it("dots", () => {
    const v: Voice = { stem: "up", events: [{ dur: "1/8", dots: 1, notes: [{ drum: "snare" }] }, { dur: "1/16", notes: [{ drum: "snare" }] }, { dur: "1/2", rest: true }, { dur: "1/4", rest: true }] };
    expect(voiceLength(v).eq(F(1))).toBe(true);
  });
});

describe("beaming", () => {
  it("levels", () => { expect(beamLevel(F(1, 4))).toBe(0); expect(beamLevel(F(1, 8))).toBe(1); expect(beamLevel(F(1, 16))).toBe(2); expect(beamLevel(F(1, 32))).toBe(3); });
  it("beat groups for 4/4, 6/8, 5/4 [3,2]", () => {
    expect(beatGroups({ num: 4, den: 4 }).length).toBe(4);
    expect(beatGroups({ num: 6, den: 8 }).length).toBe(2);
    expect(beatGroups({ num: 5, den: 4, beaming: [3, 2] }).map((g) => g.end.toString())).toEqual(["3/4", "5/4"]);
  });
  it("straight eighths beam across the half bar (the teacher's rule)", () => {
    const g = beamGroups(placeVoice(eighths(8)), { num: 4, den: 4 });
    expect(g.map((x) => x.length)).toEqual([4, 4]);
  });
  it("a sixteenth breaks the half bar back into beats", () => {
    const v: Voice = { stem: "up", events: [{ dur: "1/16", notes: [{ drum: "hihat" }] }, { dur: "1/16", notes: [{ drum: "hihat" }] }, ...eighths(7).events] };
    const g = beamGroups(placeVoice(v), { num: 4, den: 4 });
    expect(g.map((x) => x.length)).toEqual([3, 2, 4]);
  });
  it("a rest breaks the merge", () => {
    const v: Voice = { stem: "up", events: [{ dur: "1/8", rest: true }, ...eighths(7).events] };
    expect(beamGroups(placeVoice(v), { num: 4, den: 4 }).map((x) => x.length)).toEqual([2, 2, 4]);
  });
  it("compound meter beams in threes", () => {
    const v: Voice = { stem: "up", events: eighths(6).events };
    expect(beamGroups(placeVoice(v), { num: 6, den: 8 }).map((x) => x.length)).toEqual([3, 3]);
  });
  it("odd quarter meters beam per beat: 3/4 eighths give 2+2+2, 4/4 still 4+4", () => {
    expect(beamGroups(placeVoice(eighths(6)), { num: 3, den: 4 }).map((x) => x.length)).toEqual([2, 2, 2]);
    expect(beamGroups(placeVoice(eighths(10)), { num: 5, den: 4 }).map((x) => x.length)).toEqual([2, 2, 2, 2, 2]);
    expect(beamGroups(placeVoice(eighths(8)), { num: 4, den: 4 }).map((x) => x.length)).toEqual([4, 4]);
    expect(beamGroups(placeVoice(eighths(4)), { num: 2, den: 4 }).map((x) => x.length)).toEqual([4]);
  });
});

/** Every chart file under the fixtures folder, including catalogue/, relative to that folder. */
const FIXTURES_DIR = new URL("../../chart-schema/fixtures/", import.meta.url);
const allFixtures = (): string[] =>
  (readdirSync(FIXTURES_DIR, { recursive: true, encoding: "utf8" }) as string[])
    .filter((f) => f.endsWith(".chart.json"))
    .map((f) => f.split("\\").join("/"))
    .sort();

describe("fixtures", () => {
  const files = allFixtures();
  it("finds the two reference fixtures among the chart files", () => {
    expect(files).toEqual(expect.arrayContaining(["teacher-beats.chart.json", "example-ghost-groove.chart.json"]));
  });
  for (const name of files) {
    it(`${name} passes the semantic rules`, () => { expect(validateChart(fixture(name))).toEqual([]); });
  }
  const rules = (c: Chart) => validateChart(c).map((i) => i.rule);
  it("rule 9 bounds the size of a chart: bars, events in a voice, and the strings a screen shows", () => {
    const c = fixture("teacher-beats.chart.json");
    const bar = c.bars[0]!;
    expect(rules({ ...c, bars: Array.from({ length: 200 }, () => bar) })).toEqual([]);
    expect(rules({ ...c, bars: Array.from({ length: 201 }, () => bar) })).toEqual([9]);
    const sixteenths = { ...bar, voices: [{ stem: "up" as const, events: Array.from({ length: 64 }, () => ({ dur: "1/64" as const, notes: [{ drum: "snare" }] })) }] };
    expect(rules({ ...c, bars: [sixteenths] })).toEqual([]);
    const tooMany = { ...bar, voices: [{ stem: "up" as const, events: [{ tuplet: { actual: 65, normal: 64, base: "1/64" as const }, events: Array.from({ length: 65 }, () => ({ dur: "1/64" as const, notes: [{ drum: "snare" }] })) }] }] };
    expect(rules({ ...c, bars: [tooMany] })).toContain(9);
    expect(rules({ ...c, notes: "x".repeat(2000) })).toEqual([]);
    expect(rules({ ...c, notes: "x".repeat(2001) })).toEqual([9]);
    expect(rules({ ...c, title: "x".repeat(121) })).toEqual([9]);
    expect(rules({ ...c, bars: [{ ...bar, section: "x".repeat(41), text: "y".repeat(41) }] })).toEqual([9, 9]);
  });
  it("catches a short voice", () => {
    const c = fixture("teacher-beats.chart.json");
    c.bars[0]!.voices[0]!.events.pop();
    expect(rules(c)).toContain(1);
  });
  it("catches a tuplet whose inner sum is off", () => {
    const c = fixture("example-ghost-groove.chart.json");
    const tup = c.bars[2]!.voices[0]!.events.find((i) => "tuplet" in i) as { events: unknown[] };
    tup.events.pop();
    expect(rules(c)).toContain(2);
  });
  it("catches the same drum twice in one event", () => {
    const c = fixture("teacher-beats.chart.json");
    (c.bars[0]!.voices[0]!.events[0] as { notes: unknown[] }).notes = [{ drum: "snare" }, { drum: "snare" }];
    expect(rules(c)).toContain(3);
  });
  it("catches an ending out of sequence", () => {
    const c = fixture("example-ghost-groove.chart.json");
    c.bars[1]!.ending = 2;
    expect(rules(c)).toContain(5);
  });
  it("catches a repeatEnd with no start, but allows one on the first bar", () => {
    const c = fixture("teacher-beats.chart.json");
    c.bars[3]!.repeatEnd = 2;
    expect(rules(c)).toContain(6);
    const d = fixture("teacher-beats.chart.json");
    d.bars[0]!.repeatEnd = 2;
    expect(rules(d)).not.toContain(6);
  });
  it("requires unknown drums to be declared in the kit", () => {
    const c = fixture("teacher-beats.chart.json");
    (c.bars[0]!.voices[0]!.events[0] as { notes: unknown[] }).notes = [{ drum: "cajon" }];
    expect(rules(c)).toContain(7);
    c.kit = { cajon: { label: "Cajon", staffPosition: 2.5 } };
    expect(rules(c)).not.toContain(7);
  });
  it("catches open hi-hat on a snare", () => {
    const c = fixture("teacher-beats.chart.json");
    (c.bars[0]!.voices[0]!.events[0] as { notes: unknown[] }).notes = [{ drum: "snare", art: ["open"] }];
    expect(validateChart(c).map((i) => i.rule)).toContain(4);
  });
  it("refuses to publish an import", () => {
    const c = fixture("teacher-beats.chart.json");
    c.rights = { source: "imported", status: "published" };
    expect(rules(c)).toContain(8);
  });
});

describe("tempo marks", () => {
  const withTempo = (tempo: Chart["tempo"], ts: Chart["timeSignature"] = { num: 12, den: 8 }): Chart =>
    ({ schemaVersion: "1.0", id: "t", title: "t", tempo, timeSignature: ts, bars: [{ voices: [] }, { voices: [] }] });
  it("reads a plain number as quarter notes per minute", () => {
    const c = barContexts(withTempo({ bpm: 96 }))[0]!;
    expect(c.bpm).toBe(96);
    expect(c.tempo).toEqual({ bpm: 96, unit: "1/4", dots: 0 });
  });
  it("converts dotted quarter 64 to quarter 96 exactly, keeping the written mark", () => {
    const c = barContexts(withTempo({ bpm: 64, unit: "1/4", dots: 1 }))[0]!;
    expect(c.bpm).toBe(96);
    expect(c.tempo).toEqual({ bpm: 64, unit: "1/4", dots: 1 });
    expect(quarterBpm({ bpm: 70, unit: "1/2", dots: 0 })).toBe(140);
    expect(quarterBpm({ bpm: 200, unit: "1/8", dots: 0 })).toBe(100);
    expect(quarterBpm({ bpm: 40, unit: "1/2", dots: 1 })).toBe(120);
  });
  it("fills the defaults when a chart has no tempo", () => {
    expect(tempoMarkOf(undefined)).toEqual({ bpm: 100, unit: "1/4", dots: 0 });
  });
  it("a bar's tempo change keeps the unit in force unless it names one", () => {
    const c = withTempo({ bpm: 64, unit: "1/4", dots: 1 });
    c.bars[1]!.tempo = { bpm: 72 };
    expect(barContexts(c)[1]!.tempo).toEqual({ bpm: 72, unit: "1/4", dots: 1 });
    expect(barContexts(c)[1]!.bpm).toBe(108);
    c.bars[1]!.tempo = { bpm: 72, unit: "1/8" };
    expect(barContexts(c)[1]!.tempo).toEqual({ bpm: 72, unit: "1/8", dots: 0 });
    expect(barContexts(c)[1]!.bpm).toBe(36);
  });
  it("the catalogue shuffle in 12/8 is written dotted quarter = 64 and plays at quarter 96", () => {
    const c = barContexts(fixture("catalogue/3-twelve-eight-blues-shuffle.chart.json"))[0]!;
    expect(c.tempo).toEqual({ bpm: 64, unit: "1/4", dots: 1 });
    expect(c.bpm).toBe(96);
  });
});

describe("standard key", () => {
  it("matches the drum enum in the schema", () => {
    expect(Object.keys(KEY).sort()).toEqual([...schema.$defs.drum.enum].sort());
  });
});

describe("countLabels", () => {
  const bar = (...voices: Voice[]) => ({ voices });
  const show = (c: { pos: { toString(): string }; label: string }[]) => c.map((x) => `${x.label}@${x.pos.toString()}`);
  it("counts straight eighths in 4/4 as 1 + 2 + 3 + 4 +", () => {
    expect(show(countLabels(bar(eighths(8)), { num: 4, den: 4 }))).toEqual([
      "1@0/1", "+@1/8", "2@1/4", "+@3/8", "3@1/2", "+@5/8", "4@3/4", "+@7/8",
    ]);
  });
  it("counts a beat with a sixteenth as 1 e + a and leaves the other beats alone", () => {
    const v: Voice = { stem: "up", events: [{ dur: "1/8", notes: [{ drum: "snare" }] }, { dur: "1/16", notes: [{ drum: "snare" }] }, { dur: "1/16", notes: [{ drum: "snare" }] }, ...eighths(6).events] };
    const c = countLabels(bar(v), { num: 4, den: 4 });
    expect(show(c.slice(0, 6))).toEqual(["1@0/1", "e@1/16", "+@1/8", "a@3/16", "2@1/4", "+@3/8"]);
    expect(c).toHaveLength(10);
  });
  it("counts a triplet beat as 2 trip let at exact thirds", () => {
    const trip = { tuplet: { actual: 3, normal: 2, base: "1/8" as const }, events: [{ dur: "1/8" as const, notes: [{ drum: "snare" }] }, { dur: "1/8" as const, notes: [{ drum: "tom1" }] }, { dur: "1/8" as const, notes: [{ drum: "tom2" }] }] };
    const v: Voice = { stem: "up", events: [{ dur: "1/4", notes: [{ drum: "snare" }] }, trip, { dur: "1/4", rest: true }, { dur: "1/4", rest: true }] };
    const c = countLabels(bar(v), { num: 4, den: 4 });
    // beats 1, 3 and 4 hold only quarter values, so they count as bare numbers
    expect(show(c)).toEqual(["1@0/1", "2@1/4", "trip@1/3", "let@5/12", "3@1/2", "4@3/4"]);
  });
  it("counts a bar of quarter notes as 1 2 3 4", () => {
    const q: Voice = { stem: "up", events: Array.from({ length: 4 }, () => ({ dur: "1/4" as const, notes: [{ drum: "snare" }] })) };
    expect(show(countLabels(bar(q), { num: 4, den: 4 }))).toEqual(["1@0/1", "2@1/4", "3@1/2", "4@3/4"]);
    // an eighth-level onset in another voice brings the "+" back on that beat only
    const kick: Voice = { stem: "down", events: [{ dur: "1/4", rest: true }, { dur: "1/8", rest: true }, { dur: "1/8", notes: [{ drum: "kick" }] }, { dur: "1/2", rest: true }] };
    expect(show(countLabels(bar(q, kick), { num: 4, den: 4 }))).toEqual(["1@0/1", "2@1/4", "+@3/8", "3@1/2", "4@3/4"]);
  });
  it("counts every eighth in 7/8 [2,2,3]: 1 2 3 4 5 6 7", () => {
    const ts: TimeSignature = { num: 7, den: 8, beaming: [2, 2, 3] };
    expect(show(countLabels(bar(eighths(7)), ts))).toEqual(["1@0/1", "2@1/8", "3@1/4", "4@3/8", "5@1/2", "6@5/8", "7@3/4"]);
    const v: Voice = { stem: "up", events: [...eighths(5).events, { dur: "1/16", notes: [{ drum: "snare" }] }, { dur: "1/16", notes: [{ drum: "snare" }] }, { dur: "1/8", notes: [{ drum: "snare" }] }] };
    expect(show(countLabels(bar(v), ts))).toEqual(["1@0/1", "2@1/8", "3@1/4", "4@3/8", "5@1/2", "6@5/8", "+@11/16", "7@3/4"]);
  });
  it("counts 5/8 [3,2] as 1 2 3 4 5 and 3/4 eighths as 1 + 2 + 3 +", () => {
    expect(show(countLabels(bar(eighths(5)), { num: 5, den: 8, beaming: [3, 2] })).map((s) => s.split("@")[0])).toEqual(["1", "2", "3", "4", "5"]);
    expect(show(countLabels(bar(eighths(6)), { num: 3, den: 4 }))).toEqual(["1@0/1", "+@1/8", "2@1/4", "+@3/8", "3@1/2", "+@5/8"]);
  });
  it("counts every eighth in 6/8, and the sixteenth rule looks across both voices", () => {
    expect(show(countLabels(bar(eighths(6)), { num: 6, den: 8 }))).toEqual(["1@0/1", "2@1/8", "3@1/4", "4@3/8", "5@1/2", "6@5/8"]);
    const kick: Voice = { stem: "down", events: [{ dur: "1/4", rest: true }, { dur: "1/4", rest: true }, { dur: "1/4", rest: true }, { dur: "1/16", notes: [{ drum: "kick" }] }, { dur: "1/8", dots: 1, rest: true }] };
    const c = countLabels(bar(eighths(8), kick), { num: 4, den: 4 });
    expect(show(c.slice(-4))).toEqual(["4@3/4", "e@13/16", "+@7/8", "a@15/16"]);
  });
  it("counts a beat that mixes sixteenths with a triplet as the number and a + only", () => {
    const rest = [{ dur: "1/4" as const, rest: true }, { dur: "1/2" as const, rest: true }];
    const trip = { tuplet: { actual: 3, normal: 2, base: "1/8" as const }, events: Array.from({ length: 3 }, () => ({ dur: "1/8" as const, notes: [{ drum: "kick" }] })) };
    // hands: four sixteenths; feet: a triplet across the same quarter
    const hands: Voice = { stem: "up", events: [...Array.from({ length: 4 }, () => ({ dur: "1/16" as const, notes: [{ drum: "snare" }] })), ...rest] };
    const feet: Voice = { stem: "down", events: [trip, ...rest] };
    expect(show(countLabels(bar(hands, feet), { num: 4, den: 4 }))).toEqual(["1@0/1", "+@1/8", "2@1/4", "3@1/2", "4@3/4"]);
    // no syllable where neither voice plays: a sixteenth then a dotted eighth leaves the midpoint silent
    const early: Voice = { stem: "up", events: [{ dur: "1/16", notes: [{ drum: "snare" }] }, { dur: "1/8", dots: 1, notes: [{ drum: "snare" }] }, ...rest] };
    expect(show(countLabels(bar(early, feet), { num: 4, den: 4 })).slice(0, 2)).toEqual(["1@0/1", "2@1/4"]);
    // a sixteenth pair against a sextuplet is the same situation
    const sext = { tuplet: { actual: 6, normal: 4, base: "1/16" as const }, events: Array.from({ length: 6 }, () => ({ dur: "1/16" as const, notes: [{ drum: "kick" }] })) };
    const pair: Voice = { stem: "up", events: [{ dur: "1/16", notes: [{ drum: "snare" }] }, { dur: "1/16", notes: [{ drum: "snare" }] }, { dur: "1/8", notes: [{ drum: "snare" }] }, ...rest] };
    expect(show(countLabels(bar(pair, { stem: "down", events: [sext, ...rest] }), { num: 4, den: 4 })).slice(0, 2)).toEqual(["1@0/1", "+@1/8"]);
    // a triplet alone still counts trip let, and sixteenths alone still count e + a
    expect(show(countLabels(bar(feet), { num: 4, den: 4 })).slice(0, 3)).toEqual(["1@0/1", "trip@1/12", "let@1/6"]);
    expect(show(countLabels(bar(hands), { num: 4, den: 4 })).slice(0, 4)).toEqual(["1@0/1", "e@1/16", "+@1/8", "a@3/16"]);
  });
});
