import { useEffect, useRef } from "react";

/**
 * A stepper button that moves by one on a tap and by five at a time while it
 * is held: the tempo buttons in the dock and in the editor. A tap is the
 * click; a hold is a pointer kept down past `delay`, after which the big step
 * repeats every `every` until the pointer lifts or leaves, and the click that
 * follows the release is swallowed so the hold does not end on an extra one.
 * Keyboard activation (Enter, Space) is a click with no pointer, so it steps
 * by one; the arrow keys with Shift are the keyboard's way to five.
 */
export const HOLD_DELAY_MS = 400;
export const HOLD_EVERY_MS = 200;
export const STEP_SMALL = 1;
export const STEP_BIG = 5;

export interface HoldStepHandlers {
  onClick(): void;
  onPointerDown(): void;
  onPointerUp(): void;
  onPointerLeave(): void;
  onPointerCancel(): void;
}

export function useHoldStep(step: (by: number) => void, sign: 1 | -1): HoldStepHandlers {
  const timer = useRef<number | null>(null);
  const held = useRef(false);
  const latest = useRef(step);
  latest.current = step;

  const stop = () => {
    if (timer.current === null) return;
    window.clearTimeout(timer.current);
    window.clearInterval(timer.current);
    timer.current = null;
  };
  const start = () => {
    held.current = false;
    stop();
    timer.current = window.setTimeout(() => {
      held.current = true;
      latest.current(sign * STEP_BIG);
      timer.current = window.setInterval(() => latest.current(sign * STEP_BIG), HOLD_EVERY_MS);
    }, HOLD_DELAY_MS);
  };
  useEffect(() => stop, []);

  return {
    onPointerDown: start,
    onPointerUp: stop,
    onPointerLeave: stop,
    onPointerCancel: stop,
    onClick: () => {
      if (held.current) { held.current = false; return; }
      latest.current(sign * STEP_SMALL);
    },
  };
}
