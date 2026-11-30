import type { Kit } from "./kit";

export type KitCall =
  | { type: "hit"; drum: string; time: number; velocity: number; art: readonly string[] }
  | { type: "click"; time: number; accent: boolean }
  | { type: "say"; word: string; time: number; accent: boolean }
  | { type: "guide"; level: number }
  | { type: "drums"; level: number }
  | { type: "drumLevels"; levels: Record<string, number> }
  | { type: "dispose" };

export interface RecordingKit extends Kit {
  readonly calls: KitCall[];
  /** Hits only, in call order. */
  hits(): Extract<KitCall, { type: "hit" }>[];
  /** Clicks only, in call order. */
  clicks(): Extract<KitCall, { type: "click" }>[];
  /** Spoken counts only, in call order. */
  says(): Extract<KitCall, { type: "say" }>[];
  /** The guide level most recently set, or null when it never was. */
  guideLevel(): number | null;
  /** The drum level most recently set, or null when it never was. */
  drumLevel(): number | null;
}

/** A silent kit that records every call. Safe anywhere, including SSR and tests. */
export function createNoopKit(): RecordingKit {
  const calls: KitCall[] = [];
  return {
    calls,
    hit(drum, time, velocity, art) { calls.push({ type: "hit", drum, time, velocity, art: [...art] }); },
    click(time, accent) { calls.push({ type: "click", time, accent }); },
    say(word, time, accent) { calls.push({ type: "say", word, time, accent }); },
    setGuideLevel(level) { calls.push({ type: "guide", level }); },
    setDrumLevel(level) { calls.push({ type: "drums", level }); },
    setDrumLevels(levels) { calls.push({ type: "drumLevels", levels: { ...levels } }); },
    dispose() { calls.push({ type: "dispose" }); },
    hits() { return calls.filter((c): c is Extract<KitCall, { type: "hit" }> => c.type === "hit"); },
    clicks() { return calls.filter((c): c is Extract<KitCall, { type: "click" }> => c.type === "click"); },
    says() { return calls.filter((c): c is Extract<KitCall, { type: "say" }> => c.type === "say"); },
    guideLevel() {
      const g = calls.filter((c): c is Extract<KitCall, { type: "guide" }> => c.type === "guide");
      return g.length ? g[g.length - 1]!.level : null;
    },
    drumLevel() {
      const d = calls.filter((c): c is Extract<KitCall, { type: "drums" }> => c.type === "drums");
      return d.length ? d[d.length - 1]!.level : null;
    },
  };
}
