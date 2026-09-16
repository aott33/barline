import type { Bar, Chart, Note, TimeSignature } from "@barline/chart-schema";
import { Frac, F } from "./rational";
import { drumDef, barContexts, barLength, beatGroups, beamGroups, beamLevel, countLabels, countUnit, placeVoice, type Placed } from "./rhythm";
import { SP, type Shapes, line, rect, dot, text, notehead, flag, restGlyph, wholeRest, halfRest, percussionClef, timeSig, simileSign, circlePath, tempoMark } from "./glyphs";

export interface EngraveOptions {
  /** Page width to lay out for. The result may be wider when a single bar needs more room; see Engraved.width. */
  width: number;
  /** Draw beat counts (1 + 2 + ...) above each bar. */
  counts?: boolean;
  /** Draw drum labels (SD, BD...) at the left of the first system. Always honoured: a bar that no longer fits beside the column grows the page (Engraved.width) instead of dropping the labels. */
  labels?: boolean;
  /** Draw a small bar number at the top-left of every bar. Defaults to true when counts are off. */
  barNumbers?: boolean;
  /** Extra floor on the width of real (non-simile) bars used to choose bars per system and share slack. The content-derived minimum always applies. */
  minBarWidth?: number;
}

export interface BarBox {
  index: number;
  /** Packed system extent: y is the system top, h the system height, so overlays sized to a system align. */
  x: number; y: number; w: number; h: number;
  staffTop: number;
  length: Frac;
  /**
   * x pixel for a position (fraction of a whole note) within this bar.
   * Piecewise linear: every onset (note or rest in any voice) maps to its own
   * x, positions between two onsets interpolate inside that gap. Strictly
   * increasing in pos, so midpoints between onsets stay between their x's.
   */
  xAt: (pos: Frac) => number;
  /**
   * x pixel for a fractional progress 0..1 through this bar, for playheads
   * driven by clock time. Goes through the same piecewise map as xAt, so
   * xAtNumber(0) is xAt(0), xAtNumber(1) is xAt(length), and the playhead
   * crosses each onset exactly when it sounds; its speed changes from gap to
   * gap but the motion is continuous. Values outside 0..1 clamp.
   */
  xAtNumber: (frac: number) => number;
}

export interface Engraved {
  shapes: Shapes;
  boxes: BarBox[];
  /** Laid-out width: opts.width, or the widest bar's need when that is larger, so the host can scroll horizontally. */
  width: number;
  height: number;
  /** Height of the tallest system. Systems are packed from their measured content, so heights vary. */
  systemH: number;
  /** Drum ids struck anywhere in the chart, in first-seen order. */
  drums: string[];
}

const STEM = 3.5 * SP;
const LEFT_PAD = 14, RIGHT_PAD = 14, CLEF_W = 24, LABEL_W = 46;
const TOP_MARGIN = 6, SYS_GAP = 16;
const BARLINE_W = 1.4;
const DYN_GLYPH: Record<string, string> = { ppp: "ppp", pp: "pp", p: "p", mp: "mp", mf: "mf", f: "f", ff: "ff", fff: "fff" };

interface NoteGeo { p: Placed; x: number; /** each head's own x: the chord's, or across the stem for a second */ xs: number[]; ys: number[]; stemX: number; extreme: number; base: number; end: number }
type BarCtx = ReturnType<typeof barContexts>[number];

export function engrave(chart: Chart, opts: EngraveOptions): Engraved {
  const ctx = barContexts(chart);
  const hasDown = chart.bars.some((b) => b.voices.some((v) => v.stem === "down"));
  const usedDrums = new Set<string>();
  chart.bars.forEach((b) => b.voices.forEach((v) => placeVoice(v).forEach((p) => p.notes.forEach((n) => usedDrums.add(n.drum)))));
  const plans = chart.bars.map((b, i) => planBar(chart, b, ctx[i]!, i, opts.minBarWidth ?? 0));
  // A one-bar system is the narrowest layout there is, so the widest bar's
  // content need is the floor. The label column is drawn whenever it was asked
  // for; below the floor the page grows so the host scrolls sideways. Glyphs
  // never shrink and labels are never dropped.
  const maxNeed = plans.length ? Math.max(...plans.map((p) => p.need)) : 0;
  const labelW = opts.labels ? LABEL_W : 0;
  const floor = LEFT_PAD + labelW + CLEF_W + RIGHT_PAD + maxNeed;
  const width = opts.width >= floor ? opts.width : floor;
  const systems = planSystems(plans, width, labelW);

  const S: Shapes = [];
  const boxes: BarBox[] = [];
  let yCursor = TOP_MARGIN, systemH = 0;
  systems.forEach(([a, b], s) => {
    const sys = engraveSystem(chart, ctx, plans, a, b, { width, opts, hasDown, usedDrums: [...usedDrums], labelW: s === 0 ? labelW : 0 });
    const bb = bounds(sys.shapes);
    const dy = yCursor - bb.minY;
    const h = bb.maxY - bb.minY;
    translateY(sys.shapes, dy);
    for (const box of sys.boxes) { box.y = yCursor; box.h = h; box.staffTop += dy; }
    S.push(...sys.shapes);
    boxes.push(...sys.boxes);
    systemH = Math.max(systemH, h);
    yCursor += h + SYS_GAP;
  });
  const height = Math.ceil(systems.length ? yCursor - SYS_GAP + TOP_MARGIN : 2 * TOP_MARGIN);
  return { shapes: S, boxes, width, height, systemH, drums: [...usedDrums] };
}

// ---- Horizontal planning -------------------------------------------------

/** Grace notes (flam 1, drag 2, ruff 3) on a note. */
const graceCount = (n: Note) => { const a = n.art ?? []; return a.includes("ruff") ? 3 : a.includes("drag") ? 2 : a.includes("flam") ? 1 : 0; };

