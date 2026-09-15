import type { Chart } from "@barline/chart-schema";
import { bounds, type BarBox, type Shapes } from "barline-engrave";

/**
 * The page a chart prints on (M3-125): what is decided here rather than in
 * the screen, so the numbers can be tested without a browser.
 *
 * The width is the one measurement that has to fit two papers at once. A4 is
 * 210 mm wide and Letter 8.5 in (215.9 mm); inside a 15 mm margin on each side
 * A4 leaves 180 mm, which is 680 CSS px at 96 dpi, and Letter leaves 3 mm more
 * on each side. So a sheet engraved at 680 px fits both, and which paper is in
 * the tray is the print window's question, not the app's. The notation expert
 * ruled that the engraver's own staff size (9 px a space, a 9.5 mm staff) is
 * already at the top of the beginner method-book range, so nothing is scaled.
 */
export const PAGE_WIDTH = 680;

/**
 * Bleed above and below each system's window, so a glyph the engraver's
 * bounds estimate (text is measured by its size, not drawn) put a pixel or two
 * outside the system is never clipped at a page break. It eats into the
 * engraver's gap between systems, which is empty.
 */
export const SYSTEM_BLEED = 6;

/** One system of the engraving: the window of the page it occupies, and the bars in it. */
export interface SystemWindow { y: number; h: number; first: number; last: number }

/** The systems of an engraving, from its bar boxes: boxes on the same system share a top. */
export function systemWindows(boxes: BarBox[]): SystemWindow[] {
  const out: SystemWindow[] = [];
  for (const b of boxes) {
    const cur = out[out.length - 1];
    if (cur && cur.y === b.y) cur.last = b.index;
    else out.push({ y: b.y, h: b.h, first: b.index, last: b.index });
  }
  return out;
}

/**
 * Each shape given to the one system whose window holds the middle of its
 * ink, so a page break between two systems' SVGs cannot fall through a beam
 * or a stem. A shape outside every window (there are none today: the
 * engraver packs each system from its own bounds) goes to the nearest one.
 */
export function shapesBySystem(shapes: Shapes, systems: SystemWindow[]): Shapes[] {
  const out: Shapes[] = systems.map(() => []);
  if (systems.length === 0) return out;
  for (const s of shapes) {
    const b = bounds([s]);
    const mid = (b.minY + b.maxY) / 2;
    let at = systems.findIndex((w) => mid >= w.y - SYSTEM_BLEED && mid <= w.y + w.h + SYSTEM_BLEED);
    if (at < 0) {
      let best = Infinity;
      systems.forEach((w, i) => {
        const d = Math.min(Math.abs(mid - w.y), Math.abs(mid - (w.y + w.h)));
        if (d < best) { best = d; at = i; }
      });
    }
    out[at]!.push(s);
  }
  return out;
}

/**
 * Bar numbers on paper follow the bar count, not the screen setting: none
 * on a chart of eight bars or fewer, which is the reference render, and on
 * every bar past that, where a teacher says "from bar 12".
 */
export const printBarNumbers = (chart: Chart): boolean => chart.bars.length > 8;

/** The words that name a system to a screen reader: "Line 2, bars 3 to 4". */
export function systemLabel(w: SystemWindow, i: number): string {
  return w.first === w.last ? `Line ${i + 1}, bar ${w.first + 1}` : `Line ${i + 1}, bars ${w.first + 1} to ${w.last + 1}`;
}
