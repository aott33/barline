import { describe, expect, it } from "vitest";
import type { Chart } from "@barline/chart-schema";
import { CHARTS, MINE_FILTER, kindsOf } from "./charts";
import {
  LEVELS, LEVELS_NOT_HERE, MUSIC_GROUPS, NO_FILTER, filterIn, filtersSet, isFiltered, justStarting,
  labelsValue, levelValue, listWords, matchesFilter, rowApplies, sameFilter, toggle, workOnOptions,
} from "./libraryFilter";

const chart = (tags: Chart["tags"]): Chart => ({ id: "x", title: "x", bars: [], tags } as unknown as Chart);

describe("the filter's three rows", () => {
  it("lets anything through when nothing is chosen", () => {
    expect(isFiltered(NO_FILTER)).toBe(false);
    expect(filtersSet(NO_FILTER)).toBe(0);
    for (const c of CHARTS) expect(matchesFilter(c, NO_FILTER)).toBe(true);
  });

  it("requires every row that has a choice in it, which is what the chips could never do", () => {
    const groove2 = chart({ difficulty: 2, kind: "groove", genre: ["rock"] });
    // One row: the chart answers it.
    expect(matchesFilter(groove2, { ...NO_FILTER, levels: [2] })).toBe(true);
    expect(matchesFilter(groove2, { ...NO_FILTER, focus: ["Keeping a steady beat"] })).toBe(true);
    // Two rows at once, which is the whole point of the sheet.
    expect(matchesFilter(groove2, { place: "all", levels: [1, 2], focus: ["Keeping a steady beat"], music: ["Rock and pop"], pad: false })).toBe(true);
    expect(matchesFilter(groove2, { place: "all", levels: [1, 2], focus: ["Fills and breaks"], music: [], pad: false })).toBe(false);
    expect(matchesFilter(groove2, { place: "all", levels: [3], focus: ["Keeping a steady beat"], music: [], pad: false })).toBe(false);
    expect(matchesFilter(groove2, { place: "all", levels: [], focus: [], music: ["Jazz and blues"], pad: false })).toBe(false);
  });

  it("counts the rows that are set, not the values in them, for the badge", () => {
    // Where a chart lives is a row like the others now, so it counts like one.
    expect(filtersSet(NO_FILTER)).toBe(0);
    expect(filtersSet({ ...NO_FILTER, place: MINE_FILTER })).toBe(1);
    expect(filtersSet({ ...NO_FILTER, place: MINE_FILTER, focus: ["Fills and breaks"] })).toBe(2);
    expect(isFiltered({ ...NO_FILTER, place: MINE_FILTER })).toBe(true);
    expect(filtersSet({ place: "all", levels: [1, 2, 3], focus: [], music: [], pad: false })).toBe(1);
    expect(filtersSet({ place: "all", levels: [1], focus: ["Fills and breaks"], music: [], pad: false })).toBe(2);
    expect(filtersSet({ place: "all", levels: [1], focus: ["Fills and breaks"], music: ["Funk and soul"], pad: false })).toBe(3);
  });

  it("fails a chart that carries nothing on the row being asked about, music excepted", () => {
    const own = chart({ kind: "groove" }); // a chart a drummer wrote: no level, no genre
    expect(matchesFilter(own, { ...NO_FILTER, focus: ["Keeping a steady beat"] })).toBe(true);
    expect(matchesFilter(own, { ...NO_FILTER, levels: [1] })).toBe(false);
    // Music is the exception, on the coach's ruling: a chart with no genre is played in any of them.
    // The seven in the catalogue are all rudiments, and a paradiddle belongs to rock and to jazz both.
    expect(matchesFilter(own, { ...NO_FILTER, music: ["Rock and pop"] })).toBe(true);
    expect(matchesFilter(chart(undefined), { ...NO_FILTER, focus: ["Keeping a steady beat"] })).toBe(false);
  });

  it("reaches a chart with no genre from any music answer, which the old rule made impossible", () => {
    const untagged = CHARTS.filter((c) => (c.tags?.genre?.length ?? 0) === 0);
    // Every one of them is a rudiment, which is why the coach ruled the way it did.
    expect(untagged.length).toBeGreaterThan(0);
    for (const c of untagged) expect(c.tags?.kind, c.title).toBe("rudiment");
    for (const label of MUSIC_GROUPS.map((g) => g.label)) {
      const shown = untagged.filter((c) => matchesFilter(c, { ...NO_FILTER, music: [label] }));
      // Faster hands asked for in anything but rock used to return nothing at all.
      expect(shown.length, label).toBe(untagged.length);
    }
  });

  it("reads music by the group's genres, so one chip covers the pair", () => {
    const pop = chart({ genre: ["pop"] });
    const soul = chart({ genre: ["soul"] });
    expect(matchesFilter(pop, { ...NO_FILTER, music: ["Rock and pop"] })).toBe(true);
    expect(matchesFilter(soul, { ...NO_FILTER, music: ["Rock and pop"] })).toBe(false);
    expect(matchesFilter(soul, { ...NO_FILTER, music: ["Rock and pop", "Funk and soul"] })).toBe(true);
  });

  it("offers the finder's own music groups, and never its Anything answer, which is what Any means here", () => {
    expect(MUSIC_GROUPS.map((g) => g.label)).toEqual(["Rock and pop", "Funk and soul", "Jazz and blues", "Metal and punk", "Latin and reggae"]);
    expect(MUSIC_GROUPS.every((g) => g.genre.length > 0)).toBe(true);
  });
});

