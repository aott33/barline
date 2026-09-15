import { useState } from "react";
import { DATA_FILE_NAME, saveJson } from "../saveFile";
import { closeDownloadOffer, emptyPracticeDay, isDownloadOfferDone, listPracticeDays, type StorageLike } from "../settings";
import { exportLocalData } from "../sync/dataFile";

/**
 * One offer to keep a copy (M3-22). A student practising signed out can lose
 * every loop, tempo, practice day and chart of their own to a browser
 * clearing its storage, and nothing warns them. So the library offers the
 * file once, on the coach's rulings: after five distinct practice days on
 * this device, counted across every chart, because by then at least one
 * tempo has moved, which is the first thing a student would miss; in the
 * slot the first-run card used, where the drummer lands between things with
 * their hands free; signed out only, since signed in the account holds it;
 * and one button that downloads directly rather than sending them to find
 * it. A download or Not now closes it for good on this device. The words
 * name a fact about browsers, not a fault of the student, and ask once.
 *
 * Never a word about an account, paying or syncing, and never a claim the
 * file keeps itself up to date: it is what is here today.
 */
export const KEEP_COPY_DAYS = 5;
export const KEEP_COPY_TITLE = "Keep a copy";
export const KEEP_COPY_BODY = "Your practice, your charts and your settings live only in this browser, and a browser can clear them without asking. Download a file with all of it as it is today. Download my data and Import my data stay in the menu whenever you want them again.";
export const KEEP_COPY_BUTTON = "Download a copy";
export const KEEP_COPY_NOT_NOW = "Not now";

/** How many distinct days anything was practiced on this device, any chart, any kind: a pass, the timer, or a day logged by hand. */
export function practiceDaysHere(storage: StorageLike | null | undefined): number {
  return new Set(listPracticeDays(storage).filter((r) => !emptyPracticeDay(r)).map((r) => r.day)).size;
}

/** Whether the offer is due: signed out, never taken or dismissed here, and a first week of practice on record. */
export function keepCopyDue(storage: StorageLike | null | undefined, signedIn: boolean): boolean {
  if (signedIn || !storage || isDownloadOfferDone(storage)) return false;
  return practiceDaysHere(storage) >= KEEP_COPY_DAYS;
}

export function KeepCopyCard({ storage, signedIn }: { storage: StorageLike | null; signedIn: boolean }) {
  // Read once, on arrival: a practice day recorded while the library is open is seen on the next visit.
  const [due, setDue] = useState(() => keepCopyDue(storage, signedIn));
  if (!due || signedIn) return null;

  const close = () => { closeDownloadOffer(storage); setDue(false); };
  const download = () => {
    // The device's own records, in the same file Download my data makes, so Import my data puts it back.
    saveJson(exportLocalData(storage), DATA_FILE_NAME);
    close();
  };

  return (
    <aside className="library__first-run keep-copy" aria-labelledby="keep-copy-title">
      <h2 id="keep-copy-title" className="keep-copy__title">{KEEP_COPY_TITLE}</h2>
      <p>{KEEP_COPY_BODY}</p>
      <div className="library__first-actions">
        <button type="button" className="btn btn--primary" onClick={download}>{KEEP_COPY_BUTTON}</button>
        <button type="button" className="btn btn--quiet" onClick={close}>{KEEP_COPY_NOT_NOW}</button>
      </div>
    </aside>
  );
}
