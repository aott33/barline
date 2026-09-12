// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { Chart } from "@barline/chart-schema";
import { listMyChartRecords } from "../myCharts";
import type { ReadSheetResult } from "../sync/useAccount";
import { clearDrafts, peekDraft } from "./draft";
import { MAX_FILE_BYTES, NOT_A_PICTURE, NOT_CONFIRMED, PhotoSheet, READING_LINE, TOO_BIG, deviceHasCamera } from "./PhotoSheet";
import { DRAFT_REFUSED, type PhotoBar, type PhotoReading } from "./reading";
import type { Picture } from "./resize";

/**
 * The control and what happens between the tap and the editor: one waiting
 * line, then the editor or one plain sentence, and nothing in storage until
 * the teacher saves there.
 */

const ID = "66666666-0000-0000-0000-000000000006";
const KICKS = ["x...x...", "x...xx..", "xx..xx..", "x..xx...", "x.x.x.x.", "x..x.x.."];
const bars = (): PhotoBar[] => KICKS.map((kick, i) => ({ label: `Beat ${i + 1}`, resolution: "1/8", rows: { hihat: "xxxxxxxx", snare: "..x...x.", kick }, marks: [] }));
const reading = (): PhotoReading => ({ grid: { meter: { num: 4, den: 4 }, twoVoices: false, bars: bars() }, title: "Six beats", bpm: 80, uncertainBars: [4], costCents: 4 });

/** A decoder that answers a picture of a phone's size without a canvas. */
const decode = async (): Promise<Picture> => ({
  width: 3024,
  height: 4032,
  async toJpeg() { return new Blob([new Uint8Array([0xff, 0xd8, 0xff])], { type: "image/jpeg" }); },
  close() {},
});

interface Options {
  read?: ReadSheetResult;
  confirmed?: boolean | null;
  decodes?: boolean;
}

function setup({ read = { ok: true, reading: reading() }, confirmed = true, decodes = true }: Options = {}) {
  const notes: (string | null)[] = [];
  const busy: boolean[] = [];
  const readSheet = vi.fn(async () => read);
  const checkChart = vi.fn(async (_c: Chart) => confirmed);
  render(
    <PhotoSheet
      readSheet={readSheet}
      checkChart={checkChart}
      onNote={(line) => notes.push(line)}
      onBusy={(b) => busy.push(b)}
      decode={decodes ? decode : () => Promise.reject(new Error("not an image"))}
      makeId={() => ID}
    />,
  );
  return { notes, busy, readSheet, checkChart };
}

/** Picks a photo in the hidden file input, the way the camera hands one back. */
async function pick(name = "sheet.jpg") {
  const input = screen.getByLabelText("Photo a sheet") as HTMLInputElement;
  const file = new File([new Uint8Array([0xff, 0xd8])], name, { type: "image/jpeg" });
  Object.defineProperty(input, "files", { value: [file], configurable: true });
  await act(async () => { fireEvent.change(input); });
}

beforeEach(() => { localStorage.clear(); history.replaceState(null, "", "/"); clearDrafts(); });
afterEach(() => { cleanup(); clearDrafts(); });

