/**
 * Which system the view should be showing while a bar plays (the owner's
 * report: on a chart of several systems the next bar was scrolled into view
 * only after it had started, and worst at the loop back to the top).
 *
 * The transport says which chart bar plays after the current one, the loop's
 * wrap included, so the view can reveal that bar's system while the current
 * bar is still sounding: late enough that the drummer has read the bar they
 * are on, early enough to read the next before its beat 1.
 */

/** How far through a bar the view turns to the system that plays next. */
export const REVEAL_AT = 0.7;

/** Enough of a playhead frame to decide with, and enough of a bar box: only its vertical position. */
export interface FollowFrame { bar: number; frac: number; next: number }
export interface SystemBox { y: number }

/**
 * The chart bar whose system belongs on screen for this frame: the next bar
 * once the playhead is past `REVEAL_AT` and that bar sits on another system,
 * otherwise the bar that is sounding. A next bar the layout does not know
 * (an index past the end) keeps the current one.
 */
export function systemToShow(f: FollowFrame, boxes: readonly SystemBox[]): number {
  const here = boxes[f.bar], there = boxes[f.next];
  if (!here || !there || f.next === f.bar) return f.bar;
  return f.frac >= REVEAL_AT && there.y !== here.y ? f.next : f.bar;
}
