import { describe, it, expect } from "vitest";
import { guideGain, velocityFor } from "./kit";
import { createNoopKit } from "./noopKit";

describe("velocityFor", () => {
  it("prefers an explicit MIDI velocity", () => {
    expect(velocityFor({ drum: "snare", velocity: 127 })).toBeCloseTo(1);
    expect(velocityFor({ drum: "snare", velocity: 64, art: ["accent"] })).toBeCloseTo(64 / 127);
    expect(velocityFor({ drum: "snare", velocity: 0 })).toBe(0);
  });
  it("maps articulations", () => {
    expect(velocityFor({ drum: "snare", art: ["ghost"] })).toBe(0.3);
    expect(velocityFor({ drum: "snare", art: ["accent"] })).toBe(1.2);
    expect(velocityFor({ drum: "snare", art: ["marcato"] })).toBe(1.2);
    expect(velocityFor({ drum: "snare", art: ["flam"] })).toBe(0.85);
    expect(velocityFor({ drum: "snare" })).toBe(0.85);
  });
});

describe("guideGain", () => {
  it("clamps a level to 0..1 and treats anything odd as silence", () => {
    expect(guideGain(0.8)).toBe(0.8);
    expect(guideGain(-1)).toBe(0);
    expect(guideGain(2)).toBe(1);
    expect(guideGain(Number.NaN)).toBe(0);
    expect(guideGain(Infinity)).toBe(0);
  });
});

describe("recording kit", () => {
  it("records the guide level it was given, latest first", () => {
    const kit = createNoopKit();
    expect(kit.guideLevel()).toBeNull();
    kit.setGuideLevel(0.8);
    kit.setGuideLevel(0.25);
    expect(kit.guideLevel()).toBe(0.25);
    expect(kit.calls.filter((c) => c.type === "guide")).toEqual([{ type: "guide", level: 0.8 }, { type: "guide", level: 0.25 }]);
  });
});

describe("per-drum levels", () => {
  it("plays a drum not named at full, folds the hi-hat foot into the hi-hat, and makes nonsense silent", async () => {
    const { drumLevelFor, drumLevelKey } = await import("./kit");
    expect(drumLevelFor({}, "kick")).toBe(1);
    expect(drumLevelFor({ kick: 0.5 }, "kick")).toBe(0.5);
    expect(drumLevelFor({ kick: 0 }, "kick")).toBe(0);
    expect(drumLevelFor({ hihat: 0.3 }, "hhfoot")).toBe(0.3);
    expect(drumLevelKey("hhfoot")).toBe("hihat");
    expect(drumLevelKey("snare")).toBe("snare");
    expect(drumLevelFor({ kick: Number.NaN }, "kick")).toBe(0);
    expect(drumLevelFor({ kick: 1.5 }, "kick")).toBe(1.5); // a boost above the kit's balance
    expect(drumLevelFor({ kick: 7 }, "kick")).toBe(2);
  });
});
