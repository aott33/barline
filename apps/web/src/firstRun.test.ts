import { describe, expect, it } from "vitest";
import { hasBarlineKey, isFirstVisit } from "./firstRun";
import { DEVICE_KEY, type StorageLike } from "./settings";
import { AUTH_STORAGE_KEY } from "./sync/supabaseBackend";

/** A storage that can list its keys, as localStorage does. */
function listable(entries: Record<string, string> = {}) {
  const map = new Map(Object.entries(entries));
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => { map.set(k, v); },
    removeItem: (k: string) => { map.delete(k); },
    get length() { return map.size; },
    key: (i: number) => [...map.keys()][i] ?? null,
  };
}

describe("isFirstVisit", () => {
  it("is true with nothing stored, or with no storage at all", () => {
    expect(isFirstVisit(listable())).toBe(true);
    expect(isFirstVisit(null)).toBe(true);
    expect(isFirstVisit(listable({ other: "1" }))).toBe(true);
  });

  it("is false once any barline key exists", () => {
    expect(isFirstVisit(listable({ [DEVICE_KEY]: "{}" }))).toBe(false);
    expect(isFirstVisit(listable({ "barline.settings.v1": "{}" }))).toBe(false);
    expect(hasBarlineKey(listable({ "barline.anything": "" }))).toBe(true);
  });

  it("is false with a stored session, even in storage that cannot list keys", () => {
    const plain: StorageLike = { getItem: (k) => (k === AUTH_STORAGE_KEY ? "{}" : null), setItem() {}, removeItem() {} };
    expect(hasBarlineKey(plain)).toBe(false);
    expect(isFirstVisit(plain)).toBe(false);
  });

  it("treats storage that throws as empty", () => {
    const broken = { getItem: () => { throw new Error("no"); }, setItem() {}, removeItem() {}, length: 1, key: () => { throw new Error("no"); } };
    expect(isFirstVisit(broken)).toBe(true);
  });
});