describe("Photo a sheet", () => {
  it("offers the camera and the library as two ways where there is a camera", () => {
    render(<PhotoSheet readSheet={async () => ({ ok: false, line: "no" })} checkChart={async () => true} onNote={() => {}} camera />);
    const input = screen.getAllByLabelText("Photo a sheet").at(-1) as HTMLInputElement;
    const asked: (string | null)[] = [];
    input.click = () => asked.push(input.getAttribute("capture"));

    // Taking one demands the camera, which is the only way a phone offers it.
    fireEvent.click(screen.getAllByRole("button", { name: "Take a photo" }).at(-1)!);
    // Choosing one must not, or the phone goes straight to the camera and never shows the library.
    fireEvent.click(screen.getAllByRole("button", { name: "Choose a photo" }).at(-1)!);
    expect(asked).toEqual(["environment", null]);
  });

  it("is one control where a camera is not worth offering, since the attribute does nothing there", () => {
    render(<PhotoSheet readSheet={async () => ({ ok: false, line: "no" })} checkChart={async () => true} onNote={() => {}} camera={false} />);
    expect(screen.queryByRole("button", { name: "Take a photo" })).toBeNull();
    expect(screen.getAllByRole("button", { name: "Photo a sheet" }).length).toBeGreaterThan(0);
  });

  it("offers the camera on a touch device and not on a pointer one", () => {
    const coarse = (matches: boolean) => vi.stubGlobal("matchMedia", (q: string) => ({ matches: q.includes("coarse") && matches }));
    coarse(true);
    expect(deviceHasCamera()).toBe(true);
    coarse(false);
    expect(deviceHasCamera()).toBe(false);
    vi.unstubAllGlobals();
  });

  it("asks for a picture without forcing the camera, with nothing said until it is tapped", () => {
    const { notes } = setup();
    expect(screen.getByRole("button", { name: "Photo a sheet" })).toBeTruthy();
    const input = screen.getByLabelText("Photo a sheet") as HTMLInputElement;
    expect(input.getAttribute("accept")).toBe("image/*");
    // `capture` would send a phone straight past its own library, so a sheet photographed earlier
    // could never be chosen. Its absence is the feature.
    expect(input.getAttribute("capture")).toBeNull();
    expect(notes).toEqual([]);
  });

  it("says it is reading, then opens the draft in the editor with nothing in storage", async () => {
    const { notes, readSheet, checkChart } = setup();
    await pick();
    expect(notes[0]).toBe(READING_LINE);
    expect(notes.at(-1)).toBeNull();
    // The photo went as a JPEG the device scaled, and the chart went to the API's validator.
    expect(readSheet).toHaveBeenCalledWith("/9j/", "image/jpeg");
    expect(checkChart).toHaveBeenCalledTimes(1);
    expect(checkChart.mock.calls[0]![0].bars).toHaveLength(6);
    // The editor is open on the draft, which is on the shelf and not in My charts.
    expect(location.pathname).toBe(`/chart/${ID}/edit`);
    expect(peekDraft(ID)?.rightsSource).toBe("imported");
    expect(listMyChartRecords(localStorage)).toEqual([]);
  });

  it("shows the API's own sentence for a sheet it would not read, and keeps nothing", async () => {
    const { notes, checkChart } = setup({ read: { ok: false, line: "This sheet has triplets, which the editor cannot hold yet." } });
    await pick();
    expect(notes).toEqual([READING_LINE, "This sheet has triplets, which the editor cannot hold yet."]);
    expect(checkChart).not.toHaveBeenCalled();
    expect(location.pathname).toBe("/");
    expect(peekDraft(ID)).toBeNull();
  });

  it("says so when the file is not a picture, before anything is sent", async () => {
    const { notes, readSheet } = setup({ decodes: false });
    await pick("notes.txt");
    expect(notes).toEqual([READING_LINE, NOT_A_PICTURE]);
    expect(readSheet).not.toHaveBeenCalled();
  });

  it("does not open a draft the API's validator refused, or one it could not be asked about", async () => {
    const refused = setup({ confirmed: false });
    await pick();
    expect(refused.notes.at(-1)).toBe(DRAFT_REFUSED);
    expect(location.pathname).toBe("/");
    expect(peekDraft(ID)).toBeNull();
    cleanup();

    const unasked = setup({ confirmed: null });
    await pick();
    expect(unasked.notes.at(-1)).toBe(NOT_CONFIRMED);
    expect(peekDraft(ID)).toBeNull();
  });

  it("refuses a reading the editor could not open, in the editor's own words", async () => {
    const empty = { ...reading(), grid: { ...reading().grid, bars: [] } };
    const { notes } = setup({ read: { ok: true, reading: empty } });
    await pick();
    expect(notes.at(-1)).toContain("This chart uses notation the editor cannot edit yet");
    expect(peekDraft(ID)).toBeNull();
  });

  it("takes no second photo while one is being read, and frees the button afterwards", async () => {
    let release: (r: ReadSheetResult) => void = () => {};
    const readSheet = vi.fn(() => new Promise<ReadSheetResult>((resolve) => { release = resolve; }));
    render(<PhotoSheet readSheet={readSheet} checkChart={async () => true} onNote={() => {}} decode={decode} makeId={() => ID} />);
    const input = screen.getAllByLabelText("Photo a sheet").at(-1) as HTMLInputElement;
    Object.defineProperty(input, "files", { value: [new File([new Uint8Array([1])], "s.jpg", { type: "image/jpeg" })], configurable: true });
    await act(async () => { fireEvent.change(input); });
    expect((screen.getAllByRole("button", { name: "Photo a sheet" }).at(-1) as HTMLButtonElement).disabled).toBe(true);
    await act(async () => { release({ ok: false, line: "no" }); });
    expect((screen.getAllByRole("button", { name: "Photo a sheet" }).at(-1) as HTMLButtonElement).disabled).toBe(false);
    expect(readSheet).toHaveBeenCalledTimes(1);
  });

  it("refuses a file far too big to be one sheet before the device decodes it", async () => {
    const { notes, readSheet } = setup();
    const input = screen.getByLabelText("Photo a sheet") as HTMLInputElement;
    const huge = new File([new Uint8Array([1])], "video.jpg", { type: "image/jpeg" });
    Object.defineProperty(huge, "size", { value: MAX_FILE_BYTES + 1 });
    Object.defineProperty(input, "files", { value: [huge], configurable: true });
    await act(async () => { fireEvent.change(input); });
    expect(notes).toEqual([TOO_BIG]);
    expect(readSheet).not.toHaveBeenCalled();
  });

  it("says so rather than reading for ever when a call throws", async () => {
    const notes: (string | null)[] = [];
    render(<PhotoSheet readSheet={() => { throw new Error("boom"); }} checkChart={async () => true} onNote={(l) => notes.push(l)} decode={decode} makeId={() => ID} />);
    const input = screen.getAllByLabelText("Photo a sheet").at(-1) as HTMLInputElement;
    Object.defineProperty(input, "files", { value: [new File([new Uint8Array([1])], "s.jpg", { type: "image/jpeg" })], configurable: true });
    await act(async () => { fireEvent.change(input); });
    expect(notes).toEqual([READING_LINE, NOT_CONFIRMED]);
    expect((screen.getAllByRole("button", { name: "Photo a sheet" }).at(-1) as HTMLButtonElement).disabled).toBe(false);
  });

  it("says when it starts and stops working, so the page can show a wait that does not look stuck", async () => {
    const { busy } = setup();
    await pick();
    // On either side of the work, whichever way it went: a page that never hears the second one waits for ever.
    expect(busy).toEqual([true, false]);
  });

  it("says it has stopped even when the sheet was refused, and when a call throws", async () => {
    const refused = setup({ read: { ok: false, line: "no" } });
    await pick();
    expect(refused.busy).toEqual([true, false]);
    cleanup();

    const busy: boolean[] = [];
    render(<PhotoSheet readSheet={() => { throw new Error("boom"); }} checkChart={async () => true}
      onNote={() => {}} onBusy={(b) => busy.push(b)} decode={decode} makeId={() => ID} />);
    const input = screen.getAllByLabelText("Photo a sheet").at(-1) as HTMLInputElement;
    Object.defineProperty(input, "files", { value: [new File([new Uint8Array([1])], "s.jpg", { type: "image/jpeg" })], configurable: true });
    await act(async () => { fireEvent.change(input); });
    expect(busy).toEqual([true, false]);
  });

  it("does nothing when the picker is closed without a photo", async () => {
    const { notes, readSheet } = setup();
    const input = screen.getByLabelText("Photo a sheet") as HTMLInputElement;
    Object.defineProperty(input, "files", { value: [], configurable: true });
    await act(async () => { fireEvent.change(input); });
    expect(notes).toEqual([]);
    expect(readSheet).not.toHaveBeenCalled();
  });
});
