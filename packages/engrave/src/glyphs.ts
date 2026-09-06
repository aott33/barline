import type { Notehead } from "@barline/chart-schema";
import type { TempoMark } from "./rhythm";

export const SP = 9; // px per staff space

/**
 * Semantic kind of a shape, for renderers that theme ink by role (staff lines
 * lighter than notes, counts and bar numbers muted...). Undefined means main
 * notation ink: heads, stems, beams, rests, clef, time signature, marks.
 */
export type ShapeKind = "staff" | "barline" | "count" | "number" | "label" | "header" | "note";

export type Shape =
  | { t: "line"; x1: number; y1: number; x2: number; y2: number; w: number; dash?: string; k?: ShapeKind }
  | { t: "rect"; x: number; y: number; w: number; h: number; k?: ShapeKind }
  | { t: "ellipse"; cx: number; cy: number; rx: number; ry: number; rot: number; hollow?: boolean; k?: ShapeKind }
  | { t: "circle"; cx: number; cy: number; r: number; k?: ShapeKind }
  | { t: "path"; d: string; fill: boolean; w?: number; k?: ShapeKind }
  | { t: "text"; x: number; y: number; s: string; size: number; anchor?: "start" | "middle" | "end"; serif?: boolean; italic?: boolean; weight?: number; k?: ShapeKind };

export type Shapes = Shape[];

export const line = (S: Shapes, x1: number, y1: number, x2: number, y2: number, w = 1, dash?: string, k?: ShapeKind) => S.push({ t: "line", x1, y1, x2, y2, w, dash, k });
export const rect = (S: Shapes, x: number, y: number, w: number, h: number, k?: ShapeKind) => S.push({ t: "rect", x, y, w, h, k });
export const dot = (S: Shapes, cx: number, cy: number, r: number, k?: ShapeKind) => S.push({ t: "circle", cx, cy, r, k });
export const text = (S: Shapes, x: number, y: number, s: string, size: number, o: Partial<Extract<Shape, { t: "text" }>> = {}) =>
  S.push({ t: "text", x, y, s, size, ...o });

export function notehead(S: Shapes, kind: Notehead, x: number, y: number, hollow = false) {
  switch (kind) {
    case "x":
      line(S, x - 3.8, y - 3.8, x + 3.8, y + 3.8, 1.7);
      line(S, x - 3.8, y + 3.8, x + 3.8, y - 3.8, 1.7);
      break;
    case "circleX":
      line(S, x - 3.4, y - 3.4, x + 3.4, y + 3.4, 1.5);
      line(S, x - 3.4, y + 3.4, x + 3.4, y - 3.4, 1.5);
      S.push({ t: "path", d: circlePath(x, y, 5), fill: false, w: 1.2 });
      break;
    case "diamond":
      S.push({ t: "path", d: `M${x},${y - 4.6} L${x + 5},${y} L${x},${y + 4.6} L${x - 5},${y} Z`, fill: !hollow, w: 1.3 });
      break;
    case "triangle":
      S.push({ t: "path", d: `M${x - 5},${y + 3.8} L${x + 5},${y + 3.8} L${x},${y - 4.6} Z`, fill: !hollow, w: 1.3 });
      break;
    case "slash":
      line(S, x - 4, y + 4, x + 4, y - 4, 2.4);
      break;
    default:
      S.push({ t: "ellipse", cx: x, cy: y, rx: 5.2, ry: 3.7, rot: -20, hollow });
  }
}

export const circlePath = (cx: number, cy: number, r: number) =>
  `M${cx - r},${cy} a${r},${r} 0 1,0 ${2 * r},0 a${r},${r} 0 1,0 ${-2 * r},0`;

export function flag(S: Shapes, x: number, y: number, dir: "up" | "down", n: number) {
  const s = dir === "up" ? 1 : -1;
  for (let k = 0; k < n; k++) {
    const yy = y + s * k * 7;
    S.push({ t: "path", fill: true, d: `M${x},${yy} C${x + 1},${yy + s * 9} ${x + 9},${yy + s * 10} ${x + 8},${yy + s * 22} C${x + 8},${yy + s * 14} ${x + 3},${yy + s * 11} ${x},${yy + s * 9} Z` });
  }
}

