import type { Chart } from "@barline/chart-schema";
import { isTuplet } from "@barline/chart-schema";
import { Frac } from "./rational";
import { KEY, barContexts, barLength, voiceLength, writtenLen } from "./rhythm";

export interface Issue { rule: number; bar?: number; voice?: number; message: string }

const CYMBALS = new Set(["hihat", "hhfoot", "ride", "crash", "crash2", "china", "splash"]);

/**
 * Rule 9, the size of a chart (the second security review). The engraver's cost
 * per bar is worse than quadratic, and a chart arrives by link, by file and from
 * the account as well as from the editor, so the bounds are part of the contract
 * rather than a screen's choice. The schema carries the same numbers.
 */
export const LIMITS = { bars: 200, events: 64, title: 120, subtitle: 200, author: 120, notes: 2000, section: 40, text: 40 } as const;
const DRUMS = new Set(["snare", "tom1", "tom2", "tom3", "floor", "floor2", "kick", "kick2"]);

/** Semantic rules from chart-model.md that the JSON Schema cannot express. */
export function validateChart(chart: Chart): Issue[] {
  const issues: Issue[] = [];
  // rule 9: size. Checked first, and a chart over the bar cap is not walked further.
  if (chart.bars.length > LIMITS.bars) return [{ rule: 9, message: `${chart.bars.length} bars is more than ${LIMITS.bars}` }];
  for (const field of ["title", "subtitle", "author", "notes"] as const) {
    const value = chart[field];
    if (typeof value === "string" && value.length > LIMITS[field]) issues.push({ rule: 9, message: `${field} is longer than ${LIMITS[field]} characters` });
  }
  const ctx = barContexts(chart);
  let repeatOpen = false;
  chart.bars.forEach((bar, bi) => {
    for (const field of ["section", "text"] as const) {
      const value = bar[field];
      if (typeof value === "string" && value.length > LIMITS[field]) issues.push({ rule: 9, bar: bi, message: `${field} is longer than ${LIMITS[field]} characters` });
    }
    bar.voices.forEach((voice, vi) => {
      const count = voice.events.reduce((n, item) => n + (isTuplet(item) ? item.events.length : 1), 0);
      if (count > LIMITS.events) issues.push({ rule: 9, bar: bi, voice: vi, message: `${count} events in a voice is more than ${LIMITS.events}` });
    });
    const len = barLength(ctx[bi]!.ts);
    bar.voices.forEach((voice, vi) => {
      const got = voiceLength(voice);
      if (!got.eq(len)) issues.push({ rule: 1, bar: bi, voice: vi, message: `voice sums to ${got} but the bar is ${len}` });
      voice.events.forEach((item) => {
        if (isTuplet(item)) {
          const inner = item.events.reduce((a, e) => a.add(writtenLen(e)), Frac.zero);
          const want = Frac.parse(item.tuplet.base).mul(item.tuplet.actual);
          if (!inner.eq(want)) issues.push({ rule: 2, bar: bi, voice: vi, message: `tuplet inner sum ${inner} should be ${want}` });
        }
        const events = isTuplet(item) ? item.events : [item];
        for (const e of events) {
          const seen = new Set<string>();
          for (const n of e.notes ?? []) {
            if (seen.has(n.drum)) issues.push({ rule: 3, bar: bi, voice: vi, message: `${n.drum} struck twice in one event` });
            seen.add(n.drum);
            const art = new Set(n.art ?? []);
            const isCym = CYMBALS.has(n.drum), isDrum = DRUMS.has(n.drum);
            for (const a of ["open", "halfOpen", "closed", "bell", "edge", "choke"]) if (art.has(a as never) && !isCym) issues.push({ rule: 4, bar: bi, voice: vi, message: `${a} on ${n.drum}` });
            for (const a of ["rimshot", "crossStick", "rim"]) if (art.has(a as never) && !isDrum) issues.push({ rule: 4, bar: bi, voice: vi, message: `${a} on ${n.drum}` });
            if (art.has("ghost") && art.has("accent")) issues.push({ rule: 4, bar: bi, voice: vi, message: "ghost and accent together" });
            if (!KEY[n.drum] && !chart.kit?.[n.drum]) issues.push({ rule: 7, bar: bi, voice: vi, message: `drum ${n.drum} not in the key or kit` });
          }
        }
      });
    });
    if (bar.repeatStart) repeatOpen = true;
    if (bar.repeatEnd) { if (!repeatOpen && bi !== 0) issues.push({ rule: 6, bar: bi, message: "repeatEnd without repeatStart" }); repeatOpen = false; }
  });
  // rule 5: endings contiguous from 1 within each repeated passage
  let expect = 1;
  chart.bars.forEach((bar, bi) => {
    if (bar.repeatStart) expect = 1;
    if (bar.ending) {
      if (bar.ending !== expect && bar.ending !== expect - 1) issues.push({ rule: 5, bar: bi, message: `ending ${bar.ending} out of sequence` });
      if (bar.ending === expect) expect++;
    }
  });
  if (chart.rights?.status === "published" && chart.rights.source === "imported") issues.push({ rule: 8, message: "imported charts cannot be published" });
  return issues;
}
