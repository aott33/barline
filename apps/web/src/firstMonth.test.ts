import { describe, expect, it } from "vitest";
import { CHARTS, FIRST_CHART_ID, findChart } from "./charts";
import { AFTER_FIRST_MONTH_ID, FIRST_MONTH, FIRST_MONTH_START, firstMonthCard, firstMonthLine, firstMonthStep } from "./firstMonth";

const chart = (id: string) => findChart(CHARTS, id)!;

describe("Your first month", () => {
  it("is twelve library charts, each once, at level 1 or 2, and the chart after it is in the library too", () => {
    expect(FIRST_MONTH).toHaveLength(12);
    expect(new Set(FIRST_MONTH).size).toBe(12);
    for (const id of FIRST_MONTH) {
      const c = findChart(CHARTS, id);
      expect(c, id).toBeTruthy();
      expect(c!.tags?.difficulty, c!.title).toBeLessThanOrEqual(2);
    }
    expect(FIRST_MONTH.slice(0, 10).every((id) => chart(id).tags?.difficulty === 1)).toBe(true);
    expect(findChart(CHARTS, AFTER_FIRST_MONTH_ID)).toBeTruthy();
    expect(FIRST_MONTH).not.toContain(AFTER_FIRST_MONTH_ID);
  });

  it("starts where the library's pin does, so the two agree", () => {
    expect(FIRST_MONTH_START).toBe(FIRST_CHART_ID);
    expect(chart(FIRST_MONTH_START).title).toBe("Quarter-note hi-hat beat, kick on 1 and 3");
  });

  it("says where a chart sits, and nothing for one outside the month", () => {
    expect(firstMonthStep(FIRST_MONTH[3]!)).toEqual({ step: 4, total: 12 });
    expect(firstMonthLine(FIRST_MONTH[3]!)).toBe("Your first month, 4 of 12");
    expect(firstMonthStep(AFTER_FIRST_MONTH_ID)).toBeNull();
    expect(firstMonthLine("nope")).toBeNull();
  });

  it("writes the next card with the chart's own tempo, four times through for a short chart and twice for a long one", () => {
    const four = firstMonthCard(chart(FIRST_MONTH[3]!), CHARTS)!;
    expect(four.heading).toBe("Your first month, 4 of 12");
    expect(four.body).toBe("When you can play this four times through at 84 without stopping, go on to Eighth-note beat, kick on 1 and the and of 2.");
    expect(four.button).toEqual({ label: "Next chart", href: `#/chart/${FIRST_MONTH[4]}` });
    const twice = firstMonthCard(chart(FIRST_MONTH[5]!), CHARTS)!;
    expect(twice.body.startsWith("When you can play this twice through at 80 without stopping, go on to ")).toBe(true);
    const phrase = firstMonthCard(chart(FIRST_MONTH[9]!), CHARTS)!;
    expect(phrase.body.startsWith("When you can play this twice through at 80")).toBe(true);
  });

  it("asks the student to keep the pad exercise as a warm-up", () => {
    const pad = firstMonthCard(chart(FIRST_MONTH[2]!), CHARTS)!;
    expect(pad.body).toBe("When you can play this four times through at 60 without stopping and keep it as your warm-up, go on to Four on the floor, quarter-note hi-hat.");
  });

  it("ends the month by naming the ride beat, and opens it", () => {
    const last = firstMonthCard(chart(FIRST_MONTH[11]!), CHARTS)!;
    expect(last.heading).toBe("Your first month, 12 of 12");
    expect(last.body).toBe("When this is steady at 76 you have a beat, a fill and a crash, which is what a first song asks for. Next is the ride cymbal beat with the hi-hat foot on 2 and 4, your fourth limb.");
    expect(last.button).toEqual({ label: "Open the ride beat", href: `#/chart/${AFTER_FIRST_MONTH_ID}` });
  });

  it("has no card off the sequence, or when the next chart is not in the list handed in", () => {
    expect(firstMonthCard(chart(AFTER_FIRST_MONTH_ID), CHARTS)).toBeNull();
    expect(firstMonthCard(chart(FIRST_MONTH[0]!), [chart(FIRST_MONTH[0]!)])).toBeNull();
  });
});
