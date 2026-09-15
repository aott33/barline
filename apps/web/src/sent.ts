import { useEffect, useState } from "react";
import { safeStorage, type StorageLike } from "./settings";

/**
 * What you sent, and when (M3-128): the moment Send was used for a chart of
 * your own, on this device only. The link is built on the device, so the
 * device knows when it built one; that is the whole mechanism. It needs no
 * endpoint, no table and no knowledge of the recipient, which is also why it
 * can never claim delivery: "Sent" means you sent it, not that it arrived.
 *
 * The coach's rulings: one date per chart, never a log; written only on a
 * real result (the link copied, the share sheet resolved, or the link shown
 * on screen), never on the sheet merely opening, because "Sent" when nothing
 * left the phone makes the teacher argue with the student instead of
 * resending; the date is absolute, since a teacher answering "I never got
 * it" wants a date to quote back, with the time only when it was today; a
 * chart never sent says nothing, since "not sent yet" nags a chart written
 * for the teacher's own practice; and the date is left alone when the chart
 * is edited after, since clearing it loses the one fact the teacher had.
 *
 * Device only, like the timer: never in the outbox, never an account record.
 */

export const SENT_KEY = "barline.sent.v1";

type Clock = () => number;
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0;

const listeners = new Set<() => void>();
const notify = () => { for (const l of listeners) { try { l(); } catch { /* a listener's error is its own */ } } };

/** Subscribe to a send being recorded on this device. Returns the unsubscribe function. */
export function subscribeSent(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** Every chart sent from this device, by id, with the moment: checked field by field, anything malformed left out. */
export function readSent(storage: StorageLike | null | undefined): Record<string, number> {
  if (!storage) return {};
  try {
    const raw = storage.getItem(SENT_KEY);
    if (!raw) return {};
    const v: unknown = JSON.parse(raw);
    if (!v || typeof v !== "object" || Array.isArray(v)) return {};
    const out: Record<string, number> = {};
    for (const [id, at] of Object.entries(v as Record<string, unknown>)) if (id && isNum(at)) out[id] = at;
    return out;
  } catch {
    return {};
  }
}

/** When this chart was last sent from this device, or null when it never was. */
export const sentAt = (storage: StorageLike | null | undefined, chartId: string): number | null => readSent(storage)[chartId] ?? null;

/** Records that the link for this chart left the device now. Nothing is kept for a chart that could not be written; the send itself still happened. */
export function markSent(storage: StorageLike | null | undefined, chartId: string, now: Clock = Date.now): void {
  if (!storage || !chartId) return;
  const all = readSent(storage);
  all[chartId] = now();
  try {
    storage.setItem(SENT_KEY, JSON.stringify(all));
  } catch {
    /* a full device: the link was still sent */
  }
  notify();
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** "3:40 pm" from a moment, in the device's own clock. */
function clockWords(at: number): string {
  const d = new Date(at);
  const h = d.getHours();
  const hour = h % 12 === 0 ? 12 : h % 12;
  return `${hour}:${String(d.getMinutes()).padStart(2, "0")} ${h < 12 ? "am" : "pm"}`;
}

const sameDay = (a: Date, b: Date) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

/**
 * The words for a send: "sent 12 September", the day as a date a teacher can
 * quote back, or "sent today, 3:40 pm" when it was today, the one case where
 * the teacher wants to know it went out an hour ago. The year only when it
 * is not this year. Lowercase, for the list's row; the chart screen capitalises.
 */
export function sentWords(at: number, now: number): string {
  const d = new Date(at), n = new Date(now);
  if (sameDay(d, n)) return `sent today, ${clockWords(at)}`;
  const day = `${d.getDate()} ${MONTHS[d.getMonth()]}`;
  return d.getFullYear() === n.getFullYear() ? `sent ${day}` : `sent ${day} ${d.getFullYear()}`;
}

/** The chart screen's line: the same words with a capital. */
export const sentLine = (at: number, now: number): string => { const w = sentWords(at, now); return w.charAt(0).toUpperCase() + w.slice(1); };

/** Every send on this device as a screen sees it, re-read whenever one is recorded. */
export function useSent(storage: StorageLike | null = safeStorage()): Record<string, number> {
  const [sent, setSent] = useState(() => readSent(storage));
  useEffect(() => {
    setSent(readSent(storage));
    return subscribeSent(() => setSent(readSent(storage)));
  }, [storage]);
  return sent;
}