describe("what a shut row says", () => {
  it("names the levels the way a person says a list", () => {
    expect(levelValue([])).toBe("Any");
    expect(levelValue([2])).toBe("Level 2");
    expect(levelValue([2, 1])).toBe("Levels 1 and 2");
    expect(levelValue([4, 1, 3])).toBe("Levels 1, 3 and 4");
  });

  it("names the labels the same way", () => {
    expect(labelsValue([])).toBe("Any");
    expect(labelsValue(["Fills"])).toBe("Fills");
    expect(labelsValue(["Fills", "Grooves"])).toBe("Fills and Grooves");
    expect(listWords([])).toBe("");
  });

});

describe("what to work on, which is the one row where there used to be two (M3-146)", () => {
  it("offers the six always, in a student's words", () => {
    expect(workOnOptions([]).map((o) => o.label)).toEqual([
      "Keeping a steady beat", "My feet", "Fills and breaks",
      "Making it sound less stiff", "Faster hands", "Reading music",
    ]);
  });

  it("adds an answer for a kind on the shelf that none of the six names, and only then", () => {
    // The catalogue has etudes and no exercises; a drummer's own charts are the other way round.
    expect(workOnOptions(["groove", "fill", "rudiment"]).map((o) => o.label)).toEqual(workOnOptions([]).map((o) => o.label));
    expect(workOnOptions(["groove", "etude"]).map((o) => o.label).at(-1)).toBe("Longer written studies");
    expect(workOnOptions(["exercise"]).map((o) => o.label).at(-1)).toBe("Drills and exercises");
  });

  it("reaches every chart in the catalogue, which is what stops one going missing behind the row", () => {
    const options = workOnOptions(kindsOf(CHARTS));
    for (const c of CHARTS) {
      const reached = options.some((o) => matchesFilter(c, { ...NO_FILTER, focus: [o.label] }));
      expect(reached, c.title).toBe(true);
    }
  });
});

describe("the five levels", () => {
  it("each carry a line for the sheet, short enough for a phone, and a stage name that is not drawn there", () => {
    expect(LEVELS).toHaveLength(5);
    for (const l of LEVELS) {
      expect(l.line, `level ${l.level}`).toBeTruthy();
      // At 390 wide, with a checkbox and a gap, there is no more room than this.
      expect(l.line.length, l.line).toBeLessThanOrEqual(42);
      expect(l.label).toBeTruthy();
      expect(l.summary).toBeTruthy();
      // The line says what you can play, so it never leans on a notation word a beginner has not met.
      expect(l.line.toLowerCase(), l.line).not.toMatch(/voice|notation|stem|syncopat|modulation|rudimental/);
    }
  });

  it("gives every level a name that is distinct at a glance, with no two sharing a stem", () => {
    const names = LEVELS.map((l) => l.label);
    expect(new Set(names).size).toBe(5);
    // "Advancing" beside "Advanced" told a drummer nothing, which is why they went.
    expect(names).not.toContain("Advancing");
    expect(names).not.toContain("Advanced");
    // Every one lowercases into the Drum words heading, "Level 4, breaking it up".
    for (const n of names) expect(n[0]).toBe(n[0]!.toUpperCase());
  });
});

