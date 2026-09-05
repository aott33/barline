import type { Bar, Chart, Note, TimeSignature } from "@barline/chart-schema";
import { Frac, F } from "./rational";
import { drumDef, barContexts, barLength, beatGroups, beamGroups, beamLevel, isCompound, placeVoice, type Placed } from "./rhythm";
import { SP, type Shapes, line, rect, dot, text, notehead, flag, restGlyph, wholeRest, halfRest, percussionClef, timeSig, simileSign, circlePath, tempoMark } from "./glyphs";

export interface EngraveOptions {
  /** Page width to lay out for. The result may be wider when a single bar needs more room; see Engraved.width. */
  width: number;
  /** Draw beat counts (1 + 2 + ...) above each bar. */
  counts?: boolean;
  /** Draw drum labels (SD, BD...) at the left of the first system. Omitted when the column would push the widest bar past the page. */
  labels?: boolean;
  /** Draw a small bar number at the top-left of every bar. Defaults to true when counts are off. */
  barNumbers?: boolean;
  /** Extra floor on the bar width used to choose bars per system. The content-derived minimum always applies. */
  minBarWidth?: number;
}

export interface BarBox {
  index: number;
  /** Packed system extent: y is the system top, h the system height, so overlays sized to a system align. */
  x: number; y: number; w: number; h: number;
  staffTop: number;
  length: Frac;
  /** x pixel for a position (fraction of a whole note) within this bar. */
  xAt: (pos: Frac) => number;
  /** x pixel for a fractional progress 0..1 through this bar; for playheads driven by clock time. */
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

interface NoteGeo { p: Placed; x: number; ys: number[]; stemX: number; extreme: number; base: number; end: number }
type BarCtx = ReturnType<typeof barContexts>[number];

export function engrave(chart: Chart, opts: EngraveOptions): Engraved {
  const ctx = barContexts(chart);
  const hasDown = chart.bars.some((b) => b.voices.some((v) => v.stem === "down"));
  const usedDrums = new Set<string>();
  chart.bars.forEach((b) => b.voices.forEach((v) => placeVoice(v).forEach((p) => p.notes.forEach((n) => usedDrums.add(n.drum)))));
  const need = chart.bars.map((b, i) => barNeed(b, ctx[i]!, i));
  // A one-bar system is the narrowest layout there is, so the widest bar's
  // need is the floor. Below it, first give up the label column, then grow
  // the page so the host scrolls sideways; glyphs never shrink.
  const maxNeed = need.length ? Math.max(...need) : 0;
  const fitsAt = (w: number, lw: number) => w - LEFT_PAD - lw - CLEF_W - RIGHT_PAD >= maxNeed;
  const labelW = opts.labels && fitsAt(opts.width, LABEL_W) ? LABEL_W : 0;
  const width = fitsAt(opts.width, labelW) ? opts.width : LEFT_PAD + labelW + CLEF_W + RIGHT_PAD + maxNeed;
  const systems = planSystems(chart.bars.length, width, need, labelW, opts.minBarWidth ?? 0);

  const S: Shapes = [];
  const boxes: BarBox[] = [];
  let yCursor = TOP_MARGIN, systemH = 0;
  systems.forEach(([a, b], s) => {
    const sys = engraveSystem(chart, ctx, a, b, { width, opts, hasDown, usedDrums: [...usedDrums], labelW: s === 0 ? labelW : 0 });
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

/** Grace notes hanging off the first event of any voice; they need room before the first beat. */
function leadingGrace(bar: Bar): number {
  let g = 0;
  for (const v of bar.voices) {
    const first = placeVoice(v)[0];
    if (first) for (const n of first.notes) g = Math.max(g, graceCount(n));
  }
  return g;
}

function barPads(bar: Bar, showTs: boolean) {
  const padL = 10 + (showTs ? 28 : 0) + (bar.repeatStart ? 12 : 0) + 10 * leadingGrace(bar);
  const padR = 10 + (bar.repeatEnd ? 8 : 0);
  return { padL, padR };
}

/** Minimum pixels per slot of the finest subdivision in a bar; positions are linear in time, so a bar needs slots * slotPx. */
function slotPx(finest: Frac): number {
  if (finest.gte(F(1, 4))) return 40;
  if (finest.gte(F(1, 8))) return 24;
  if (finest.gte(F(1, 12))) return 22;
  if (finest.gte(F(1, 16))) return 18;
  if (finest.gte(F(1, 24))) return 14;
  return 12;
}

/** Minimum bar width at which every event of the bar is legible. */
function barNeed(bar: Bar, c: BarCtx, i: number): number {
  const showTs = c.tsChanged && (i === 0 || !!bar.timeSignature);
  const { padL, padR } = barPads(bar, showTs);
  if (bar.simile) return padL + padR + 90;
  const len = barLength(c.ts);
  let finest = len;
  bar.voices.forEach((v) => placeVoice(v).forEach((p) => { if (p.len.lt(finest)) finest = p.len; }));
  const slots = Math.ceil(len.div(finest).toNumber());
  return Math.max(120, padL + padR + slots * slotPx(finest));
}

/**
 * Split bars into systems. Systems are balanced (6 bars never lay out 3+3 as
 * 4+2, 4 bars as 3+1) and each system's bars must fit their content need.
 * Below 360px one bar per system, so notes never shrink past legibility.
 */
function planSystems(n: number, width: number, need: number[], labelW: number, floor: number): [number, number][] {
  if (n === 0) return [];
  const split = (nSys: number): [number, number][] => {
    const base = Math.floor(n / nSys), r = n % nSys;
    let a = 0;
    return Array.from({ length: nSys }, (_, s) => { const size = base + (s < r ? 1 : 0); const rng: [number, number] = [a, a + size]; a += size; return rng; });
  };
  const fits = (ranges: [number, number][]) => ranges.every(([a, b], s) => {
    const x0 = LEFT_PAD + (s === 0 ? labelW : 0) + CLEF_W;
    const barW = (width - x0 - RIGHT_PAD) / (b - a);
    return barW >= floor && need.slice(a, b).every((w) => barW >= w);
  });
  const maxBps = width < 360 ? 1 : n;
  for (let bps = maxBps; bps > 1; bps--) {
    const ranges = split(Math.ceil(n / bps));
    if (fits(ranges)) return ranges;
  }
  return split(n);
}

// ---- One system ----------------------------------------------------------

interface SysCtx { width: number; opts: EngraveOptions; hasDown: boolean; usedDrums: string[]; labelW: number }

/** Engrave bars [a, b) with the staff's top line at y = 0. The caller measures and packs the result. */
function engraveSystem(chart: Chart, ctx: BarCtx[], a: number, b: number, c: SysCtx): { shapes: Shapes; boxes: BarBox[] } {
  const S: Shapes = [];
  const boxes: BarBox[] = [];
  const { width, opts, hasDown, labelW } = c;
  const top = 0;
  const count = b - a;
  const clefX = LEFT_PAD + labelW;
  const x0 = clefX + CLEF_W;
  const barW = (width - x0 - RIGHT_PAD) / count;
  const staffRight = x0 + barW * count;
  const showNumbers = opts.barNumbers ?? !opts.counts;

  for (let i = 0; i < 5; i++) line(S, labelW ? clefX : LEFT_PAD, top + i * SP, staffRight, top + i * SP, 1, undefined, "staff");
  percussionClef(S, clefX + 4, top);
  if (labelW) drawLabels(S, chart, c.usedDrums, top, LEFT_PAD, clefX);

  const stick: { x: number; s: string }[] = [];
  const dyn: { x: number; s: string }[] = [];
  const header: ((y: number) => void)[] = [];
  const counts: ((y: number) => void)[] = [];

  for (let bi = a; bi < b; bi++) {
    const bar = chart.bars[bi]!;
    const { ts, bpm, tsChanged, tempoChanged } = ctx[bi]!;
    const bx = x0 + (bi - a) * barW;
    const showTs = tsChanged && (bi === 0 || !!bar.timeSignature);
    const { padL, padR } = barPads(bar, showTs);
    const len = barLength(ts);
    const inner = barW - padL - padR;
    const xAt = (pos: Frac) => bx + padL + pos.div(len).toNumber() * inner;
    const xAtNumber = (frac: number) => bx + padL + Math.min(1, Math.max(0, frac)) * inner;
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
      if (tempoChanged) hx = tempoMark(S, hx, y, bpm);
      // right-anchored items keep clear of the next bar's number and section
      let rx = bx + barW - (bi === b - 1 ? 4 : 14);
      if (bar.repeatEnd) { text(S, rx, y, `x${bar.repeatEnd}`, 11, { anchor: "end", weight: 700, k: "header" }); rx -= 26; }
      if (bar.text) text(S, rx, y, bar.text, 10, { anchor: "end", italic: true, k: "header" });
    });
    if (opts.counts && !bar.simile) counts.push((y) => drawCounts(S, bar, ts, xAt, y));
    if (bar.dynamic) dyn.push({ x: xAt(F(0)) - 4, s: DYN_GLYPH[bar.dynamic] ?? bar.dynamic });

    if (bar.simile) { simileSign(S, bx + barW / 2, top); continue; }

    const single = bar.voices.length === 1;
    bar.voices.forEach((voice) => {
      const placed = placeVoice(voice);
      engraveVoice(S, chart, placed, voice.stem, ts, top, xAt, { single, len }, stick);
    });
  }

  // rows outside the staff, positioned from the measured body
  const body = bounds(S);
  if (stick.length) {
    const stickY = Math.max(top + (hasDown ? 72 : 48), body.maxY + 10);
    stick.forEach((s) => text(S, s.x, stickY, s.s, 9, { anchor: "middle" }));
    dyn.forEach((d) => text(S, d.x, stickY + 14, d.s, 12, { serif: true, italic: true, weight: 700 }));
  } else {
    const dynY = Math.max(top + 4 * SP + 16, body.maxY + 14);
    dyn.forEach((d) => text(S, d.x, dynY, d.s, 12, { serif: true, italic: true, weight: 700 }));
  }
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

function drawCounts(S: Shapes, bar: Bar, ts: TimeSignature, xAt: (p: Frac) => number, y: number) {
  const beats = beatGroups(ts);
  const placedAll = bar.voices.flatMap((v) => placeVoice(v));
  const put = (x: number, s: string) => text(S, x, y, s, 10, { anchor: "middle", k: "count" });
  if (isCompound(ts)) {
    const unit = F(1, ts.den);
    for (let k = 0; k < ts.num; k++) put(xAt(unit.mul(k)), String(k + 1));
    return;
  }
  beats.forEach((b, i) => {
    const inBeat = placedAll.filter((p) => p.pos.gte(b.start) && p.pos.lt(b.end));
    const beatLen = b.end.sub(b.start);
    const hasTriplet = inBeat.some((p) => p.tuplet && p.tuplet.actual === 3);
    const hasSixteenth = inBeat.some((p) => !p.tuplet && p.written.lte(F(1, 16)));
    const n = String(i + 1);
    const labels = hasTriplet ? [n, "t", "l"] : hasSixteenth ? [n, "e", "+", "a"] : [n, "+"];
    labels.forEach((l, k) => put(xAt(b.start.add(beatLen.mul(F(k, labels.length)))), l));
  });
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

function engraveVoice(
  S: Shapes, chart: Chart, placed: Placed[], dir: "up" | "down", ts: TimeSignature, top: number,
  xAt: (p: Frac) => number, o: { single: boolean; len: Frac }, stick: { x: number; s: string }[],
) {
  const sign = dir === "up" ? -1 : 1;
  // Rest rows. A lone voice rests mid-staff: the whole rest hangs from the
  // 4th line (top + SP), the half rest sits on the middle line. In two voices
  // the up voice rests in the top space and the down voice stays inside the
  // staff around the bottom line (quarter rest centred on it, half rest
  // sitting on it, whole rest hanging from the 2nd line). A ledger is drawn
  // only if a rest line ever falls outside the staff.
  const restY = o.single ? top + 2 * SP : dir === "up" ? top + 1.5 * SP : top + 4.5 * SP;
  const wholeLine = o.single ? top + SP : dir === "up" ? top : top + 3 * SP;
  const halfLine = o.single ? top + 2 * SP : dir === "up" ? top + SP : top + 4 * SP;
  const ledger = (x: number, ly: number) => { if (ly < top || ly > top + 4 * SP) line(S, x - 9, ly, x + 9, ly, 1); };

  // whole-bar rest
  if (placed.length === 1 && placed[0]!.rest && placed[0]!.len.eq(o.len)) {
    const x = xAt(o.len.div(2));
    wholeRest(S, x, wholeLine); ledger(x, wholeLine);
    return;
  }

  const groups = beamGroups(placed, ts);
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
      const ys = p.notes.map((n) => top + drumDef(chart, n.drum).staffPosition * SP);
      const x = xAt(p.pos);
      const stemX = x + (dir === "up" ? 4.6 : -4.6);
      const extreme = dir === "up" ? Math.min(...ys) : Math.max(...ys);
      const base = dir === "up" ? Math.max(...ys) : Math.min(...ys);
      return { p, x, ys, stemX, extreme, base, end: extreme + sign * STEM };
    });
    const beamable = geo.filter((g) => beamLevel(g.p.written) >= 1 && !g.p.stemless);
    let end: number | null = null;
    if (beamable.length >= 2) end = dir === "up" ? Math.min(...beamable.map((g) => g.end)) : Math.max(...beamable.map((g) => g.end));

    for (const g of geo) {
      const stemEnd = end ?? g.end;
      const hollow = g.p.written.gte(F(1, 2));
      g.p.notes.forEach((n, i) => drawNote(S, chart, n, g.x, g.ys[i]!, hollow));
      const hasStem = !g.p.stemless && g.p.written.lt(F(1, 1));
      if (hasStem) line(S, g.stemX, g.base, g.stemX, stemEnd, 1.3);
      if (g.p.dots) g.p.notes.forEach((n, i) => {
        const onLine = Number.isInteger(drumDef(chart, n.drum).staffPosition);
        for (let d = 0; d < g.p.dots; d++) dot(S, g.x + 9.5 + d * 4, g.ys[i]! - (onLine ? SP / 2 : 0), 1.8);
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
      g.p.notes.forEach((n, i) => { if (n.art?.includes("choke")) text(S, g.x + 10, g.ys[i]! - 3, "’", 13, { anchor: "middle", weight: 700 }); });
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
          else if (!prevHas) beam(g.stemX, g.stemX + (prev ? -8 : 8), y);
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

  // ties: connect to the next event that strikes the same drum
  allGeo.forEach((g, i) => {
    if (!g.p.tie) return;
    const next = allGeo[i + 1];
    if (!next) return;
    g.p.notes.forEach((n, k) => {
      const j = next.p.notes.findIndex((m) => m.drum === n.drum);
      if (j < 0) return;
      const y1 = g.ys[k]!, y2 = next.ys[j]!;
      const off = dir === "up" ? 8 : -8;
      S.push({ t: "path", fill: false, w: 1.3, d: `M${g.x + 6},${y1 + off * 0.6} Q${(g.x + next.x) / 2},${(y1 + y2) / 2 + off * 1.6} ${next.x - 6},${y2 + off * 0.6}` });
    });
  });
}

interface TupletGeo { geos: NoteGeo[]; rests: Placed[]; beamed: boolean; bracket: boolean; actual: number; actualCount: () => number }

function tupletEntry(map: Map<number, TupletGeo>, p: Placed): TupletGeo {
  const t = p.tuplet!;
  if (!map.has(t.id)) map.set(t.id, { geos: [], rests: [], beamed: false, bracket: t.bracket, actual: t.actual, actualCount: () => t.count });
  return map.get(t.id)!;
}

function drawNote(S: Shapes, chart: Chart, n: Note, x: number, y: number, hollow: boolean) {
  const { def, kind } = headKind(chart, n);
  const art = n.art ?? [];
  if (def.staffPosition <= -1) for (let l = -1; l >= def.staffPosition; l--) line(S, x - 8, y + (l - def.staffPosition) * SP, x + 8, y + (l - def.staffPosition) * SP, 1);
  if (def.staffPosition >= 5) for (let l = 5; l <= def.staffPosition; l++) line(S, x - 8, y - (def.staffPosition - l) * SP, x + 8, y - (def.staffPosition - l) * SP, 1);
  // grace notes for flam / drag / ruff
  const grace = graceCount(n);
  for (let k = grace; k >= 1; k--) {
    const gx = x - 12 - (k - 1) * 6;
    S.push({ t: "ellipse", cx: gx, cy: y, rx: 3.2, ry: 2.3, rot: -20 });
    line(S, gx + 2.8, y, gx + 2.8, y - 14, 1);
    if (grace === 1) line(S, gx - 1, y - 8, gx + 6, y - 12, 1);
  }
  if (grace > 1) rect(S, x - 12 - (grace - 1) * 6 + 2.2, y - 14, (grace - 1) * 6 + 1.2, 2);
  notehead(S, kind, x, y, hollow);
  if (art.includes("rim")) S.push({ t: "path", d: circlePath(x, y, 6.8), fill: false, w: 1.1 });
  if (art.includes("rimshot")) line(S, x - 6.5, y + 6, x + 6.5, y - 6, 1.6);
  if (art.includes("ghost")) {
    text(S, x - 6.6, y + 3.5, "(", 11, { anchor: "middle" });
    text(S, x + 6.6, y + 3.5, ")", 11, { anchor: "middle" });
  }
}
