import type { Bar, Chart, Note, TimeSignature } from "@barline/chart-schema";
import { Frac, F } from "./rational";
import { drumDef, barContexts, barLength, beatGroups, beamGroups, beamLevel, isCompound, placeVoice, type Placed } from "./rhythm";
import { SP, type Shapes, line, rect, text, notehead, flag, restGlyph, wholeRest, halfRest, percussionClef, timeSig, simileSign, circlePath } from "./glyphs";

export interface EngraveOptions {
  width: number;
  /** Draw beat counts (1 + 2 + ...) above each bar. */
  counts?: boolean;
  /** Draw drum labels (SD, BD...) at the left of the first system. */
  labels?: boolean;
  /** Draw bar numbers (ignored when counts is on). */
  barNumbers?: boolean;
  /** Minimum bar width used to choose bars per system. */
  minBarWidth?: number;
}

export interface BarBox {
  index: number;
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
  width: number;
  height: number;
  systemH: number;
  /** Drum ids struck anywhere in the chart, in first-seen order. */
  drums: string[];
}

const STEM = 3.3 * SP;
const DYN_GLYPH: Record<string, string> = { ppp: "ppp", pp: "pp", p: "p", mp: "mp", mf: "mf", f: "f", ff: "ff", fff: "fff" };

interface NoteGeo { p: Placed; x: number; ys: number[]; stemX: number; extreme: number; base: number; end: number }

export function engrave(chart: Chart, opts: EngraveOptions): Engraved {
  const S: Shapes = [];
  const boxes: BarBox[] = [];
  const width = opts.width;
  const ctx = barContexts(chart);
  const hasDown = chart.bars.some((b) => b.voices.some((v) => v.stem === "down"));
  const ABOVE = 76, BELOW = hasDown ? 92 : 62, SYS_H = ABOVE + 4 * SP + BELOW;
  const leftPad = 8, rightPad = 8;
  const minBar = opts.minBarWidth ?? 230;
  const bps = Math.max(1, Math.floor((width - 70) / minBar));
  const nSys = Math.ceil(chart.bars.length / bps);
  const usedDrums = new Set<string>();
  chart.bars.forEach((b) => b.voices.forEach((v) => placeVoice(v).forEach((p) => p.notes.forEach((n) => usedDrums.add(n.drum)))));

  for (let s = 0; s < nSys; s++) {
    const sysTop = 10 + s * SYS_H;
    const top = sysTop + ABOVE;
    const first = s * bps;
    const sysBars = chart.bars.slice(first, first + bps);
    const labelW = opts.labels && s === 0 ? 34 : 0;
    const clefX = leftPad + labelW;
    const clefW = 24;
    const x0 = clefX + clefW;
    const barW = (width - x0 - rightPad) / bps;
    const staffRight = x0 + barW * sysBars.length;

    for (let i = 0; i < 5; i++) line(S, leftPad, top + i * SP, staffRight, top + i * SP, 1);
    percussionClef(S, clefX + 4, top);
    if (labelW) {
      [...usedDrums].forEach((d) => {
        const def = drumDef(chart, d);
        text(S, leftPad + 30, top + def.staffPosition * SP + 3, def.short, 8, { anchor: "end" });
      });
    }

    sysBars.forEach((bar, c) => {
      const bi = first + c;
      const { ts, bpm, tsChanged, tempoChanged } = ctx[bi]!;
      const bx = x0 + c * barW;
      const showTs = tsChanged && (bi === 0 || !!bar.timeSignature);
      const padL = 10 + (showTs ? 32 : 0) + (bar.repeatStart ? 12 : 0);
      const padR = 10 + (bar.repeatEnd ? 8 : 0);
      const len = barLength(ts);
      const inner = barW - padL - padR;
      const xAt = (pos: Frac) => bx + padL + pos.div(len).toNumber() * inner;
      const xAtNumber = (frac: number) => bx + padL + Math.min(1, Math.max(0, frac)) * inner;
      boxes.push({ index: bi, x: bx, y: sysTop, w: barW, h: SYS_H, staffTop: top, length: len, xAt, xAtNumber });

      // time signature, barlines, repeats
      if (showTs) timeSig(S, bx + (bar.repeatStart ? 12 : 0) + 20, top, ts.num, ts.den);
      if (bar.repeatStart) {
        rect(S, bx + 1, top, 3, 4 * SP);
        line(S, bx + 7, top, bx + 7, top + 4 * SP, 1);
        S.push({ t: "circle", cx: bx + 12, cy: top + 1.5 * SP, r: 1.8 });
        S.push({ t: "circle", cx: bx + 12, cy: top + 2.5 * SP, r: 1.8 });
      }
      const last = bi === chart.bars.length - 1;
      if (bar.repeatEnd) {
        S.push({ t: "circle", cx: bx + barW - 12, cy: top + 1.5 * SP, r: 1.8 });
        S.push({ t: "circle", cx: bx + barW - 12, cy: top + 2.5 * SP, r: 1.8 });
        line(S, bx + barW - 7, top, bx + barW - 7, top + 4 * SP, 1);
        rect(S, bx + barW - 4, top, 3, 4 * SP);
        text(S, bx + barW - 4, top - 42, `x${bar.repeatEnd}`, 10, { anchor: "end", weight: 700 });
      } else if (last) {
        line(S, bx + barW - 5, top, bx + barW - 5, top + 4 * SP, 1);
        rect(S, bx + barW - 2.5, top, 3, 4 * SP);
      } else line(S, bx + barW, top, bx + barW, top + 4 * SP, 1);

      // header row: section, tempo, text, ending bracket
      let hx = bx + 2;
      if (bar.section) { text(S, hx, sysTop + 12, bar.section, 12, { serif: true, italic: true }); hx += bar.section.length * 6.5 + 10; }
      if (tempoChanged) text(S, hx, sysTop + 12, `\u2669 = ${Math.round(bpm)}`, 11, { serif: true });
      if (bar.text) text(S, bx + barW - 4, sysTop + 12, bar.text, 10, { anchor: "end", italic: true });
      if (bar.ending) {
        line(S, bx + padL - 6, top - 46, bx + padL - 6, top - 36, 1);
        line(S, bx + padL - 6, top - 46, bx + barW - 2, top - 46, 1);
        text(S, bx + padL - 2, top - 38, `${bar.ending}.`, 9);
      }
      if (opts.counts) drawCounts(S, bar, ts, xAt, top - 54);
      else if (opts.barNumbers !== false && c === 0 && !bar.section) text(S, bx + 2, sysTop + 12, String(bi + 1), 9, { serif: true, italic: true });
      if (bar.dynamic) text(S, bx + 2, top + (hasDown ? 92 : 64), DYN_GLYPH[bar.dynamic] ?? bar.dynamic, 12, { serif: true, italic: true, weight: 700 });

      if (bar.simile) { simileSign(S, bx + barW / 2, top); return; }

      const single = bar.voices.length === 1;
      bar.voices.forEach((voice) => {
        const placed = placeVoice(voice);
        const dir = voice.stem;
        engraveVoice(S, chart, placed, dir, ts, top, xAt, { single, hasDown, len });
      });
    });
  }
  return { shapes: S, boxes, width, height: 10 + nSys * SYS_H + 6, systemH: SYS_H, drums: [...usedDrums] };
}

