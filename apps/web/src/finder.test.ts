import { describe, expect, it } from "vitest";
import type { Chart } from "@barline/chart-schema";
import { CHARTS } from "./charts";
import { FINDER_QUESTIONS, PAD_ANSWER, chartDrums, finderAnswer, matchesAnswer } from "./finder";

const bare = (tags: Chart["tags"]): Chart => ({ schemaVersion: "1.0", id: "t", title: "t", tags, bars: [{ voices: [{ stem: "up", events: [{ dur: "1/1", rest: true }] }] }] });
const answer = (q: string, label: string) => {
  const a = finderAnswer(q, label);
  if (!a) throw new Error(`no answer ${label}`);
  return a;
};
const ids = (charts: readonly Chart[]) => charts.map((c) => c.id);

/** A one-bar chart of quarter notes on the drums named, tagged as given. */
const played = (id: string, drums: string[], tags: Chart["tags"]): Chart => ({
  schemaVersion: "1.0", id, title: id, tags,
  bars: [{ voices: [{ stem: "up", events: drums.map((drum) => ({ dur: "1/4", notes: [{ drum }] })) }] }],
});

describe("finder questions", () => {
  it("reads the three questions from the taxonomy, level first and genre last", () => {
    expect(FINDER_QUESTIONS.map((q) => q.id)).toEqual(["level", "focus", "genre"]);
    expect(FINDER_QUESTIONS.map((q) => q.text)).toEqual([
      "What can you already play?",
      "What do you want to work on?",
      "What kind of music do you want to play?",
    ]);
  });

  it("names a thing the learner can play rather than a level, with a hint under each one", () => {
    const level = FINDER_QUESTIONS[0]!;
    expect(level.options.map((o) => o.label)).toEqual(["Just starting", "A basic beat", "Beats and fills", "Ghost notes and shuffles"]);
    expect(level.options.every((o) => !!o.hint)).toBe(true);
    expect(answer("level", "A basic beat").hint).toBe("hi-hat, kick and snare, kept going for a whole song");
    // The four difficulty bands are unchanged, so nothing downstream moves.
    expect(level.options.map((o) => o.difficulty)).toEqual([[1, 2], [2, 3], [3, 4], [4, 5]]);
  });

  it("takes one answer on level and focus and more than one on genre", () => {
    expect(FINDER_QUESTIONS.map((q) => q.multi === true)).toEqual([false, false, true]);
  });

  it("asks for the focus and the genre in the learner's words", () => {
    expect(FINDER_QUESTIONS[1]!.options.map((o) => o.label)).toEqual([
      "Keeping a steady beat", "My feet", "Fills and breaks", "Making it sound less stiff", "Faster hands", "Reading music",
    ]);
    expect(FINDER_QUESTIONS[2]!.options.map((o) => o.label)).toEqual([
      "Rock and pop", "Funk and soul", "Jazz and blues", "Metal and punk", "Latin and reggae", "Anything",
    ]);
  });
});

describe("finder answers", () => {
  it("an empty genre on a chart matches every genre answer", () => {
    const pad = bare({ kind: "rudiment", techniques: ["double strokes"], limbs: ["RH", "LH"], difficulty: 3 });
    for (const o of FINDER_QUESTIONS[2]!.options) expect(matchesAnswer(pad, o)).toBe(true);
    expect(matchesAnswer(bare({ genre: [] }), answer("genre", "Rock and pop"))).toBe(true);
  });

  it("a chart with a genre still has to match the genre asked for, and Anything takes any", () => {
    const blues = bare({ genre: ["blues"] });
    expect(matchesAnswer(blues, answer("genre", "Jazz and blues"))).toBe(true);
    expect(matchesAnswer(blues, answer("genre", "Rock and pop"))).toBe(false);
    expect(matchesAnswer(blues, answer("genre", "Anything"))).toBe(true);
  });

  it("filters difficulty as a range, kind as a list, techniques and limbs by overlap", () => {
    const groove = bare({ kind: "groove", difficulty: 2, techniques: ["tempo control"], limbs: ["RH", "LH", "RF"] });
    expect(matchesAnswer(groove, answer("level", "Just starting"))).toBe(true);
    expect(matchesAnswer(groove, answer("level", "Ghost notes and shuffles"))).toBe(false);
    expect(matchesAnswer(groove, answer("focus", "Keeping a steady beat"))).toBe(true);
    expect(matchesAnswer(groove, answer("focus", "Fills and breaks"))).toBe(false);
    expect(matchesAnswer(groove, answer("focus", "My feet"))).toBe(false);
  });

  it("Keeping a steady beat is not pinned to the first two levels any more, so it answers at every level", () => {
    const steady = answer("focus", "Keeping a steady beat");
    expect(steady.difficulty).toBeUndefined();
    expect(steady.techniques).toBeUndefined();
    for (const level of FINDER_QUESTIONS[0]!.options) {
      expect(CHARTS.filter((c) => matchesAnswer(c, level) && matchesAnswer(c, steady)).length, level.label).toBeGreaterThan(0);
    }
  });

  it("Reading music filters on single voice notation, not on a kind", () => {
    const reading = answer("focus", "Reading music");
    expect(reading.kind).toBeUndefined();
    const found = CHARTS.filter((c) => matchesAnswer(c, reading));
    expect(found.length).toBe(CHARTS.filter((c) => c.bars.every((b) => b.voices.length <= 1)).length);
    expect(found.length).toBeGreaterThan(10);
  });
});

