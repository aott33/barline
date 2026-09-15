// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { GENRE_GROUPS } from "../finder";
import { newChartDocument, readMyChartRecord, saveMyChart } from "../myCharts";
import { OWN_GENRE_QUESTION, OWN_KIND_QUESTION, OWN_TAGS_CHANGE, OwnTags, groupChosen, ownTagsLine } from "./OwnTags";

const ID = "11111111-0000-0000-0000-000000000041";
const chip = (group: string, name: string) => within(screen.getByRole("group", { name: group })).getByRole("button", { name });
const tags = () => readMyChartRecord(localStorage, ID)!.chart.tags;

beforeEach(() => {
  localStorage.clear();
  saveMyChart(localStorage, { id: ID, title: "Lesson beat", chart: { ...newChartDocument(ID, "Lesson beat"), tags: { limbs: ["RH", "LH", "RF"] } } }, () => 1_000);
});
afterEach(cleanup);

describe("the folded line", () => {
  it("says what the chart is and what music, in the coach's words", () => {
    expect(ownTagsLine("groove", [])).toBe("A groove.");
    expect(ownTagsLine("exercise", [])).toBe("An exercise.");
    expect(ownTagsLine(undefined, ["rock", "pop"])).toBe("Rock and pop.");
    expect(ownTagsLine("groove", ["rock", "pop"])).toBe("A groove. Rock and pop.");
    expect(ownTagsLine("groove", ["rock", "pop", "funk", "soul"])).toBe("A groove. Rock and pop, funk and soul.");
    // A genre outside every group, which a chart kept from a link can carry, is named as it is; a level or a song is never one of ours.
    expect(ownTagsLine("fill", ["gospel"])).toBe("A fill. Gospel.");
    expect(ownTagsLine("song", [])).toBe("");
    expect(groupChosen(GENRE_GROUPS[0]!, ["rock"])).toBe(false);
    expect(groupChosen(GENRE_GROUPS[0]!, ["rock", "pop", "funk"])).toBe(true);
  });
});

describe("the two questions on a chart of your own", () => {
  it("opens with both questions, the kinds and the music groups as chips, no Skip, and no level", () => {
    render(<OwnTags chart={readMyChartRecord(localStorage, ID)!.chart} storage={localStorage} />);
    expect(screen.getByText(OWN_KIND_QUESTION)).toBeTruthy();
    expect(screen.getByText(OWN_GENRE_QUESTION)).toBeTruthy();
    expect(within(screen.getByRole("group", { name: OWN_KIND_QUESTION })).getAllByRole("button").map((b) => b.textContent)).toEqual(["Groove", "Fill", "Rudiment", "Exercise"]);
    expect(within(screen.getByRole("group", { name: OWN_GENRE_QUESTION })).getAllByRole("button").map((b) => b.textContent)).toEqual(GENRE_GROUPS.map((g) => g.label));
    expect(screen.queryByRole("button", { name: /skip|not now/i })).toBeNull();
    expect(screen.queryByText(/level/i)).toBeNull();
  });

  it("saves each tap through the ordinary save, keeps the limbs, stays open for the second question, and a second tap clears", () => {
    render(<OwnTags chart={readMyChartRecord(localStorage, ID)!.chart} storage={localStorage} />);
    fireEvent.click(chip(OWN_KIND_QUESTION, "Fill"));
    expect(tags()).toEqual({ limbs: ["RH", "LH", "RF"], kind: "fill" });
    expect(chip(OWN_KIND_QUESTION, "Fill").getAttribute("aria-pressed")).toBe("true");
    // Still open: the music question is right there.
    fireEvent.click(chip(OWN_GENRE_QUESTION, "Funk and soul"));
    fireEvent.click(chip(OWN_GENRE_QUESTION, "Latin and reggae"));
    expect(tags()).toEqual({ limbs: ["RH", "LH", "RF"], kind: "fill", genre: ["funk", "soul", "latin", "world", "reggae"] });
    expect(chip(OWN_GENRE_QUESTION, "Latin and reggae").getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(chip(OWN_GENRE_QUESTION, "Funk and soul"));
    fireEvent.click(chip(OWN_KIND_QUESTION, "Fill"));
    expect(tags()).toEqual({ limbs: ["RH", "LH", "RF"], genre: ["latin", "world", "reggae"] });
  });

  it("leaves the chips as they were when the device refuses the save", () => {
    render(<OwnTags chart={readMyChartRecord(localStorage, ID)!.chart} storage={null} />);
    fireEvent.click(chip(OWN_KIND_QUESTION, "Fill"));
    expect(chip(OWN_KIND_QUESTION, "Fill").getAttribute("aria-pressed")).toBe("false");
    expect(tags()).toEqual({ limbs: ["RH", "LH", "RF"] });
  });

  it("arrives folded to one line once either is answered, and Change reopens the chips with the answers lit", () => {
    saveMyChart(localStorage, { id: ID, title: "Lesson beat", chart: { ...newChartDocument(ID, "Lesson beat"), tags: { limbs: ["RH", "LH"], kind: "groove", genre: ["rock", "pop"] } } }, () => 2_000);
    render(<OwnTags chart={readMyChartRecord(localStorage, ID)!.chart} storage={localStorage} />);
    expect(screen.getByText("A groove. Rock and pop.")).toBeTruthy();
    expect(screen.queryByText(OWN_KIND_QUESTION)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: OWN_TAGS_CHANGE }));
    expect(chip(OWN_KIND_QUESTION, "Groove").getAttribute("aria-pressed")).toBe("true");
    expect(chip(OWN_GENRE_QUESTION, "Rock and pop").getAttribute("aria-pressed")).toBe("true");
    expect(chip(OWN_GENRE_QUESTION, "Jazz and blues").getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(chip(OWN_KIND_QUESTION, "Fill"));
    expect(tags()).toEqual({ limbs: ["RH", "LH"], kind: "fill", genre: ["rock", "pop"] });
  });
});