function drawCounts(S: Shapes, bar: Bar, ts: TimeSignature, xAt: (p: Frac) => number, y: number) {
  const beats = beatGroups(ts);
  const placedAll = bar.voices.flatMap((v) => placeVoice(v));
  if (isCompound(ts)) {
    const unit = F(1, ts.den);
    for (let k = 0; k < ts.num; k++) text(S, xAt(unit.mul(k)), y, String(k + 1), 10, { anchor: "middle" });
    return;
  }
  beats.forEach((b, i) => {
    const inBeat = placedAll.filter((p) => p.pos.gte(b.start) && p.pos.lt(b.end));
    const beatLen = b.end.sub(b.start);
    const hasTriplet = inBeat.some((p) => p.tuplet && p.tuplet.actual === 3);
    const hasSixteenth = inBeat.some((p) => !p.tuplet && p.written.lte(F(1, 16)));
    const n = String(i + 1);
    const labels = hasTriplet ? [n, "t", "l"] : hasSixteenth ? [n, "e", "+", "a"] : [n, "+"];
    labels.forEach((l, k) => text(S, xAt(b.start.add(beatLen.mul(F(k, labels.length)))), y, l, 10, { anchor: "middle" }));
  });
}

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
  xAt: (p: Frac) => number, o: { single: boolean; hasDown: boolean; len: Frac },
) {
  const sign = dir === "up" ? -1 : 1;
  const restY = o.single ? top + 2 * SP : dir === "up" ? top + 1 * SP : top + 4.5 * SP;
  const stickY = top + (o.hasDown ? 80 : 52);

  // whole-bar rest
  if (placed.length === 1 && placed[0]!.rest && placed[0]!.len.eq(o.len)) {
    wholeRest(S, xAt(o.len.div(2)), o.single || dir === "up" ? top + SP : top + 3 * SP);
    return;
  }

  const groups = beamGroups(placed, ts);
  const allGeo: NoteGeo[] = [];
  const tupletGeos = new Map<number, TupletGeo>();

  for (const items of groups) {
    for (const it of items.filter((p) => p.rest)) {
      const x = xAt(it.pos);
      if (it.written.gte(F(1, 1))) wholeRest(S, x, restY - SP);
      else if (it.written.gte(F(1, 2))) halfRest(S, x, restY);
      else restGlyph(S, beamLevel(it.written), x, restY);
      if (it.dots) S.push({ t: "circle", cx: x + 9, cy: restY - SP / 2, r: 1.8 });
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
      g.p.notes.forEach((n, i) => drawNote(S, chart, n, g.x, g.ys[i]!, hollow, dir));
      const hasStem = !g.p.stemless && g.p.written.lt(F(1, 1));
      if (hasStem) line(S, g.stemX, g.base, g.stemX, stemEnd, 1.3);
      if (g.p.dots) g.p.notes.forEach((n, i) => {
        const onLine = Number.isInteger(drumDef(chart, n.drum).staffPosition);
        for (let d = 0; d < g.p.dots; d++) S.push({ t: "circle", cx: g.x + 9.5 + d * 4, cy: g.ys[i]! - (onLine ? SP / 2 : 0), r: 1.8 });
      });
      if (hasStem && beamable.length === 1 && beamLevel(g.p.written) >= 1 && beamable[0] === g) flag(S, g.stemX, stemEnd, dir, beamLevel(g.p.written));
      if (hasStem && g.p.tremolo) {
        const my = (g.base + stemEnd) / 2;
        if (g.p.tremolo >= 3) text(S, g.stemX, my + 4, "z", 11, { anchor: "middle", weight: 700, italic: true });
        else for (let k = 0; k < g.p.tremolo; k++) line(S, g.stemX - 5, my + 3 + k * 4 - (g.p.tremolo - 1) * 2, g.stemX + 5, my - 3 + k * 4 - (g.p.tremolo - 1) * 2, 2);
      }
      // articulation marks stack outward from the stem end (or from the head if there is no stem)
      const marks: string[] = [];
      const arts = new Set(g.p.notes.flatMap((n) => n.art ?? []));
      if (arts.has("accent")) marks.push(">");
      if (arts.has("marcato")) marks.push("^");
      if (arts.has("open")) marks.push("o");
      if (arts.has("halfOpen")) marks.push("\u00f8");
      if (arts.has("closed") || arts.has("dead")) marks.push("+");
      if (arts.has("choke")) marks.push("\u2019");
      const anchorY = hasStem ? stemEnd : g.extreme;
      marks.forEach((m, k) => text(S, g.x, dir === "up" ? anchorY - 5 - k * 11 : anchorY + 13 + k * 11, m, 12, { anchor: "middle", weight: 700 }));
      g.p.notes.forEach((n) => { if (n.sticking) text(S, g.x, stickY, n.sticking, 9, { anchor: "middle" }); });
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
    text(S, (x1 + x2) / 2, dir === "up" ? y - 2 : y + 9, String(e.actual), 10, { anchor: "middle", italic: true, weight: 700 });
    if (e.bracket && !e.beamed) {
      const mid = (x1 + x2) / 2;
      line(S, x1, y + sign * -2, mid - 7, y + sign * -2, 1);
      line(S, mid + 7, y + sign * -2, x2, y + sign * -2, 1);
      line(S, x1, y + sign * -2, x1, y + sign * -2 - sign * 5, 1);
      line(S, x2, y + sign * -2, x2, y + sign * -2 - sign * 5, 1);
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

function drawNote(S: Shapes, chart: Chart, n: Note, x: number, y: number, hollow: boolean, dir: "up" | "down") {
  const { def, kind } = headKind(chart, n);
  const art = n.art ?? [];
  if (def.staffPosition <= -1) for (let l = -1; l >= def.staffPosition; l--) line(S, x - 8, y + (l - def.staffPosition) * SP, x + 8, y + (l - def.staffPosition) * SP, 1);
  if (def.staffPosition >= 5) for (let l = 5; l <= def.staffPosition; l++) line(S, x - 8, y - (def.staffPosition - l) * SP, x + 8, y - (def.staffPosition - l) * SP, 1);
  // grace notes for flam / drag / ruff
  const grace = art.includes("ruff") ? 3 : art.includes("drag") ? 2 : art.includes("flam") ? 1 : 0;
  for (let k = grace; k >= 1; k--) {
    const gx = x - 9 - (k - 1) * 6;
    S.push({ t: "ellipse", cx: gx, cy: y, rx: 3.2, ry: 2.3, rot: -20 });
    line(S, gx + 2.8, y, gx + 2.8, y - 14, 1);
    if (grace === 1) line(S, gx - 1, y - 8, gx + 6, y - 12, 1);
  }
  if (grace > 1) rect(S, x - 9 - (grace - 1) * 6 + 2.2, y - 14, (grace - 1) * 6 + 1.2, 2);
  notehead(S, kind, x, y, hollow);
  if (art.includes("rim")) S.push({ t: "path", d: circlePath(x, y, 6.8), fill: false, w: 1.1 });
  if (art.includes("rimshot")) line(S, x - 6.5, y + 6, x + 6.5, y - 6, 1.6);
  if (art.includes("ghost")) {
    text(S, x - 8.5, y + 4, "(", 12, { anchor: "middle" });
    text(S, x + 8.5, y + 4, ")", 12, { anchor: "middle" });
  }
  void dir;
}
