/**
 * Undo and redo for the editor, as a plain value. The document is whatever
 * the editor holds (the grid and the chart's own fields); this module only
 * remembers where it has been.
 *
 * The stack is fifty deep, which is a long lesson's worth of taps and small
 * enough that a phone never notices it. Pushing a state clears the redo side,
 * as every editor does.
 */

/** How many steps back the editor remembers. */
export const HISTORY_DEPTH = 50;

export interface History<T> {
  present: T;
  past: T[];
  future: T[];
}

export const startHistory = <T>(present: T): History<T> => ({ present, past: [], future: [] });

/** Records a new state. The one before it goes on the past, and the redo side is dropped. */
export function push<T>(history: History<T>, present: T): History<T> {
  const past = [...history.past, history.present].slice(-HISTORY_DEPTH);
  return { present, past, future: [] };
}

export const canUndo = <T>(history: History<T>): boolean => history.past.length > 0;
export const canRedo = <T>(history: History<T>): boolean => history.future.length > 0;

export function undo<T>(history: History<T>): History<T> {
  const previous = history.past[history.past.length - 1];
  if (previous === undefined) return history;
  return { present: previous, past: history.past.slice(0, -1), future: [history.present, ...history.future].slice(0, HISTORY_DEPTH) };
}

export function redo<T>(history: History<T>): History<T> {
  const next = history.future[0];
  if (next === undefined) return history;
  return { present: next, past: [...history.past, history.present].slice(-HISTORY_DEPTH), future: history.future.slice(1) };
}