describe("a row that cannot apply where you are standing", () => {
  it("is the level row on your own charts, which carry no level", () => {
    // The constant, not the string: rename the place and this test has to be read again with it.
    expect(rowApplies("levels", "all")).toBe(true);
    expect(rowApplies("levels", MINE_FILTER)).toBe(false);
    expect(rowApplies("focus", MINE_FILTER)).toBe(true);
    expect(rowApplies("music", MINE_FILTER)).toBe(true);
    expect(LEVELS_NOT_HERE).toBe("Not on your charts");
  });

  it("keeps the choice but contributes nothing, so nothing is lost and no list goes silently empty", () => {
    const set = { ...NO_FILTER, place: MINE_FILTER, levels: [1, 2], focus: ["Keeping a steady beat"] };
    // Standing in Mine the levels are held, not cleared: going back to the catalogue finds them where they were.
    expect(filterIn(set)).toEqual({ ...set, levels: [] });
    expect(filterIn({ ...set, place: "all" })).toEqual({ ...set, place: "all" });
    expect(set.levels).toEqual([1, 2]);
  });
});

describe("two filters the same", () => {
  it("reads the choices rather than the arrays, so a draft that changed nothing is known", () => {
    expect(sameFilter(NO_FILTER, { place: "all", levels: [], focus: [], music: [], pad: false })).toBe(true);
    expect(sameFilter({ place: "all", levels: [1, 2], focus: [], music: [], pad: false }, { place: "all", levels: [2, 1], focus: [], music: [], pad: false })).toBe(true);
    expect(sameFilter({ place: "all", levels: [1], focus: [], music: [], pad: false }, { place: "all", levels: [1, 2], focus: [], music: [], pad: false })).toBe(false);
    expect(sameFilter({ place: "all", levels: [], focus: ["Fills and breaks"], music: [], pad: false }, { place: "all", levels: [], focus: ["Keeping a steady beat"], music: [], pad: false })).toBe(false);
    // The place and the pad are part of it: either one is a change to apply like any other.
    expect(sameFilter(NO_FILTER, { ...NO_FILTER, place: MINE_FILTER })).toBe(false);
    expect(sameFilter(NO_FILTER, { ...NO_FILTER, pad: true })).toBe(false);
  });
});

describe("ticking a box", () => {
  it("adds what is not there and takes away what is", () => {
    expect(toggle([1, 2], 3)).toEqual([1, 2, 3]);
    expect(toggle([1, 2], 2)).toEqual([1]);
    expect(toggle<string>([], "fill")).toEqual(["fill"]);
  });
});

describe("playing on a pad (M3-146)", () => {
  it("keeps only what two hands can play on a snare, read from the notation rather than a tag", () => {
    const kit = CHARTS.filter((c) => matchesFilter(c, NO_FILTER));
    const pad = CHARTS.filter((c) => matchesFilter(c, { ...NO_FILTER, pad: true }));
    expect(pad.length).toBeGreaterThan(0);
    expect(pad.length).toBeLessThan(kit.length);
    // No feet and nothing but the snare: the coach's rule, and the reason it reads the bars.
    for (const c of pad) expect((c.tags?.limbs ?? []).every((l) => l === "RH" || l === "LH"), c.title).toBe(true);
  });

  it("counts as a row set, so the badge and the head both say the list is cut", () => {
    expect(isFiltered({ ...NO_FILTER, pad: true })).toBe(true);
    expect(filtersSet({ ...NO_FILTER, pad: true })).toBe(1);
    expect(filtersSet({ ...NO_FILTER, pad: true, levels: [1] })).toBe(2);
  });
});

describe("a beginner asking for the beginning", () => {
  it("is the first level answer on its own, and nothing else set", () => {
    const first = { ...NO_FILTER, levels: [1, 2] };
    expect(justStarting(first)).toBe(true);
    // Anything else on top and it is no longer that question, so the month's card does not belong.
    expect(justStarting(NO_FILTER)).toBe(false);
    expect(justStarting({ ...first, levels: [2, 3] })).toBe(false);
    expect(justStarting({ ...first, music: ["Rock and pop"] })).toBe(false);
    expect(justStarting({ ...first, focus: ["Fills and breaks"] })).toBe(false);
    expect(justStarting({ ...first, place: MINE_FILTER })).toBe(false);
    expect(justStarting({ ...first, pad: true })).toBe(false);
  });
});