/**
 * Publisher spacing table: the minimum width in px of the gap after an onset,
 * indexed by the time to the next onset (in any voice) as -log2 of whole
 * notes: whole 40, half 34, quarter 28, eighth 22, sixteenth 16,
 * thirty-second 13. A gap that falls between two anchors (a tuplet member, a
 * dotted gap) interpolates linearly in log2 of its length, so a triplet
 * eighth (1/12) sits between the eighth and the sixteenth at about 18.5 and a
 * sextuplet member (1/24) between the sixteenth and the thirty-second at about
 * 14.2. Shorter than a thirty-second stays at 13.
 */
export const GAP_TABLE = [40, 34, 28, 22, 16, 13];

/** Minimum width in px for a gap of the given length (a fraction of a whole note). */
export function gapMin(dur: Frac): number {
  const t = -Math.log2(dur.toNumber());
  if (t <= 0) return GAP_TABLE[0]!;
  const i = Math.floor(t);
  if (i >= GAP_TABLE.length - 1) return GAP_TABLE[GAP_TABLE.length - 1]!;
  const a = GAP_TABLE[i]!, b = GAP_TABLE[i + 1]!;
  return Math.round((a + (b - a) * (t - i)) * 10) / 10;
}

/** Extra room around a head beyond its gap: a ghost's parentheses, a flam's grace notes, dots. */
const GHOST_SIDE = 3, GRACE_W = 10, DOT_W = 4;

/** A displaced head's centre, mirrored across the stem: twice the stem's 4.6 offset from the chord's x. */
const HEAD_SHIFT = 9.2;

/**
 * Sideways shift of each head in a chord, in event order (M3-134). Two heads
 * under a space apart on one stem, a crash over a hi-hat or a snare over a
 * low tom, would print as one shape, so the second is set across the stem the
 * way a second in a chord is set: heads are taken from the stem's base
 * outward (an up stem lowest first, a down stem highest first, equal heights
 * in event order), the first sits on the normal side, and each head after it
 * crosses the stem when it is under a space from the previous head and that
 * head is on the normal side, else it returns. The stem, beams, flags and
 * marks stay on the chord's x. Zero for every head of a chord with no such
 * pair, so nothing else moves.
 */
export function chordOffsets(positions: number[], dir: "up" | "down"): number[] {
  const order = positions.map((pos, i) => ({ pos, i })).sort((a, b) => (dir === "up" ? b.pos - a.pos : a.pos - b.pos) || a.i - b.i);
  const out = positions.map(() => 0);
  let prev: number | null = null, prevNormal = true;
  for (const { pos, i } of order) {
    const cross: boolean = prev !== null && Math.abs(pos - prev) < 1 && prevNormal;
    out[i] = cross ? (dir === "up" ? HEAD_SHIFT : -HEAD_SHIFT) : 0;
    prevNormal = !cross;
    prev = pos;
  }
  return out;
}
/** Width of the one-bar repeat sign with air on both sides. */
const SIMILE_W = 26;
/** No real bar draws narrower than this, however little it holds. */
const BAR_FLOOR = 120;

/** Horizontal plan of a bar: fixed pads, the onsets in time order, and the minimum width of each gap between them. */
export interface BarPlan {
  padL: number;
  padR: number;
  /** Onset positions (union over voices, notes and rests) followed by the bar end. */
  anchors: Frac[];
  /** gaps[k] is the minimum width in px from anchors[k] to anchors[k + 1]. */
  gaps: number[];
  /** Pixels the bar's content needs: pads plus the gap minimums. Drives the page floor. */
  need: number;
  /** Width the bar asks for when systems are planned and slack is shared: need, floored for real bars. */
  weight: number;
  simile: boolean;
}

function barPads(bar: Bar, showTs: boolean) {
  const padL = 10 + (showTs ? 28 : 0) + (bar.repeatStart ? 12 : 0);
  const padR = 10 + (bar.repeatEnd ? 8 : 0);
  return { padL, padR };
}

/**
 * Proportional spacing. The onset set is the union over voices of every
 * placed event (notes and rests), plus the bar end. Each gap between two
 * consecutive onsets gets gapMin of its length, plus the extras of the heads
 * on either side: a parenthesised ghost adds 3 on each side, a grace group
 * adds 10 per grace before its head, a dot adds 4 after. Extras on the first
 * and last onset go into the pads. A simile bar holds only the sign.
 */
function planBar(chart: Chart, bar: Bar, c: BarCtx, i: number, minBarWidth: number): BarPlan {
  const showTs = c.tsChanged && (i === 0 || !!bar.timeSignature);
  let { padL, padR } = barPads(bar, showTs);
  const len = barLength(c.ts);
  if (bar.simile) {
    return { padL, padR, anchors: [Frac.zero, len], gaps: [SIMILE_W], need: padL + padR + SIMILE_W, weight: padL + padR + SIMILE_W, simile: true };
  }
  const byPos = new Map<string, { pos: Frac; before: number; after: number }>();
  for (const v of bar.voices) for (const p of placeVoice(v)) {
    if (p.pos.gte(len)) continue;
    const key = p.pos.toString();
    let o = byPos.get(key);
    if (!o) { o = { pos: p.pos, before: 0, after: 0 }; byPos.set(key, o); }
    const ghost = p.notes.some((n) => n.art?.includes("ghost")) ? GHOST_SIDE : 0;
    const grace = p.notes.reduce((g, n) => Math.max(g, graceCount(n)), 0);
    // A head set across the stem reaches past the chord on that side by the shift; the gap keeps it clear.
    const offsets = chordOffsets(p.notes.map((n) => drumDef(chart, n.drum).staffPosition), v.stem);
    const right = Math.max(0, ...offsets), left = Math.max(0, ...offsets.map((d) => -d));
    o.before = Math.max(o.before, ghost + GRACE_W * grace, left);
    o.after = Math.max(o.after, ghost + (p.dots ? DOT_W : 0), right);
  }
  const onsets = [...byPos.values()].sort((a, b) => a.pos.cmp(b.pos));
  if (!onsets.length || !onsets[0]!.pos.eq(Frac.zero)) onsets.unshift({ pos: Frac.zero, before: 0, after: 0 });
  const anchors = onsets.map((o) => o.pos).concat([len]);
  const gaps = onsets.map((o, k) => gapMin(anchors[k + 1]!.sub(o.pos)) + o.after + (onsets[k + 1]?.before ?? 0));
  padL += onsets[0]!.before;
  padR += onsets[onsets.length - 1]!.after;
  const need = padL + padR + gaps.reduce((a, b) => a + b, 0);
  return { padL, padR, anchors, gaps, need, weight: Math.max(need, BAR_FLOOR, minBarWidth), simile: false };
}