describe("the drums a chart sounds", () => {
  it("walks every bar, voice, event and note, tuplets included", () => {
    const chart: Chart = {
      schemaVersion: "1.0", id: "d", title: "d",
      bars: [
        { voices: [{ stem: "up", events: [{ dur: "1/4", notes: [{ drum: "hihat" }, { drum: "snare" }] }, { dur: "1/4", rest: true }] }, { stem: "down", events: [{ dur: "1/2", notes: [{ drum: "kick" }] }] }] },
        { voices: [{ stem: "up", events: [{ tuplet: { actual: 3, normal: 2, base: "1/8" }, events: [{ dur: "1/8", notes: [{ drum: "tom1" }] }, { dur: "1/8", rest: true }, { dur: "1/8", notes: [{ drum: "floor" }] }] }] }] },
      ],
    };
    expect([...chartDrums(chart)].sort()).toEqual(["floor", "hihat", "kick", "snare", "tom1"]);
    expect(chartDrums(bare({})).size).toBe(0);
  });
});


describe("the pad toggle", () => {
  /** catalogue/3-paradiddle-kick-1-3.chart.json: tagged RH, LH and RF, with the accents moving to two toms in bar 2. */
  const PARADIDDLE_UNDER_A_KICK = "01J9YDPRDD1SNRK13R5T8V2W6X";
  /** catalogue/3-pad-double-strokes.chart.json: hands only, and nothing but the snare sounds. */
  const PAD_RUDIMENT = "01J9YEPADDB3STRKRR8TH16THX";

  it("passes a chart only when every limb tagged and every drum sounded is on the pad", () => {
    const hands = played("hands", ["snare", "snare"], { limbs: ["RH", "LH"] });
    const toms = played("toms", ["snare", "tom1"], { limbs: ["RH", "LH"] });
    const feet = played("feet", ["snare"], { limbs: ["RH", "LH", "RF"] });
    expect(matchesAnswer(hands, PAD_ANSWER)).toBe(true);
    expect(matchesAnswer(toms, PAD_ANSWER)).toBe(false);
    expect(matchesAnswer(feet, PAD_ANSWER)).toBe(false);
  });

  it("keeps cross-stick and rimshot, which are articulations on the snare", () => {
    const marks = played("marks", ["snare", "snare"], { limbs: ["RH", "LH"] });
    marks.bars[0]!.voices[0]!.events[0] = { dur: "1/4", notes: [{ drum: "snare", art: ["crossStick"] }] };
    marks.bars[0]!.voices[0]!.events[1] = { dur: "1/4", notes: [{ drum: "snare", art: ["rimshot"] }] };
    expect(matchesAnswer(marks, PAD_ANSWER)).toBe(true);
  });

  it("does not offer the paradiddle under a kick, and does offer the hands-only pad rudiment", () => {
    const onPad = ids(CHARTS.filter((c) => matchesAnswer(c, PAD_ANSWER)));
    expect(onPad).not.toContain(PARADIDDLE_UNDER_A_KICK);
    expect(onPad).toContain(PAD_RUDIMENT);
    expect(onPad.length).toBeGreaterThan(0);
  });
});


