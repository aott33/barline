import { safeStorage, type StorageLike } from "./settings";
import { hasStoredSession } from "./sync/supabaseBackend";

/**
 * Whether this device has used Bar Line before. The landing page shows at
 * `#/` only to a first-time visitor: no `barline.*` key in storage (every
 * store the app writes uses that prefix) and no stored session. Both checks
 * read localStorage and nothing else, so first paint never loads the
 * Supabase client.
 */
export const KEY_PREFIX = "barline.";

/** localStorage can list its keys; the StorageLike the stores use cannot, so the extra methods are optional. */
type Listable = StorageLike & { length?: number; key?(index: number): string | null };

/** Whether any key with the app's prefix is stored. Storage that cannot list keys counts as empty. */
export function hasBarlineKey(storage: StorageLike | null | undefined): boolean {
  const s = storage as Listable | null | undefined;
  if (!s || typeof s.key !== "function" || typeof s.length !== "number") return false;
  try {
    for (let i = 0; i < s.length; i++) {
      const k = s.key(i);
      if (k !== null && k.startsWith(KEY_PREFIX)) return true;
    }
  } catch {
    return false;
  }
  return false;
}

/** True for a device with no sign-in and no app data: the landing page's audience. */
export function isFirstVisit(storage: StorageLike | null | undefined = safeStorage()): boolean {
  return !hasStoredSession(storage) && !hasBarlineKey(storage);
}
