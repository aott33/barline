import { describe, it, expect } from "vitest";
import { velocityFor } from "./kit";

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
