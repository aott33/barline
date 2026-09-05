/**
 * Deterministic clock for transport tests: injectable `now`, `setInterval`
 * and `requestAnimationFrame` driven by `advance(seconds)`.
 */
export interface FakeClock {
  now(): number;
  setInterval(fn: () => void, ms: number): unknown;
  clearInterval(handle: unknown): void;
  requestAnimationFrame(fn: () => void): unknown;
  cancelAnimationFrame(handle: unknown): void;
  /** Move time forward in `step` increments, firing due intervals and one frame per step. */
  advance(seconds: number, step?: number): void;
}

export function fakeClock(start = 100): FakeClock {
  let t = start;
  let ids = 0;
  const intervals = new Map<number, { fn: () => void; period: number; next: number }>();
  let frames = new Map<number, () => void>();
  return {
    now: () => t,
    setInterval(fn, ms) { const id = ++ids; intervals.set(id, { fn, period: ms / 1000, next: t + ms / 1000 }); return id; },
    clearInterval(h) { intervals.delete(h as number); },
    requestAnimationFrame(fn) { const id = ++ids; frames.set(id, fn); return id; },
    cancelAnimationFrame(h) { frames.delete(h as number); },
    advance(seconds, step = 0.005) {
      const end = t + seconds;
      while (t < end - 1e-9) {
        t = Math.min(end, t + step);
        for (const iv of [...intervals.values()]) {
          while (iv.next <= t + 1e-9) { iv.fn(); iv.next += iv.period; }
        }
        const due = frames;
        frames = new Map();
        for (const fn of due.values()) fn();
      }
    },
  };
}