/**
 * Split bars into systems. Bars keep their own widths inside a system, so
 * systems are filled by weight, not by count: the fewest systems whose bars
 * fit, then (among those) the fewest systems that open with a simile sign, so
 * a one-bar repeat stays beside the bar it repeats, then the most balanced
 * split (smallest widest system, so 4 bars never lay out 3+1), ties going to
 * the earlier systems. The first system has less room when the label column
 * is drawn. Below 360px one bar per system, so notes never shrink past
 * legibility.
 */
function planSystems(plans: BarPlan[], width: number, labelW: number): [number, number][] {
  const n = plans.length;
  if (n === 0) return [];
  const single: [number, number][] = plans.map((_, i) => [i, i + 1]);
  if (width < 360) return single;
  const avail = (s: number) => width - LEFT_PAD - (s === 0 ? labelW : 0) - CLEF_W - RIGHT_PAD;
  const prefix = [0];
  plans.forEach((p) => prefix.push(prefix[prefix.length - 1]! + p.weight));
  const sum = (i: number, j: number) => prefix[j]! - prefix[i]!;
  type Cell = { starts: number; max: number; cut: number };
  // Splits whose widest systems differ by less than a time-signature pad count
  // as equally balanced; among those the later cut wins, so 5 bars lay out 3+2.
  const BALANCE_TOL = 30;
  const pick = (cands: Cell[]): Cell | null => {
    if (!cands.length) return null;
    cands.sort((a, b) => a.starts - b.starts || a.max - b.max);
    const top = cands[0]!;
    return cands.filter((c) => c.starts === top.starts && c.max <= top.max + BALANCE_TOL).reduce((a, c) => (c.cut > a.cut ? c : a));
  };
  // best[j] = best cost of laying bars [0, j) out in exactly k systems
  let best: (Cell | null)[] = Array.from({ length: n + 1 }, (_, j) => (j > 0 && sum(0, j) <= avail(0) ? { starts: 0, max: sum(0, j), cut: 0 } : null));
  const history: (Cell | null)[][] = [best];
  for (let k = 1; k <= n; k++) {
    if (best[n]) {
      const out: [number, number][] = [];
      let j = n;
      for (let kk = k; kk >= 1; kk--) { const c = history[kk - 1]![j]!; out.unshift([c.cut, j]); j = c.cut; }
      return out;
    }
    const next: (Cell | null)[] = Array(n + 1).fill(null);
    for (let j = 1; j <= n; j++) {
      const cands: Cell[] = [];
      for (let i = 1; i < j; i++) {
        const prev = best[i];
        if (!prev || sum(i, j) > avail(k)) continue;
        cands.push({ starts: prev.starts + (plans[i]!.simile ? 1 : 0), max: Math.max(prev.max, sum(i, j)), cut: i });
      }
      next[j] = pick(cands);
    }
    best = next;
    history.push(best);
  }
  return single;
}

/**
 * The position-to-x map of one laid-out bar. Onsets sit at the accumulated
 * gap widths, stretched by the bar's share of slack; a position between two
 * onsets interpolates inside its gap, and a position outside the bar continues
 * the edge gap's slope. xAtNumber runs the same map in float time, so the
 * playhead meets every onset where it is drawn and moves continuously,
 * slowing over long gaps and hurrying through dense ones.
 */
function barMap(plan: BarPlan, bx: number, barW: number): Pick<BarBox, "xAt" | "xAtNumber"> {
  const { anchors, gaps, padL, padR } = plan;
  const inner = barW - padL - padR;
  const g = inner / gaps.reduce((s, w) => s + w, 0);
  const xs = [bx + padL];
  gaps.forEach((w) => xs.push(xs[xs.length - 1]! + w * g));
  const last = anchors.length - 2;
  const xAt = (pos: Frac) => {
    let k = 0;
    while (k < last && pos.gte(anchors[k + 1]!)) k++;
    const a = anchors[k]!, b = anchors[k + 1]!;
    const t = pos.sub(a).div(b.sub(a)).toNumber();
    return xs[k]! + t * (xs[k + 1]! - xs[k]!);
  };
  const times = anchors.map((p) => p.toNumber());
  const xAtNumber = (frac: number) => {
    const t = Math.min(1, Math.max(0, frac)) * times[times.length - 1]!;
    let k = 0;
    while (k < last && t >= times[k + 1]!) k++;
    const u = (t - times[k]!) / (times[k + 1]! - times[k]!);
    return xs[k]! + u * (xs[k + 1]! - xs[k]!);
  };
  return { xAt, xAtNumber };
}

// ---- One system ----------------------------------------------------------

interface SysCtx { width: number; opts: EngraveOptions; hasDown: boolean; usedDrums: string[]; labelW: number }

