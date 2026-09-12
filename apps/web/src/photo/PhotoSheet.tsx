import { useRef, useState, type ChangeEvent } from "react";
import type { Chart } from "@barline/chart-schema";
import { newChartId } from "../myCharts";
import { editHref, navigate } from "../route";
import type { PhotoMediaType } from "../sync/backend";
import type { ReadSheetResult } from "../sync/useAccount";
import { holdDraft } from "./draft";
import { READING_LINE } from "./lines";
import { DRAFT_REFUSED, checkDraft } from "./reading";
import { prepareUpload, type Decode } from "./resize";

/**
 * Photo a sheet (M3-121.4): one of the two ways New chart offers, for the one
 * account the API lists while photo import is tested. It asks the phone for
 * a photo, taken now or already in its library, scales it on the device, sends it, and opens the draft in
 * the editor once the two validators and the editor's own check have passed.
 * Nothing is kept until the teacher taps Save there.
 *
 * Loaded lazily by the library, only when the account may use it, so every
 * other account's bundle carries no word of it and renders no control.
 */

/** The waiting line, in place of the library's note while the reader works. Re-exported so callers keep one import. */
export { READING_LINE } from "./lines";
/** A file the phone could not decode as a picture. */
export const NOT_A_PICTURE = "That file could not be opened as a photo. Try another.";
/** The reader's answer was a chart, but it could not be confirmed. */
export const NOT_CONFIRMED = "Bar Line could not check that sheet just now. Try again in a moment.";
/** A file far too big to be a photograph of one sheet, refused before the device decodes it. */
export const TOO_BIG = "That file is too big for one sheet. Photograph the sheet on its own and try again.";
/** The most a picked file may weigh before it is refused unread: a phone's photograph of a sheet is a few megabytes. */
export const MAX_FILE_BYTES = 25 * 1024 * 1024;

export interface PhotoSheetProps {
  readSheet(image: string, mediaType: PhotoMediaType): Promise<ReadSheetResult>;
  checkChart(chart: Chart): Promise<boolean | null>;
  /** The library's note line: the waiting line, then a refusal, or null when the editor opens. */
  onNote(line: string | null): void;
  /** True while the reader works, so the page can show that it is still going rather than a line that looks stuck. */
  onBusy?(busy: boolean): void;
  /** For tests: the picture decoder, since jsdom has no canvas. */
  decode?: Decode;
  makeId?: () => string;
  /** How the control is drawn where it sits: a button in a row, or a full-width choice in a sheet. */
  className?: string;
  /** Whether to offer the camera as its own way in. Defaults to whether this device has one worth offering. */
  camera?: boolean;
}

export function PhotoSheet({ readSheet, checkChart, onNote, onBusy, decode, makeId = newChartId, className = "btn library__photo", camera = deviceHasCamera() }: PhotoSheetProps) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  const onFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (file.size > MAX_FILE_BYTES) {
      onNote(TOO_BIG);
      return;
    }
    setBusy(true);
    onBusy?.(true);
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
    } catch {
      // Neither call is meant to throw. If one does, the teacher gets a sentence rather than a line
      // that says it is still reading while nothing is.
      onNote(NOT_CONFIRMED);
    } finally {
      setBusy(false);
      onBusy?.(false);
    }
  };

  /**
   * One input, asked for two different things. `capture` is set just before the
   * picker opens and cleared just before it does not, because the attribute is
   * a demand rather than a preference: with it a phone goes straight to the
   * camera and never offers the library, and without it a phone can go straight
   * to the library and never offer the camera. Neither default is the choice a
   * drummer has, so the choice is made here and the phone is told plainly.
   */
  const pick = (withCamera: boolean) => {
    const el = input.current;
    if (!el) return;
    if (withCamera) el.setAttribute("capture", "environment");
    else el.removeAttribute("capture");
    el.click();
  };

  return (
    <>
      <input ref={input} type="file" accept="image/*" hidden onChange={(e) => void onFile(e)} aria-label="Photo a sheet" />
      {camera && (
        <button type="button" className={className} disabled={busy} onClick={() => pick(true)}>
          <CameraIcon />
          <span>Take a photo</span>
        </button>
      )}
      <button type="button" className={className} disabled={busy} onClick={() => pick(false)}>
        <PictureIcon />
        <span>{camera ? "Choose a photo" : "Photo a sheet"}</span>
      </button>
    </>
  );
}

/**
 * Whether this device's camera is worth offering. A coarse pointer is a phone or
 * a tablet, which is where `capture` does anything at all; on a laptop the
 * attribute is ignored, so a Take a photo row there would open the same file
 * dialog as the other one and be a lie about the choice.
 */
export const deviceHasCamera = (): boolean =>
  typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;

const PictureIcon = () => (
  <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <rect x="3" y="5" width="18" height="14" rx="2" />
    <circle cx="8.5" cy="10" r="1.5" />
    <path d="M21 16l-5-5-5 5-2-2-4 4" />
  </svg>
);

const CameraIcon = () => (
  <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z" />
    <circle cx="12" cy="13" r="3.5" />
  </svg>
);
