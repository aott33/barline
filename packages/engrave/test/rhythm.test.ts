import { readFileSync } from "node:fs";
import type { Chart, Voice } from "@barline/chart-schema";
import { F } from "../src/rational";
import schema from "@barline/chart-schema/schema";
import { KEY, beamGroups, beamLevel, beatGroups, placeVoice, voiceLength } from "../src/rhythm";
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
});

describe("fixtures", () => {
  for (const name of ["teacher-beats.chart.json", "example-ghost-groove.chart.json"]) {
    it(`${name} passes the semantic rules`, () => { expect(validateChart(fixture(name))).toEqual([]); });
  }
  const rules = (c: Chart) => validateChart(c).map((i) => i.rule);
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

describe("standard key", () => {
  it("matches the drum enum in the schema", () => {
    expect(Object.keys(KEY).sort()).toEqual([...schema.$defs.drum.enum].sort());
  });
});
