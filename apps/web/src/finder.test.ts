import { describe, expect, it } from "vitest";
import type { Chart } from "@barline/chart-schema";
import { CHARTS } from "./charts";
import {
  FINDER_QUESTIONS,
  PAD_ANSWER,
  answerGloss,
  chartDrums,
  findCharts,
  finderAnswer,
  matchesAnswer,
  matchesOwn,
  ownResults,
  rankCharts,
  resultsLine,
} from "./finder";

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
      expect(findCharts(CHARTS, [level, steady]).length, level.label).toBeGreaterThan(0);
    }
  });

  it("Reading music filters on single voice notation, not on a kind", () => {
    const reading = answer("focus", "Reading music");
    expect(reading.kind).toBeUndefined();
    const found = findCharts(CHARTS, [reading]);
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

describe("the charts a drummer wrote, in the finder", () => {
  // As the editor saves them: the limbs worked out from the notes, and nothing else.
  const feet = played("own-feet", ["kick", "snare", "hihat"], { limbs: ["RH", "LH", "RF"] });
  const hands = played("own-hands", ["snare"], { limbs: ["RH", "LH"] });
  const pad = played("own-pad", ["snare"], { limbs: ["RH", "LH"] });
  const twoVoices: Chart = { ...played("own-two", ["snare"], { limbs: ["RH", "LH", "RF"] }), bars: [{ voices: [
    { stem: "up", events: [{ dur: "1/4", notes: [{ drum: "snare" }] }, { dur: "1/2", rest: true }, { dur: "1/4", rest: true }] },
    { stem: "down", events: [{ dur: "1/4", notes: [{ drum: "kick" }] }, { dur: "1/2", rest: true }, { dur: "1/4", rest: true }] },
  ] }] };
  const own = [twoVoices, pad, hands, feet];

  it("keeps the order given and passes every one with nothing answered, or with only a level, which a chart you wrote does not have", () => {
    expect(ids(ownResults(own, {}))).toEqual(["own-two", "own-pad", "own-hands", "own-feet"]);
    expect(ids(ownResults(own, { level: ["Ghost notes and shuffles"] }))).toEqual(["own-two", "own-pad", "own-hands", "own-feet"]);
  });

  it("answers from the notes alone: a foot is My feet whatever a catalogue author would have tagged, and a kind or a technique alone is not answered", () => {
    const myFeet = finderAnswer("focus", "My feet")!;
    expect(matchesAnswer(feet, myFeet)).toBe(false);
    expect(matchesOwn(feet, myFeet)).toBe(true);
    expect(matchesOwn(hands, myFeet)).toBe(false);
    expect(matchesOwn(feet, finderAnswer("focus", "Fills and breaks")!)).toBe(false);
    expect(matchesOwn(feet, finderAnswer("genre", "Anything")!)).toBe(false);
  });

  it("answers by the kind and the music set on the chart screen, once they are set", () => {
    const fill: Chart = { ...hands, tags: { limbs: ["RH", "LH"], kind: "fill", genre: ["funk", "soul"] } };
    const rudiment: Chart = { ...hands, id: "own-rud", tags: { limbs: ["RH", "LH"], kind: "rudiment" } };
    expect(matchesOwn(fill, finderAnswer("focus", "Fills and breaks")!)).toBe(true);
    expect(matchesOwn(fill, finderAnswer("focus", "Keeping a steady beat")!)).toBe(false);
    // "Faster hands" asks for a rudiment or a technique: the kind answers it, the technique is left out of the reckoning.
    expect(matchesOwn(rudiment, finderAnswer("focus", "Faster hands")!)).toBe(true);
    expect(matchesOwn(fill, finderAnswer("focus", "Faster hands")!)).toBe(false);
    // Genre ranks rather than filters: the funk fill comes first for Funk and soul, and nothing is dropped.
    expect(ids(ownResults([feet, fill, rudiment], { genre: ["Funk and soul"] }))).toEqual(["own-hands", "own-feet", "own-rud"]);
    expect(ids(ownResults([feet, fill, rudiment], { genre: ["Jazz and blues"] }))).toEqual(["own-feet", "own-hands", "own-rud"]);
    expect(ids(ownResults([feet, fill, rudiment], { genre: ["Anything"] }))).toEqual(["own-feet", "own-hands", "own-rud"]);
    expect(ids(ownResults([feet, fill, rudiment], { focus: ["Fills and breaks"], genre: ["Jazz and blues"] }))).toEqual(["own-hands"]);
  });

  it("answers a focus the notes can answer, and none of them for one the app cannot read from your notes", () => {
    expect(ids(ownResults(own, { focus: ["My feet"] }))).toEqual(["own-two", "own-feet"]);
    expect(ids(ownResults(own, { focus: ["Reading music"] }))).toEqual(["own-pad", "own-hands", "own-feet"]);
    for (const label of ["Fills and breaks", "Keeping a steady beat", "Faster hands", "Making it sound less stiff"]) {
      expect(ownResults(own, { focus: [label] }), label).toEqual([]);
    }
  });

  it("neither excludes nor reorders on genre, and applies an answered focus whatever the catalogue's ladder set aside", () => {
    expect(ids(ownResults(own, { genre: ["Jazz and blues"] }))).toEqual(["own-two", "own-pad", "own-hands", "own-feet"]);
    // The ladder drops a focus when the level emptied the catalogue; these carry no level, so the focus still holds here.
    const answers = { level: ["Just starting"], focus: ["Reading music"] };
    expect(rankCharts([], answers).dropped).toContain("focus");
    expect(ids(ownResults(own, answers))).toEqual(["own-pad", "own-hands", "own-feet"]);
  });

  it("holds the pad toggle: hands only and the snare only, read from the notes", () => {
    expect(ids(ownResults(own, {}, [PAD_ANSWER]))).toEqual(["own-pad", "own-hands"]);
    expect(ids(ownResults(own, { focus: ["My feet"] }, [PAD_ANSWER]))).toEqual([]);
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
    const onPad = ids(rankCharts(CHARTS, {}, [PAD_ANSWER]).charts);
    expect(onPad).not.toContain(PARADIDDLE_UNDER_A_KICK);
    expect(onPad).toContain(PAD_RUDIMENT);
    expect(onPad.length).toBeGreaterThan(0);
  });

  it("is never relaxed away, however few charts it leaves", () => {
    const level = FINDER_QUESTIONS[0]!.options[0]!.label;
    const ranking = rankCharts(CHARTS, { level: [level] }, [PAD_ANSWER]);
    expect(ranking.charts.every((c) => matchesAnswer(c, PAD_ANSWER))).toBe(true);
  });
});

describe("ranking the results", () => {
  const catalogue = CHARTS;

  it("with no answers lists every chart in the finder's order, easiest first", () => {
    const ranking = rankCharts(catalogue, {});
    expect(ranking.charts.length).toBe(catalogue.length);
    expect(ranking.dropped).toEqual([]);
    expect(ranking.genreMatches).toBe(0);
    const levels = ranking.charts.map((c) => c.tags?.difficulty ?? 9);
    expect(levels).toEqual([...levels].sort((a, b) => a - b));
    expect(resultsLine({}, ranking)).toBe("Every chart, easiest first.");
  });

  it("puts the genre matches first and keeps the rest under them, each group easiest first", () => {
    const ranking = rankCharts(catalogue, { level: ["Ghost notes and shuffles"], genre: ["Funk and soul"] });
    expect(ranking.genreMatches).toBeGreaterThan(0);
    expect(ranking.dropped).toEqual([]);
    const matched = ranking.charts.slice(0, ranking.genreMatches);
    const rest = ranking.charts.slice(ranking.genreMatches);
    const funk = answer("genre", "Funk and soul");
    expect(matched.every((c) => matchesAnswer(c, funk))).toBe(true);
    expect(rest.length).toBeGreaterThan(0);
    expect(rest.some((c) => matchesAnswer(c, funk))).toBe(false);
    for (const group of [matched, rest]) {
      const levels = group.map((c) => c.tags?.difficulty ?? 9);
      expect(levels).toEqual([...levels].sort((a, b) => a - b));
    }
    // Every chart at that level is still there: genre ranks, it does not exclude.
    expect(ranking.charts.length).toBe(findCharts(catalogue, [answer("level", "Ghost notes and shuffles")]).length);
  });

  it("takes more than one genre answer, matching a chart in any of them", () => {
    const ranking = rankCharts(catalogue, { genre: ["Jazz and blues", "Funk and soul"] });
    const jazz = answer("genre", "Jazz and blues");
    const funk = answer("genre", "Funk and soul");
    const matched = ranking.charts.slice(0, ranking.genreMatches);
    expect(matched.every((c) => matchesAnswer(c, jazz) || matchesAnswer(c, funk))).toBe(true);
    expect(ranking.genreMatches).toBeGreaterThan(rankCharts(catalogue, { genre: ["Jazz and blues"] }).genreMatches);
  });

  it("says so when nothing at that level is in the genre asked for, and shows the level instead", () => {
    // A fixed set, not the catalogue: which genres are thin is a content question that changes as charts are added.
    const fake = [
      played("a", ["hihat", "kick"], { kind: "groove", difficulty: 1, genre: ["rock"] }),
      played("b", ["hihat", "snare"], { kind: "groove", difficulty: 2, genre: ["rock"] }),
    ];
    const choices = { level: ["Just starting"], genre: ["Metal and punk"] };
    const ranking = rankCharts(fake, choices);
    expect(ranking.dropped).toEqual(["genre"]);
    expect(ranking.genreMatches).toBe(0);
    expect(ids(ranking.charts)).toEqual(["a", "b"]);
    expect(resultsLine(choices, ranking))
      .toBe("Nothing yet in metal and punk at your level, so here is everything at your level. Easiest first.");
  });

  it("drops answers genre first, then focus, then level, and never shows an empty list", () => {
    // A fixed set no answer combination matches: level 4 rock grooves against a beginner asking for jazz fills.
    const fake = [
      played("a", ["hihat", "kick"], { kind: "groove", difficulty: 4, genre: ["rock"] }),
      played("b", ["hihat", "snare"], { kind: "groove", difficulty: 4, genre: ["rock"] }),
    ];
    const choices = { level: ["Just starting"], focus: ["Fills and breaks"], genre: ["Jazz and blues"] };
    const ranking = rankCharts(fake, choices);
    expect(ranking.dropped).toEqual(["genre", "focus", "level"]);
    expect(ids(ranking.charts)).toEqual(["a", "b"]);
    expect(resultsLine(choices, ranking))
      .toBe("Nothing yet in jazz and blues, fills and breaks, just starting, so here is every chart. Easiest first.");
  });

  it("drops the genre before the focus, so a focus that still has charts is kept", () => {
    const fake = [played("a", ["snare"], { kind: "fill", difficulty: 1, genre: ["rock"] })];
    const choices = { level: ["Just starting"], focus: ["Fills and breaks"], genre: ["Jazz and blues"] };
    const ranking = rankCharts(fake, choices);
    expect(ranking.dropped).toEqual(["genre"]);
    expect(ids(ranking.charts)).toEqual(["a"]);
  });

  it("ignores a label the taxonomy no longer carries", () => {
    expect(rankCharts(catalogue, { focus: ["Making it groove"] }).charts.length).toBe(catalogue.length);
  });
});

describe("the line above the results", () => {
  it("names the focus in the learner's words with the plain gloss of the tag", () => {
    const choices = { level: ["Beats and fills"], focus: ["Making it sound less stiff"] };
    expect(resultsLine(choices, rankCharts(CHARTS, choices)))
      .toBe("Making it sound less stiff at your level, a snare note played so soft you barely hear it. Easiest first.");
  });

  it("glosses a fill and a reading study too, and says nothing where there is no plain term", () => {
    expect(answerGloss(answer("focus", "Fills and breaks"))).toBe("a short break where you leave the beat and play across the drums");
    expect(answerGloss(answer("focus", "Reading music"))).toBe("everything written on one stem");
    // The line comes down to join the sentence it sits in, and stops at its first comma.
    expect(answerGloss(answer("focus", "Fills and breaks"))).toBe("a short break where you leave the beat and play across the drums");
    expect(answerGloss(answer("focus", "Keeping a steady beat"))).toBeNull();
    const choices = { level: ["Just starting"], focus: ["Keeping a steady beat"] };
    expect(resultsLine(choices, rankCharts(CHARTS, choices))).toBe("Keeping a steady beat at your level. Easiest first.");
  });

  it("says what the pad toggle did, whatever was answered", () => {
    const choices = { level: ["Just starting"] };
    const ranking = rankCharts(CHARTS, choices, [PAD_ANSWER]);
    expect(resultsLine(choices, ranking, true)).toBe("Hands only, playable on a pad. Easiest first.");
  });

  it("says the level alone when only the level was answered", () => {
    const choices = { level: ["A basic beat"] };
    expect(resultsLine(choices, rankCharts(CHARTS, choices))).toBe("Everything at your level. Easiest first.");
  });
});