/** Rest glyph for a written value. level: 0 quarter, 1 eighth, 2 sixteenth, 3 thirty-second. Whole and half handled by caller. */
export function restGlyph(S: Shapes, level: number, cx: number, cy: number) {
  if (level <= 0) {
    S.push({ t: "path", fill: false, w: 3.6, d: `M${cx - 3},${cy - 13} L${cx + 3.5},${cy - 5.5} L${cx - 2},${cy + 1} L${cx + 3.5},${cy + 7.5}` });
    S.push({ t: "path", fill: true, w: 1.4, d: `M${cx + 3.5},${cy + 7.5} C${cx + 1},${cy + 6} ${cx - 2.5},${cy + 7} ${cx - 1},${cy + 11.5} C${cx - 6},${cy + 9} ${cx - 5},${cy + 3.5} ${cx + 1.5},${cy + 5.5} Z` });
    return;
  }
  const hooks = Math.min(level, 3);
  const top = cy - 4 - (hooks - 1) * 3;
  for (let k = 0; k < hooks; k++) {
    const hy = top + k * 7, hx = cx - 3 - k * 1.5;
    S.push({ t: "circle", cx: hx, cy: hy, r: 2.1 });
    S.push({ t: "path", fill: false, w: 1.3, d: `M${hx},${hy} C${hx + 2},${hy + 4} ${hx + 5},${hy + 4} ${cx + 4 - k * 1.5},${hy - 1}` });
  }
  line(S, cx + 4, top - 1, cx - 1 - (hooks - 1) * 2, top + 12 + (hooks - 1) * 5, 1.4);
}

export function wholeRest(S: Shapes, cx: number, lineY: number) { rect(S, cx - 6, lineY, 12, 4.5); }
export function halfRest(S: Shapes, cx: number, lineY: number) { rect(S, cx - 6, lineY - 4.5, 12, 4.5); }

export function percussionClef(S: Shapes, x: number, top: number) {
  rect(S, x, top + SP, 3, 2 * SP);
  rect(S, x + 6, top + SP, 3, 2 * SP);
}

export function timeSig(S: Shapes, x: number, top: number, num: number, den: number) {
  text(S, x, top + 2 * SP - 1.5, String(num), 21, { anchor: "middle", serif: true, weight: 700 });
  text(S, x, top + 4 * SP - 1.5, String(den), 21, { anchor: "middle", serif: true, weight: 700 });
}

/** One-bar repeat (simile) sign. */
export function simileSign(S: Shapes, cx: number, top: number) {
  const cy = top + 2 * SP;
  line(S, cx - 6, cy + 7, cx + 6, cy - 7, 2.6);
  S.push({ t: "circle", cx: cx - 6, cy: cy - 3.5, r: 2 });
  S.push({ t: "circle", cx: cx + 6, cy: cy + 3.5, r: 2 });
}

/**
 * Metronome mark: the unit's note drawn with primitives (fonts rarely carry
 * U+2669 legibly), its dots, then "= bpm". A quarter is a filled head on a
 * stem; a half or whole is hollow; an eighth or shorter carries flags; each
 * dot sits right of the head, so 6/8 reads "dotted quarter = 64". Returns the
 * x after the mark.
 */
export function tempoMark(S: Shapes, x: number, y: number, mark: TempoMark): number {
  const den = Number(mark.unit.split("/")[1]);
  const hollow = den <= 2;
  const flags = Math.max(0, Math.log2(den) - 2);
  S.push({ t: "ellipse", cx: x + 3.6, cy: y - 2.6, rx: 3.4, ry: 2.4, rot: -20, ...(hollow ? { hollow } : {}), k: "header" });
  if (den > 1) line(S, x + 6.7, y - 3.4, x + 6.7, y - 15.5, 1.2, undefined, "header");
  for (let k = 0; k < flags; k++) {
    const fy = y - 15.5 + k * 4.5;
    S.push({ t: "path", fill: true, k: "header", d: `M${x + 6.7},${fy} C${x + 7.4},${fy + 5} ${x + 11.6},${fy + 5.5} ${x + 11.2},${fy + 11.5} C${x + 11.2},${fy + 7.5} ${x + 9},${fy + 6} ${x + 6.7},${fy + 4.5} Z` });
  }
  for (let k = 0; k < mark.dots; k++) dot(S, x + 10.6 + k * 3.6, y - 3.4, 1.25, "header");
  const lx = x + 11 + mark.dots * 3.6 + (flags ? 4 : 0);
  const label = `= ${Math.round(mark.bpm)}`;
  text(S, lx, y, label, 11, { serif: true, k: "header" });
  return lx + label.length * 6.2 + 12;
}
