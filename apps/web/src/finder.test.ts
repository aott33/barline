import { describe, expect, it } from "vitest";
import type { Chart } from "@barline/chart-schema";
import { CHARTS } from "./charts";
import { FINDER_QUESTIONS, findCharts, finderAnswer, matchesAnswer } from "./finder";

const bare = (tags: Chart["tags"]): Chart => ({ schemaVersion: "1.0", id: "t", title: "t", tags, bars: [{ voices: [{ stem: "up", events: [{ dur: "1/1", rest: true }] }] }] });
const answer = (q: string, label: string) => {
  const a = finderAnswer(q, label);
  if (!a) throw new Error(`no answer ${label}`);
  return a;
};

describe("finder answers", () => {
  it("reads the four questions from the taxonomy", () => {
    expect(FINDER_QUESTIONS.map((q) => q.id)).toEqual(["music", "experience", "focus", "gear"]);
  });
  it("an empty genre on a chart matches every genre answer", () => {
    const pad = bare({ kind: "rudiment", techniques: ["double strokes"], limbs: ["RH", "LH"], difficulty: 3 });
    for (const o of FINDER_QUESTIONS[0]!.options) expect(matchesAnswer(pad, o)).toBe(true);
    expect(matchesAnswer(bare({ genre: [] }), answer("music", "Rock and pop"))).toBe(true);
  });
  it("a chart with a genre still has to match the genre asked for, and Don't mind takes any", () => {
    const blues = bare({ genre: ["blues"] });
    expect(matchesAnswer(blues, answer("music", "Jazz and blues"))).toBe(true);
    expect(matchesAnswer(blues, answer("music", "Rock and pop"))).toBe(false);
    expect(matchesAnswer(blues, answer("music", "Don't mind"))).toBe(true);
  });
  it("filters difficulty as a range, kind as a list, techniques and limbs by overlap", () => {
    const groove = bare({ kind: "groove", difficulty: 2, techniques: ["tempo control"], limbs: ["RH", "LH", "RF"] });
    expect(matchesAnswer(groove, answer("experience", "Under 6 months"))).toBe(true);
    expect(matchesAnswer(groove, answer("experience", "Longer"))).toBe(false);
    expect(matchesAnswer(groove, answer("focus", "Keeping a steady beat"))).toBe(true);
    expect(matchesAnswer(groove, answer("focus", "Fills"))).toBe(false);
    expect(matchesAnswer(groove, answer("focus", "My feet"))).toBe(false);
    expect(matchesAnswer(groove, answer("gear", "Full kit"))).toBe(true);
  });
});

describe("finder on the catalogue", () => {
  const padRudiments = CHARTS.filter((c) => c.tags?.kind === "rudiment" && !(c.tags?.genre?.length));
  it("the catalogue has a pad rudiment with no genre to protect", () => {
    expect(padRudiments.length).toBeGreaterThan(0);
  });
  it("Practice pad and Faster hands return the pad rudiment whatever genre was chosen", () => {
    for (const music of FINDER_QUESTIONS[0]!.options) {
      const pad = findCharts(CHARTS, [music, answer("gear", "Practice pad")]);
      const hands = findCharts(CHARTS, [music, answer("focus", "Faster hands")]);
      for (const c of padRudiments) {
        expect(pad.map((r) => r.id), `${music.label} + Practice pad`).toContain(c.id);
        expect(hands.map((r) => r.id), `${music.label} + Faster hands`).toContain(c.id);
      }
    }
  });
  it("My feet returns charts that work the feet and sorts easiest and slowest first", () => {
    const feet = findCharts(CHARTS, [answer("music", "Don't mind"), answer("focus", "My feet")]);
    expect(feet.length).toBeGreaterThan(0);
    expect(feet.every((c) => c.tags?.techniques?.some((t) => ["kick doubles", "hi-hat foot", "four on the floor"].includes(t)))).toBe(true);
    const levels = feet.map((c) => c.tags?.difficulty ?? 9);
    expect(levels).toEqual([...levels].sort((a, b) => a - b));
  });
});
