import type { SyncStatus } from "../sync/useAccount";

/** How long ago something happened, in plain words. */
export function relativeTime(then: number, now: number): string {
  const s = Math.max(0, Math.round((now - then) / 1000));
  if (s < 60) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return m === 1 ? "a minute ago" : `${m} minutes ago`;
  const h = Math.round(m / 60);
  if (h < 24) return h === 1 ? "an hour ago" : `${h} hours ago`;
  const d = Math.round(h / 24);
  return d === 1 ? "yesterday" : `${d} days ago`;
}

/**
 * The one-line sync status shown under the email, on the account screen and
 * in the menu's account card. It lives beside the screens, not in the menu,
 * so both read the same words.
 */
export function syncLine(sync: SyncStatus, lastSyncedAt: number | null, now: number): string {
  switch (sync) {
    case "syncing": return "Syncing";
    case "offline": return "Offline, will sync later";
    case "error": return "Sync failed, retrying";
    case "idle": return lastSyncedAt === null ? "Not synced yet" : `Synced ${relativeTime(lastSyncedAt, now)}`;
    case "off": return "Not synced";
  }
}
