// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import type { AccountState } from "../sync/useAccount";
import { TERMS } from "../words";

const fake = vi.hoisted(() => ({ state: null as unknown as AccountState }));
vi.mock("../sync/useAccount", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../sync/useAccount")>()),
  useAccount: () => [{ status: "signed_out", user: null, email: "", codeSentAt: null, error: null, sync: "off", lastSyncedAt: null, handover: null } as AccountState, {}] as const,
}));
void fake;

import { GROUPS, NOT_ON_THE_PAGE, WordsScreen } from "./WordsScreen";

afterEach(cleanup);

describe("Drum words", () => {
  it("groups the words the way a beginner meets them, with the meaning and how it feels", () => {
    render(<WordsScreen />);
    expect(screen.getByRole("heading", { level: 1, name: "What the words mean" })).toBeTruthy();
    const headings = screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent);
    expect(headings).toEqual(["Counting", "The beat", "Marks on the page", "Hands and feet", "Levels"]);
    const marks = screen.getByRole("heading", { level: 2, name: "Marks on the page" }).parentElement!;
    const ghost = within(marks).getByText("Ghost notes").closest(".words__word")!;
    expect(ghost.querySelector(".words__line")!.textContent).toBe("A snare note played so soft you barely hear it, written in brackets.");
    expect(ghost.querySelector(".words__more")!.textContent).toContain("an inch off the head");
    // The five levels are read from the same file the library's rows read.
    const levels = screen.getByRole("heading", { level: 2, name: "Levels" }).parentElement!;
    expect(within(levels).getAllByText(/^Level \d, /)).toHaveLength(5);
    // The way back, and the way here.
    expect(screen.getByRole("link", { name: "Library" })).toBeTruthy();
    expect(document.title).toBe("Drum words · Bar Line");
  });

  it("prints every word that is written, each in exactly one group", () => {
    const listed = GROUPS.flatMap((g) => g.words);
    expect(new Set(listed).size).toBe(listed.length);
    const missing = Object.keys(TERMS).filter((k) => !listed.includes(k) && !NOT_ON_THE_PAGE.includes(k));
    expect(missing, "words with no group on the page").toEqual([]);
    const unwritten = listed.filter((k) => !TERMS[k]);
    expect(unwritten, "groups naming a word nobody wrote").toEqual([]);
  });
});