/** Engrave bars [a, b) with the staff's top line at y = 0. The caller measures and packs the result. */
function engraveSystem(chart: Chart, ctx: BarCtx[], plans: BarPlan[], a: number, b: number, c: SysCtx): { shapes: Shapes; boxes: BarBox[] } {
  const S: Shapes = [];
  const boxes: BarBox[] = [];
  const { width, opts, hasDown, labelW } = c;
  const top = 0;
  const clefX = LEFT_PAD + labelW;
  const x0 = clefX + CLEF_W;
  const staffRight = width - RIGHT_PAD;
  // Slack beyond the bars' weights is shared in proportion to weight, so a
  // dense bar grows more than a simile bar; inside a bar the pads stay fixed
  // and the gaps grow in proportion to their minimums.
  const weights = plans.slice(a, b).map((p) => p.weight);
  const scale = (staffRight - x0) / weights.reduce((s, w) => s + w, 0);
  let cursor = x0;
  const showNumbers = opts.barNumbers ?? !opts.counts;

  for (let i = 0; i < 5; i++) line(S, labelW ? clefX : LEFT_PAD, top + i * SP, staffRight, top + i * SP, 1, undefined, "staff");
  percussionClef(S, clefX + 4, top);
  if (labelW) drawLabels(S, chart, c.usedDrums, top, LEFT_PAD, clefX);

  const stick: { x: number; s: string }[] = [];
  const dyn: { x: number; s: string; stick: boolean; bottom: number }[] = [];
  const ends: Map<"up" | "down", VoiceEnds>[] = [];
  const edges: { bx: number; barW: number; showTs: boolean; repeatEnd: boolean; last: boolean }[] = [];
  const header: ((y: number) => void)[] = [];
  const counts: ((y: number) => void)[] = [];

  for (let bi = a; bi < b; bi++) {
    const bar = chart.bars[bi]!;
    const { ts, tempo, tsChanged, tempoChanged } = ctx[bi]!;
    const plan = plans[bi]!;
    const showTs = tsChanged && (bi === 0 || !!bar.timeSignature);
    const { padL, padR } = plan;
    const len = barLength(ts);
    const bx = cursor;
    const barW = bi === b - 1 ? staffRight - bx : plan.weight * scale;
    cursor += barW;
    const { xAt, xAtNumber } = barMap(plan, bx, barW);
    boxes.push({ index: bi, x: bx, y: 0, w: barW, h: 0, staffTop: top, length: len, xAt, xAtNumber });

    // time signature, barlines, repeats
    // At the start of the piece the order is clef, time signature, then the
    // start repeat; a mid-system start repeat sits directly on the barline.
    if (showTs) timeSig(S, bx + 18, top, ts.num, ts.den);
    if (bar.repeatStart) {
      const rx = bx + (showTs ? 28 : 0);
      rect(S, rx + 1, top, 3, 4 * SP, "barline");
      line(S, rx + 7, top, rx + 7, top + 4 * SP, BARLINE_W, undefined, "barline");
      dot(S, rx + 12, top + 1.5 * SP, 1.8, "barline");
      dot(S, rx + 12, top + 2.5 * SP, 1.8, "barline");
    }
    const last = bi === chart.bars.length - 1;
    if (bar.repeatEnd) {
      dot(S, bx + barW - 12, top + 1.5 * SP, 1.8, "barline");
      dot(S, bx + barW - 12, top + 2.5 * SP, 1.8, "barline");
      line(S, bx + barW - 7, top, bx + barW - 7, top + 4 * SP, BARLINE_W, undefined, "barline");
      rect(S, bx + barW - 4, top, 3, 4 * SP, "barline");
    } else if (last) {
      line(S, bx + barW - 6, top, bx + barW - 6, top + 4 * SP, BARLINE_W, undefined, "barline");
      rect(S, bx + barW - 3, top, 3, 4 * SP, "barline");
    } else line(S, bx + barW, top, bx + barW, top + 4 * SP, BARLINE_W, undefined, "barline");

    // header row (placed once the body has been measured): number, ending, section, tempo, text, repeat count
    header.push((y) => {
      let hx = bx + 3;
      if (showNumbers) { const n = String(bi + 1); text(S, hx, y, n, 9, { k: "number" }); hx += n.length * 5.5 + 5; }
      if (bar.ending) {
        const ex = Math.max(hx, bx + padL - 6);
        line(S, ex, y - 9, ex, y + 2, 1, undefined, "header");
        line(S, ex, y - 9, bx + barW - 2, y - 9, 1, undefined, "header");
        const s = `${bar.ending}.`;
        text(S, ex + 4, y, s, 9, { k: "header" });
        hx = ex + 4 + s.length * 5.5 + 6;
      }
      if (bar.section) { text(S, hx, y, bar.section, 12, { serif: true, italic: true, k: "header" }); hx += bar.section.length * 6.5 + 10; }
      if (tempoChanged) hx = tempoMark(S, hx, y, tempo);
      // right-anchored items keep clear of the next bar's number and section
      let rx = bx + barW - (bi === b - 1 ? 4 : 14);
      // "xN" only when the bar repeats more than twice; a first ending already
      // says the section comes round again, so it carries no count.
      if (bar.repeatEnd && bar.repeatEnd > 2 && !bar.ending) { text(S, rx, y, `x${bar.repeatEnd}`, 11, { anchor: "end", weight: 700, k: "header" }); rx -= 26; }
      // Text such as "let ring" belongs to this bar, so it starts over the
      // first beat; when the section label or tempo mark already reaches
      // past that point it follows them with a gap instead of overlapping.
      if (bar.text) text(S, Math.max(xAt(F(0)), hx), y, bar.text, 10, { italic: true, k: "header" });
    });
    if (opts.counts && !bar.simile) counts.push((y) => drawCounts(S, bar, ts, xAt, y));
    edges.push({ bx, barW, showTs, repeatEnd: !!bar.repeatEnd, last });
    const voiceEnds = new Map<"up" | "down", VoiceEnds>();
    ends.push(voiceEnds);

    const bodyStart = S.length, stickStart = stick.length;
    if (!bar.simile) {
      const single = bar.voices.length === 1;
      bar.voices.forEach((voice) => {
        const placed = placeVoice(voice);
        voiceEnds.set(voice.stem, engraveVoice(S, chart, placed, voice.stem, ts, top, xAt, { single, len }, stick));
      });
    } else simileSign(S, bx + padL + (barW - padL - padR) / 2, top);
    // the dynamic hugs the lowest ink of its own bar: kick stems, down-voice rests, or the staff bottom
    if (bar.dynamic) dyn.push({ x: xAt(F(0)) - 4, s: DYN_GLYPH[bar.dynamic] ?? bar.dynamic, stick: stick.length > stickStart, bottom: Math.max(top + 4 * SP, bounds(S.slice(bodyStart)).maxY) });
  }

  // ties that leave a bar: to the next bar's matching note, or to the barline
  for (let k = 0; k < ends.length; k++) {
    const e = edges[k]!;
    const edgeX = e.bx + e.barW - (e.repeatEnd ? 10 : e.last ? 9 : 3);
    for (const [stem, v] of ends[k]!) {
      const dir = stem;
      if (v.last?.p.tie) {
        const next = ends[k + 1]?.get(stem)?.first;
        v.last.p.notes.forEach((n, i) => {
          const j = next ? next.p.notes.findIndex((m) => m.drum === n.drum) : -1;
          const y = v.last!.ys[i]!;
          if (next && j >= 0) tieArc(S, v.last!.x + 6, y, next.x - 6, next.ys[j]!, dir);
          else tieArc(S, v.last!.x + 6, y, edgeX, y, dir);
        });
      }
      // a tie that arrived over a system break: a half arc from the left edge into the first note
      if (k === 0 && a > 0 && v.first) {
        const from = tiedOut(chart.bars[a - 1]!, stem);
        const startX = e.bx + (e.showTs ? 30 : -10);
        v.first.p.notes.forEach((n, i) => { if (from.has(n.drum)) tieArc(S, Math.max(startX, v.first!.x - 20), v.first!.ys[i]!, v.first!.x - 6, v.first!.ys[i]!, dir); });
      }
    }
  }

  // rows outside the staff, positioned from the measured body. Sticking is one
  // row for the system; a dynamic sits under the sticking of its own bar when
  // that bar has any, otherwise just under its own bar's lowest shape.
  const body = bounds(S);
  const stickY = Math.max(top + (hasDown ? 72 : 48), body.maxY + 10);
  stick.forEach((s) => text(S, s.x, stickY, s.s, 9, { anchor: "middle" }));
  dyn.forEach((d) => text(S, d.x, d.stick ? stickY + 14 : Math.max(top + 4 * SP + 16, d.bottom + 14), d.s, 12, { serif: true, italic: true, weight: 700 }));
  // Rows above the staff hug the tallest ink in the system; a bare staff
  // (simile bars, rests only) keeps just 24px of air instead of stem height.
  const bare = body.minY >= top - 2;
  let headerY: number;
  if (counts.length) {
    const countsY = bare ? top - 24 : Math.min(top - 54, body.minY - 8);
    counts.forEach((f) => f(countsY));
    headerY = countsY - 14;
  } else headerY = bare ? top - 24 : Math.min(top - 40, body.minY - 8);
  header.forEach((f) => f(headerY));
  return { shapes: S, boxes };
}

