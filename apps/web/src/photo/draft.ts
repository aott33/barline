import type { PrivateChartRecord } from "../sync/backend";

/**
 * A draft read from a photo, held in memory until the teacher saves it
 * (M3-121.5). Nothing goes into `barline.charts.v1` until Save, so Back or
 * a reload before then leaves My charts exactly as it was, and a wrong
 * beat never reaches a student by being kept without anyone looking.
 *
 * The editor route reads its chart from the store; for an id that is not
 * there it asks here. One draft per id, taken off the shelf by the editor
 * when it opens, the way `takeCopied` hands a copied chart its one-time
 * flag. A page reload empties the shelf, which is the point.
 */

const drafts = new Map<string, PrivateChartRecord>();

/** Puts a draft on the shelf, which holds one: a second photo replaces the first, since one sheet is being read at a time. */
export function holdDraft(record: PrivateChartRecord): void {
  drafts.clear();
  drafts.set(record.id, record);
}

/** The draft with this id, still on the shelf; null when there is none. */
export function peekDraft(id: string): PrivateChartRecord | null {
  return drafts.get(id) ?? null;
}

/** Takes the draft off the shelf: the editor has it now, and a save writes it to the store like any chart. */
export function takeDraft(id: string): PrivateChartRecord | null {
  const record = drafts.get(id) ?? null;
  drafts.delete(id);
  return record;
}

/** For tests: an empty shelf. */
export function clearDrafts(): void {
  drafts.clear();
}
