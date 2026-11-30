/**
 * Which system the view should be showing while a bar plays (the owner's
 * report: on a chart of several systems the next bar was scrolled into view
 * only after it had started, and worst at the loop back to the top).
 *
 * The transport says which chart bar plays after the current one, the loop's
 * wrap included, and how many seconds are left before it, so the view can
 * reveal that bar's system a set time ahead: late enough that the drummer has
 * read the bar they are on, early enough to read the next before its beat 1.
 * The time is the drummer's to set (M3-117), in seconds rather than a share
 * of the bar, so it reads the same at 60 and at 160 beats per minute.
 */

/** Enough of a playhead frame to decide with, and enough of a bar box: only its vertical position. */
export interface FollowFrame { bar: number; next: number; left: number }
export interface SystemBox { y: number }

/**
 * The chart bar whose system belongs on screen for this frame: the next bar
 * once it is within `early` seconds and sits on another system, otherwise the
 * bar that is sounding. A next bar the layout does not know (an index past the
 * end) keeps the current one. An `early` longer than the bar turns the page as
 * the bar starts, since the next bar is only known once this one plays.
 */
export function systemToShow(f: FollowFrame, boxes: readonly SystemBox[], early: number): number {
  const here = boxes[f.bar], there = boxes[f.next];
  if (!here || !there || f.next === f.bar) return f.bar;
  return f.left <= early && there.y !== here.y ? f.next : f.bar;
}