/**
 * Drum labels in a column left of the clef, spread so no two are closer than
 * 9.5px, with a leader tick from each label to its staff position.
 */
function drawLabels(S: Shapes, chart: Chart, drums: string[], top: number, left: number, clefX: number) {
  const items = drums.map((d) => { const def = drumDef(chart, d); return { s: def.short, target: top + def.staffPosition * SP }; })
    .sort((p, q) => p.target - q.target);
  const GAP = 9.5;
  const ys: number[] = [];
  items.forEach((it, i) => ys.push(i === 0 ? it.target : Math.max(it.target, ys[i - 1]! + GAP)));
  const drift = ys.reduce((acc, y, i) => acc + (y - items[i]!.target), 0) / Math.max(1, ys.length);
  const textRight = left + 26;
  items.forEach((it, i) => {
    const y = ys[i]! - drift;
    text(S, textRight, y + 3, it.s, 9, { anchor: "end", k: "label" });
    line(S, textRight + 3, y, clefX - 3, it.target, 0.8, undefined, "label");
  });
}

const COUNT_SIZE = 10, COUNT_SIZE_TIGHT = 9, TIGHT_BEAT_PX = 60;

/**
 * The counts row. Labels print at the count font; when a bar carries the
 * three-syllable "trip let" and its beats are narrower than about 60px the
 * whole bar's labels drop to 9px so the words still fit without abbreviating.
 */
function drawCounts(S: Shapes, bar: Bar, ts: TimeSignature, xAt: (p: Frac) => number, y: number) {
  const labels = countLabels(bar, ts);
  const beatPx = xAt(countUnit(ts)) - xAt(Frac.zero);
  const tight = beatPx < TIGHT_BEAT_PX && labels.some((l) => l.label === "trip");
  const size = tight ? COUNT_SIZE_TIGHT : COUNT_SIZE;
  for (const { pos, label } of labels) {
    text(S, xAt(pos), y, label, size, { anchor: "middle", k: "count" });
  }
}

// ---- Measuring and packing -----------------------------------------------

const PATH_TOKEN = /[A-Za-z]|-?(?:\d+\.?\d*|\.\d+)(?:e-?\d+)?/g;
const ABSOLUTE = "MLCQTS";

/** Absolute points of a path; relative segments (our circle arcs) are skipped, which is conservative for extents. */
function pathPoints(d: string): [number, number][] {
  const out: [number, number][] = [];
  let cmd = "", pending: number | null = null;
  for (const tok of d.match(PATH_TOKEN) ?? []) {
    if (/[A-Za-z]/.test(tok)) { cmd = tok; pending = null; continue; }
    if (!ABSOLUTE.includes(cmd)) continue;
    if (pending === null) pending = Number(tok);
    else { out.push([pending, Number(tok)]); pending = null; }
  }
  return out;
}

function shiftPathY(d: string, dy: number): string {
  let cmd = "", i = 0;
  return d.replace(PATH_TOKEN, (tok) => {
    if (/[A-Za-z]/.test(tok)) { cmd = tok; i = 0; return tok; }
    const odd = i++ % 2 === 1;
    return odd && cmd && ABSOLUTE.includes(cmd) ? String(Number(tok) + dy) : tok;
  });
}

export interface Bounds { minX: number; maxX: number; minY: number; maxY: number }

