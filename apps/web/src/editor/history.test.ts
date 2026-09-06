import { describe, expect, it } from "vitest";
import { HISTORY_DEPTH, canRedo, canUndo, push, redo, startHistory, undo } from "./history";

describe("undo and redo", () => {
  it("starts with nowhere to go", () => {
    const h = startHistory("a");
    expect(canUndo(h)).toBe(false);
    expect(canRedo(h)).toBe(false);
    expect(undo(h)).toBe(h);
    expect(redo(h)).toBe(h);
  });

  it("goes back and forward through what was recorded", () => {
    let h = push(push(startHistory("a"), "b"), "c");
    expect(h.present).toBe("c");
    h = undo(h);
    expect(h.present).toBe("b");
    h = undo(h);
    expect(h.present).toBe("a");
    expect(canUndo(h)).toBe(false);
    h = redo(h);
    expect(h.present).toBe("b");
    h = redo(h);
    expect(h.present).toBe("c");
    expect(canRedo(h)).toBe(false);
  });

  it("drops the redo side when something new is recorded", () => {
    let h = undo(push(push(startHistory("a"), "b"), "c"));
    expect(canRedo(h)).toBe(true);
    h = push(h, "d");
    expect(canRedo(h)).toBe(false);
    expect(undo(h).present).toBe("b");
  });

  it("remembers fifty steps and no more", () => {
    let h = startHistory(0);
    for (let i = 1; i <= HISTORY_DEPTH + 20; i++) h = push(h, i);
    expect(h.past).toHaveLength(HISTORY_DEPTH);
    for (let i = 0; i < HISTORY_DEPTH; i++) h = undo(h);
    expect(canUndo(h)).toBe(false);
    // The oldest steps fell off the back, which is what a fifty-deep stack means.
    expect(h.present).toBe(20);
  });
});
