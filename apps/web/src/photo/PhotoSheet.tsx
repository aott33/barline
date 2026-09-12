import { useRef, useState, type ChangeEvent } from "react";
import type { Chart } from "@barline/chart-schema";
import { newChartId } from "../myCharts";
import { editHref, navigate } from "../route";
import type { PhotoMediaType } from "../sync/backend";
import type { ReadSheetResult } from "../sync/useAccount";
import { holdDraft } from "./draft";
import { DRAFT_REFUSED, checkDraft } from "./reading";
import { prepareUpload, type Decode } from "./resize";

/**
 * Photo a sheet (M3-121.4): the control beside New chart, for the one
 * account the API lists while photo import is tested. It opens the phone's
 * camera, scales the photo on the device, sends it, and opens the draft in
 * the editor once the two validators and the editor's own check have passed.
 * Nothing is kept until the teacher taps Save there.
 *
 * Loaded lazily by the library, only when the account may use it, so every
 * other account's bundle carries no word of it and renders no control.
 */

/** The waiting line, in place of the library's note while the reader works. */
export const READING_LINE = "Reading your sheet. This takes a few seconds.";
/** A file the phone could not decode as a picture. */
export const NOT_A_PICTURE = "That file could not be opened as a photo. Try another.";
/** The reader's answer was a chart, but the API's validator could not be asked to confirm it. */
export const NOT_CONFIRMED = "The chart could not be checked with the server. Try again in a moment.";

export interface PhotoSheetProps {
  readSheet(image: string, mediaType: PhotoMediaType): Promise<ReadSheetResult>;
  checkChart(chart: Chart): Promise<boolean | null>;
  /** The library's note line: the waiting line, then a refusal, or null when the editor opens. */
  onNote(line: string | null): void;
  /** For tests: the picture decoder, since jsdom has no canvas. */
  decode?: Decode;
  makeId?: () => string;
}

export function PhotoSheet({ readSheet, checkChart, onNote, decode, makeId = newChartId }: PhotoSheetProps) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  const onFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setBusy(true);
    onNote(READING_LINE);
    try {
      let upload;
      try {
        upload = await prepareUpload(file, decode);
      } catch {
        onNote(NOT_A_PICTURE);
        return;
      }
      const read = await readSheet(upload.image, upload.mediaType);
      if (!read.ok) {
        onNote(read.line);
        return;
      }
      // This side's two checks: the record validator (the TypeScript rules) and the editor's own subset.
      const id = makeId();
      const draft = checkDraft(read.reading, id, Date.now());
      if (!draft.ok) {
        onNote(draft.line);
        return;
      }
      // The API's validator on the same chart: the second of the two validators, before anything is shown.
      const confirmed = await checkChart(draft.record.chart);
      if (confirmed === null) {
        onNote(NOT_CONFIRMED);
        return;
      }
      if (!confirmed) {
        onNote(DRAFT_REFUSED);
        return;
      }
      holdDraft(draft.record);
      onNote(null);
      navigate(editHref(id));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <input ref={input} type="file" accept="image/*" capture="environment" hidden onChange={(e) => void onFile(e)} aria-label="Photo of a sheet" />
      <button type="button" className="btn library__photo" disabled={busy} onClick={() => input.current?.click()}>
        <CameraIcon />
        <span>Photo a sheet</span>
      </button>
    </>
  );
}

const CameraIcon = () => (
  <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z" />
    <circle cx="12" cy="13" r="3.5" />
  </svg>
);
