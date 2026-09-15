import { describe, expect, it } from "vitest";
import type { StorageLike } from "./settings";
import { SENT_KEY, markSent, readSent, sentAt, sentLine, sentWords, subscribeSent } from "./sent";

function fakeStorage(seed: Record<string, string> = {}): StorageLike & { data: Record<string, string> } {
  const data = { ...seed };
  return { data, getItem: (k) => data[k] ?? null, setItem: (k, v) => { data[k] = v; }, removeItem: (k) => { delete data[k]; } };
}

/** Noon on 12 September 2026, in the device's own clock. */
const NOON = new Date(2026, 8, 12, 12, 0, 0).getTime();

describe("what you sent, and when", () => {
  it("remembers one moment per chart on this device, the latest send winning, and tells listeners", () => {
    const storage = fakeStorage();
    const seen: string[] = [];
    const off = subscribeSent(() => seen.push("sent"));
    try {
      expect(readSent(storage)).toEqual({});
      expect(sentAt(storage, "c1")).toBeNull();
      markSent(storage, "c1", () => 1000);
      markSent(storage, "c2", () => 2000);
      markSent(storage, "c1", () => 3000);
      expect(readSent(storage)).toEqual({ c1: 3000, c2: 2000 });
      expect(sentAt(storage, "c1")).toBe(3000);
      expect(seen.length).toBe(3);
    } finally { off(); }
  });

  it("reads a broken or foreign record as nothing sent, field by field", () => {
    expect(readSent(fakeStorage({ [SENT_KEY]: "{broken" }))).toEqual({});
    expect(readSent(fakeStorage({ [SENT_KEY]: "[1,2]" }))).toEqual({});
    expect(readSent(fakeStorage({ [SENT_KEY]: JSON.stringify({ c1: "yesterday", c2: -5, c3: 4000, "": 9 }) }))).toEqual({ c3: 4000 });
    expect(readSent(null)).toEqual({});
    // No storage, or no chart id: nothing written, nothing thrown, and no listener woken for nothing.
    const seen: string[] = [];
    const off = subscribeSent(() => seen.push("sent"));
    try {
      markSent(null, "c1");
      const empty = fakeStorage();
      markSent(empty, "");
      expect(empty.data).toEqual({});
      expect(seen).toEqual([]);
    } finally { off(); }
  });

  it("says the date a teacher can quote back, the time only when it was today, and the year only when it is not this one", () => {
    expect(sentWords(NOON, NOON + 3 * 24 * 3600_000)).toBe("sent 12 September");
    expect(sentLine(NOON, NOON + 3 * 24 * 3600_000)).toBe("Sent 12 September");
    expect(sentWords(new Date(2026, 8, 12, 15, 40).getTime(), NOON + 3600_000)).toBe("sent today, 3:40 pm");
    expect(sentWords(new Date(2026, 8, 12, 0, 5).getTime(), NOON)).toBe("sent today, 12:05 am");
    expect(sentWords(new Date(2026, 8, 12, 12, 0).getTime(), NOON)).toBe("sent today, 12:00 pm");
    expect(sentWords(new Date(2025, 11, 31, 9, 0).getTime(), NOON)).toBe("sent 31 December 2025");
    // Never a log, never "last sent", never a claim about the other end.
    for (const w of [sentWords(NOON, NOON + 86_400_000), sentLine(NOON, NOON)]) {
      expect(w).not.toMatch(/last|deliver|receiv|opened/i);
    }
  });
});
