// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { PracticeDock, type PracticeDockProps } from "./PracticeDock";

afterEach(cleanup);

const none = () => undefined;

/** A dock at rest on a 4/4 chart at 80, with whatever the test changes on top. */
function props(over: Partial<PracticeDockProps> = {}): PracticeDockProps {
  return {
    playing: false, countIn: 0, pass: 0, onTogglePlay: none,
    bpm: 80, chartBpm: 80, tempoGlyph: "♩", tempoUnit: "quarter", onBpm: none, onNudge: none, tapBpm: null, onTap: none,
    loop: { a: 0, b: 0 }, onToggleLoop: none, onLoopWhole: none, onLoopClear: none,
    countMode: "off", onCountMode: none,
    keepAwake: false, playSide: "right", onPlaySide: none, onKeepAwake: none,
    guideLevel: 100, onGuideLevel: none, drumLevel: 100, onDrumLevel: none,
    voiceNudgeMs: 0, onVoiceNudge: none, screenNudgeMs: 0, onScreenNudge: none, turnEarlyMs: 1000, onTurnEarly: none,
    drums: [], drumLevels: {}, onDrumLevelFor: none,
    countInOn: false, onCountIn: none, counts: true, onCounts: none, labels: true, onLabels: none, barNumbers: false, onBarNumbers: none,
    expanded: false, onExpanded: none,
    statusLine: null, practice: null, sheetTools: null, tools: null,
    ...over,
  } as PracticeDockProps;
}

const loopState = () => document.querySelector(".dock__toggle .toggle__state")!.textContent;
const loopButton = () => screen.getByRole("button", { name: /Loop on|Loop off/ });

describe("the Loop button's second line", () => {
  it("names the range at rest and counts the passes while the chart plays, with no target", () => {
    const { rerender } = render(<PracticeDock {...props()} />);
    expect(loopState()).toBe("1");
    rerender(<PracticeDock {...props({ playing: true, pass: 4 })} />);
    expect(loopState()).toBe("pass 4");
    expect(loopButton().getAttribute("aria-label")).toMatch(/^Pass 4\. Loop on/);
  });

  it("counts against a target in passes in the coach's words, and speaks the long form", () => {
    const { rerender } = render(<PracticeDock {...props({ playing: true, pass: 4, passTarget: 10 })} />);
    expect(loopState()).toBe("pass 4 of 10");
    expect(loopButton().getAttribute("aria-label")).toMatch(/^Pass 4 of 10\. Loop on/);
    rerender(<PracticeDock {...props({ playing: true, pass: 10, passTarget: 10 })} />);
    expect(loopState()).toBe("10 passes done");
    rerender(<PracticeDock {...props({ playing: true, pass: 12, passTarget: 10 })} />);
    expect(loopState()).toBe("10 done, +2");
    expect(loopButton().getAttribute("aria-label")).toMatch(/^10 passes done, 2 more\. Loop on/);
    // Stopped, the count goes and the range comes back: Stop then Play is the reset.
    rerender(<PracticeDock {...props({ playing: false, pass: 0, passTarget: 10 })} />);
    expect(loopState()).toBe("1");
  });
});