/** Ink extents of a shape list. Text is estimated from its size: ascent 0.75em, descent 0.25em, 0.55em per character. */
export function bounds(shapes: Shapes): Bounds {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  const add = (x: number, y: number) => { if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y; };
  for (const s of shapes) {
    switch (s.t) {
      case "line": { const hw = s.w / 2; add(Math.min(s.x1, s.x2) - hw, Math.min(s.y1, s.y2) - hw); add(Math.max(s.x1, s.x2) + hw, Math.max(s.y1, s.y2) + hw); break; }
      case "rect": add(s.x, s.y); add(s.x + s.w, s.y + s.h); break;
      case "ellipse": add(s.cx - s.rx, s.cy - s.ry); add(s.cx + s.rx, s.cy + s.ry); break;
      case "circle": add(s.cx - s.r, s.cy - s.r); add(s.cx + s.r, s.cy + s.r); break;
      case "text": {
        const w = s.s.length * s.size * 0.55;
        const x1 = s.anchor === "end" ? s.x - w : s.anchor === "middle" ? s.x - w / 2 : s.x;
        add(x1, s.y - 0.75 * s.size); add(x1 + w, s.y + 0.25 * s.size);
        break;
      }
      case "path": { const hw = (s.w ?? 0) / 2; for (const [x, y] of pathPoints(s.d)) { add(x - hw, y - hw); add(x + hw, y + hw); } break; }
    }
  }
  if (!Number.isFinite(minX)) return { minX: 0, maxX: 0, minY: 0, maxY: 0 };
  return { minX, maxX, minY, maxY };
}

function translateY(shapes: Shapes, dy: number) {
  for (const s of shapes) {
    switch (s.t) {
      case "line": s.y1 += dy; s.y2 += dy; break;
      case "rect": case "text": s.y += dy; break;
      case "ellipse": case "circle": s.cy += dy; break;
      case "path": s.d = shiftPathY(s.d, dy); break;
    }
  }
}

// ---- Voices --------------------------------------------------------------

function headKind(chart: Chart, n: Note) {
  const def = drumDef(chart, n.drum);
  const art = n.art ?? [];
  let kind = def.notehead;
  if (art.includes("crossStick")) kind = "x";
  if (art.includes("bell")) kind = "diamond";
  return { def, kind };
}

/** First and last struck events of a voice in one bar, for ties that cross the barline. */
interface VoiceEnds { first: NoteGeo | null; last: NoteGeo | null }

/** Drums of the last struck event of the given voice in a bar when that event is tied onward. */
function tiedOut(bar: Bar, stem: "up" | "down"): Set<string> {
  const out = new Set<string>();
  if (bar.simile) return out;
  const v = bar.voices.find((x) => x.stem === stem);
  if (!v) return out;
  const notes = placeVoice(v).filter((p) => !p.rest);
  const last = notes[notes.length - 1];
  if (last?.tie) last.notes.forEach((n) => out.add(n.drum));
  return out;
}

/**
 * A tie: a shallow arc on the side away from the stem, from (x1, y1) to
 * (x2, y2). Both ends may be the same y (a half arc to or from a barline).
 */
function tieArc(S: Shapes, x1: number, y1: number, x2: number, y2: number, dir: "up" | "down") {
  const off = dir === "up" ? 8 : -8;
  S.push({ t: "path", fill: false, w: 1.3, d: `M${x1},${y1 + off * 0.6} Q${(x1 + x2) / 2},${(y1 + y2) / 2 + off * 1.6} ${x2},${y2 + off * 0.6}` });
}

/**
 * Which way a partial beam stub points. A stub belongs with the note that
 * completes the subdivision it sits in, so at beam level L it points left
 * when the note starts an odd number of level-L units after the start of its
 * beat (the "e" or the "a" of a sixteenth beat) and right otherwise. A
 * sixteenth on the "e" stubs left even when a rest opens the beat, and a
 * sixteenth on the beat stubs right. The count is an exact rational, never a
 * float. A note that does not land on the level's grid (a tuplet member
 * against a plain grid) has no metric answer, so it stubs back toward
 * whatever precedes it in the beam group.
 */
function stubPointsLeft(p: Placed, level: number, beatStart: Frac, hasPrev: boolean): boolean {
  const unit = F(1, 2 ** (level + 2)).mul(p.tuplet ? F(p.tuplet.normal, p.tuplet.actual) : F(1));
  const units = p.pos.sub(beatStart).div(unit);
  return units.d === 1 ? Math.abs(units.n) % 2 === 1 : hasPrev;
}

function engraveVoice(
  S: Shapes, chart: Chart, placed: Placed[], dir: "up" | "down", ts: TimeSignature, top: number,
  xAt: (p: Frac) => number, o: { single: boolean; len: Frac }, stick: { x: number; s: string }[],
): VoiceEnds {
  const sign = dir === "up" ? -1 : 1;
  // Rest rows. A lone voice rests mid-staff: the whole rest hangs from the
  // 4th line (top + SP), the half rest sits on the middle line. In two voices
  // the up voice rests in the top space and the down voice stays inside the
  // staff around the bottom line (quarter rest centred on it, half rest
  // sitting on it, whole rest hanging from the 2nd line). A ledger is drawn
  // only if a rest line ever falls outside the staff.
  // 4 * SP is the bottom line. It used to be 4.5, which is exactly hhfoot's own
  // staffPosition, so a down voice mixing hi-hat foot notes with rests printed the
  // rests in that drum's space and a reader scanning the foot line read "x, rest, x"
  // as belonging to the drum rather than to the voice.
  const restY = o.single ? top + 2 * SP : dir === "up" ? top + 1.5 * SP : top + 4 * SP;
  const wholeLine = o.single ? top + SP : dir === "up" ? top : top + 3 * SP;
  const halfLine = o.single ? top + 2 * SP : dir === "up" ? top + SP : top + 4 * SP;
  const ledger = (x: number, ly: number) => { if (ly < top || ly > top + 4 * SP) line(S, x - 9, ly, x + 9, ly, 1); };

  // whole-bar rest
  if (placed.length === 1 && placed[0]!.rest && placed[0]!.len.eq(o.len)) {
    const x = xAt(o.len.div(2));
    wholeRest(S, x, wholeLine); ledger(x, wholeLine);
    return { first: null, last: null };
  }

  const groups = beamGroups(placed, ts);
  const beats = beatGroups(ts);
  const beatStart = (pos: Frac) => (beats.find((b) => pos.gte(b.start) && pos.lt(b.end)) ?? beats[0]!).start;
  const allGeo: NoteGeo[] = [];
  const tupletGeos = new Map<number, TupletGeo>();

  for (const items of groups) {
    for (const it of items.filter((p) => p.rest)) {
      const x = xAt(it.pos);
      if (it.written.gte(F(1, 1))) { wholeRest(S, x, wholeLine); ledger(x, wholeLine); }
      else if (it.written.gte(F(1, 2))) { halfRest(S, x, halfLine); ledger(x, halfLine); }
      else restGlyph(S, beamLevel(it.written), x, restY);
      if (it.dots) dot(S, x + 9, restY - SP / 2, 1.8);
      if (it.tuplet) tupletEntry(tupletGeos, it).rests.push(it);
    }
    const notes = items.filter((p) => !p.rest);
    const geo: NoteGeo[] = notes.map((p) => {
      const positions = p.notes.map((n) => drumDef(chart, n.drum).staffPosition);
      const ys = positions.map((pos) => top + pos * SP);
      const x = xAt(p.pos);
      const xs = chordOffsets(positions, dir).map((d) => x + d);
      const stemX = x + (dir === "up" ? 4.6 : -4.6);
      const extreme = dir === "up" ? Math.min(...ys) : Math.max(...ys);
      const base = dir === "up" ? Math.max(...ys) : Math.min(...ys);
      return { p, x, xs, ys, stemX, extreme, base, end: extreme + sign * STEM };
    });
    const beamable = geo.filter((g) => beamLevel(g.p.written) >= 1 && !g.p.stemless);
    let end: number | null = null;
    if (beamable.length >= 2) end = dir === "up" ? Math.min(...beamable.map((g) => g.end)) : Math.max(...beamable.map((g) => g.end));

    for (const g of geo) {
      const stemEnd = end ?? g.end;
      const hollow = g.p.written.gte(F(1, 2));
      const ledgers = ledgerSpans(chart, g);
      g.p.notes.forEach((n, i) => drawNote(S, chart, n, g.x, g.xs[i]!, g.ys[i]!, hollow, ledgers));
      const hasStem = !g.p.stemless && g.p.written.lt(F(1, 1));
      if (hasStem) line(S, g.stemX, g.base, g.stemX, stemEnd, 1.3);
      if (g.p.dots) g.p.notes.forEach((n, i) => {
        const onLine = Number.isInteger(drumDef(chart, n.drum).staffPosition);
        for (let d = 0; d < g.p.dots; d++) dot(S, g.xs[i]! + 9.5 + d * 4, g.ys[i]! - (onLine ? SP / 2 : 0), 1.8);
      });
      if (hasStem && beamable.length === 1 && beamLevel(g.p.written) >= 1 && beamable[0] === g) flag(S, g.stemX, stemEnd, dir, beamLevel(g.p.written));
      if (hasStem && g.p.tremolo) {
        const my = (g.base + stemEnd) / 2;
        if (g.p.tremolo >= 3) text(S, g.stemX, my + 5, "z", 14, { anchor: "middle", weight: 700 });
        else for (let k = 0; k < g.p.tremolo; k++) line(S, g.stemX - 5, my + 3 + k * 4 - (g.p.tremolo - 1) * 2, g.stemX + 5, my - 3 + k * 4 - (g.p.tremolo - 1) * 2, 2);
      }
      // articulation marks stack outward from the stem end (or from the head if there is no stem)
      const marks: string[] = [];
      const arts = new Set(g.p.notes.flatMap((n) => n.art ?? []));
      if (arts.has("accent")) marks.push(">");
      if (arts.has("marcato")) marks.push("^");
      if (arts.has("open")) marks.push("o");
      if (arts.has("halfOpen")) marks.push("ø");
      if (arts.has("closed") || arts.has("dead")) marks.push("+");
      const anchorY = hasStem ? stemEnd : g.extreme;
      marks.forEach((m, k) => text(S, g.x, dir === "up" ? anchorY - 5 - k * 11 : anchorY + 13 + k * 11, m, 12, { anchor: "middle", weight: 700 }));
      // choke: an apostrophe above-right of the choked head, beside the stem
      g.p.notes.forEach((n, i) => { if (n.art?.includes("choke")) text(S, g.xs[i]! + 10, g.ys[i]! - 3, "’", 13, { anchor: "middle", weight: 700 }); });
      g.p.notes.forEach((n) => { if (n.sticking) stick.push({ x: g.x, s: n.sticking }); });
      if (g.p.tuplet) tupletEntry(tupletGeos, g.p).geos.push(g);
      allGeo.push(g);
    }

    if (end !== null) {
      const beam = (x1: number, x2: number, y: number) => {
        const yTop = dir === "up" ? y : y - 4;
        rect(S, Math.min(x1, x2) - 0.65, yTop, Math.abs(x2 - x1) + 1.3, 4);
      };
      beam(beamable[0]!.stemX, beamable[beamable.length - 1]!.stemX, end);
      const maxLevel = Math.max(...beamable.map((g) => beamLevel(g.p.written)));
      for (let L = 2; L <= maxLevel; L++) {
        const y = end - sign * 7 * (L - 1);
        beamable.forEach((g, i) => {
          if (beamLevel(g.p.written) < L) return;
          const next = beamable[i + 1], prev = beamable[i - 1];
          const nextHas = next && beamLevel(next.p.written) >= L;
          const prevHas = prev && beamLevel(prev.p.written) >= L;
          if (nextHas) beam(g.stemX, next!.stemX, y);
          else if (!prevHas) beam(g.stemX, g.stemX + (stubPointsLeft(g.p, L, beatStart(g.p.pos), !!prev) ? -8 : 8), y);
        });
      }
      // a tuplet whose notes all sit in this beam group is fully beamed
      const ids = new Set(beamable.filter((g) => g.p.tuplet).map((g) => g.p.tuplet!.id));
      ids.forEach((id) => { const e = tupletGeos.get(id)!; if (beamable.filter((g) => g.p.tuplet?.id === id).length === e.actualCount()) e.beamed = true; });
    }
  }

  // tuplet numbers and brackets
  for (const [, e] of tupletGeos) {
    const xs = e.geos.map((g) => g.x).concat(e.rests.map((r) => xAt(r.pos)));
    if (!xs.length) continue;
    const x1 = Math.min(...xs) - 4, x2 = Math.max(...xs) + 6;
    const yEdge = e.geos.length ? (dir === "up" ? Math.min(...e.geos.map((g) => g.end)) : Math.max(...e.geos.map((g) => g.end))) : restY;
    const y = dir === "up" ? yEdge - 6 : yEdge + 6;
    const mid = (x1 + x2) / 2;
    const bracketed = e.bracket && !e.beamed;
    // Beamed tuplets carry the number beyond the beam; a bracketed tuplet
    // holds it in the gap of the bracket, centred on the bracket line.
    const bracketY = y + sign * -2;
    text(S, mid, bracketed ? bracketY + 3.5 : dir === "up" ? y - 2 : y + 9, String(e.actual), 10, { anchor: "middle", italic: true, weight: 700 });
    if (bracketed) {
      line(S, x1, bracketY, mid - 7, bracketY, 1);
      line(S, mid + 7, bracketY, x2, bracketY, 1);
      line(S, x1, bracketY, x1, bracketY - sign * 5, 1);
      line(S, x2, bracketY, x2, bracketY - sign * 5, 1);
    }
  }

  // ties inside the bar: connect to the next event that strikes the same
  // drum. A tie on the bar's last event is drawn by the system, which knows
  // the next bar and the barline.
  allGeo.forEach((g, i) => {
    if (!g.p.tie) return;
    const next = allGeo[i + 1];
    if (!next) return;
    g.p.notes.forEach((n, k) => {
      const j = next.p.notes.findIndex((m) => m.drum === n.drum);
      if (j >= 0) tieArc(S, g.xs[k]! + 6, g.ys[k]!, next.xs[j]! - 6, next.ys[j]!, dir);
    });
  });
  return { first: allGeo[0] ?? null, last: allGeo[allGeo.length - 1] ?? null };
}

interface TupletGeo { geos: NoteGeo[]; rests: Placed[]; beamed: boolean; bracket: boolean; actual: number; actualCount: () => number }

function tupletEntry(map: Map<number, TupletGeo>, p: Placed): TupletGeo {
  const t = p.tuplet!;
  if (!map.has(t.id)) map.set(t.id, { geos: [], rests: [], beamed: false, bracket: t.bracket, actual: t.actual, actualCount: () => t.count });
  return map.get(t.id)!;
}

/** The ledger rows a head at `pos` needs: -1 down to its own row above the staff, 5 up to it below. */
function ledgerRows(pos: number): number[] {
  const rows: number[] = [];
  if (pos <= -1) for (let l = -1; l >= pos; l--) rows.push(l);
  if (pos >= 5) for (let l = 5; l <= pos; l++) rows.push(l);
  return rows;
}

/** The ledger lines of one chord: each row once, spanning every head that sits on it, so a crash set across the stem shares one line with the hi-hat's row. */
interface LedgerSpans { span: Map<number, { min: number; max: number }>; drawn: Set<number> }

function ledgerSpans(chart: Chart, g: NoteGeo): LedgerSpans {
  const span = new Map<number, { min: number; max: number }>();
  g.p.notes.forEach((n, i) => {
    for (const row of ledgerRows(drumDef(chart, n.drum).staffPosition)) {
      // The span starts at the chord's x, under the stem, so a line for a displaced head reaches across it.
      const x = g.xs[i]!;
      const had = span.get(row) ?? { min: g.x, max: g.x };
      span.set(row, { min: Math.min(had.min, x), max: Math.max(had.max, x) });
    }
  });
  return { span, drawn: new Set() };
}

/** One head: `x` is the chord's x, where grace notes sit; `headX` is the head's own, across the stem for a second. */
function drawNote(S: Shapes, chart: Chart, n: Note, x: number, headX: number, y: number, hollow: boolean, ledgers: LedgerSpans) {
  const { def, kind } = headKind(chart, n);
  const art = n.art ?? [];
  const top = y - def.staffPosition * SP;
  for (const row of ledgerRows(def.staffPosition)) {
    if (ledgers.drawn.has(row)) continue;
    ledgers.drawn.add(row);
    const { min, max } = ledgers.span.get(row)!;
    line(S, min - 8, top + row * SP, max + 8, top + row * SP, 1);
  }
  // grace notes for flam / drag / ruff
  const grace = graceCount(n);
  for (let k = grace; k >= 1; k--) {
    const gx = x - 12 - (k - 1) * 6;
    S.push({ t: "ellipse", cx: gx, cy: y, rx: 3.2, ry: 2.3, rot: -20 });
    line(S, gx + 2.8, y, gx + 2.8, y - 14, 1);
    if (grace === 1) line(S, gx - 1, y - 8, gx + 6, y - 12, 1);
  }
  if (grace > 1) rect(S, x - 12 - (grace - 1) * 6 + 2.2, y - 14, (grace - 1) * 6 + 1.2, 2);
  notehead(S, kind, headX, y, hollow);
  if (art.includes("rim")) S.push({ t: "path", d: circlePath(headX, y, 6.8), fill: false, w: 1.1 });
  if (art.includes("rimshot")) line(S, headX - 6.5, y + 6, headX + 6.5, y - 6, 1.6);
  if (art.includes("ghost")) {
    text(S, headX - 6.6, y + 3.5, "(", 11, { anchor: "middle" });
    text(S, headX + 6.6, y + 3.5, ")", 11, { anchor: "middle" });
  }
}
