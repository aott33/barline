// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { CHARTS } from "../charts";
import { DATA_FILE_NAME } from "../saveFile";
import { closeDownloadOffer, isDownloadOfferDone, logPracticeDay, recordPass } from "../settings";
import { KEEP_COPY_BODY, KEEP_COPY_BUTTON, KEEP_COPY_DAYS, KEEP_COPY_NOT_NOW, KEEP_COPY_TITLE, KeepCopyCard, keepCopyDue, practiceDaysHere } from "./KeepCopyCard";

const DAY = 24 * 3600_000;
/** Noon on 1 September 2026 in the device's own clock, so every day added is a distinct local day. */
const T0 = new Date(2026, 8, 1, 12, 0, 0).getTime();
const first = CHARTS[0]!.id;
const second = CHARTS[1]!.id;

/** `n` distinct days of practice on this device, spread over two charts, the way a first week looks. */
function practiceFor(n: number) {
  for (let i = 0; i < n; i++) {
    const at = T0 + i * DAY;
    if (i % 2) recordPass(localStorage, second, { seconds: 6, bpm: 80, at }, () => at);
    else logPracticeDay(localStorage, first, at, () => at);
  }
}

const card = () => screen.queryByRole("complementary", { name: KEEP_COPY_TITLE });

beforeEach(() => { localStorage.clear(); });
afterEach(cleanup);

describe("when the offer to keep a copy is due", () => {
  it("counts distinct days on this device across every chart, a pass or a day logged by hand alike", () => {
    expect(practiceDaysHere(localStorage)).toBe(0);
    practiceFor(3);
    expect(practiceDaysHere(localStorage)).toBe(3);
    // A second chart on a day already counted is the same day.
    recordPass(localStorage, first, { seconds: 6, bpm: 80, at: T0 + DAY }, () => T0 + DAY);
    expect(practiceDaysHere(localStorage)).toBe(3);
    expect(practiceDaysHere(null)).toBe(0);
  });

  it("is due after a first week of practice, signed out, and never before, signed in, or once it was answered", () => {
    expect(KEEP_COPY_DAYS).toBe(5);
    practiceFor(KEEP_COPY_DAYS - 1);
    expect(keepCopyDue(localStorage, false)).toBe(false);
    practiceFor(KEEP_COPY_DAYS);
    expect(keepCopyDue(localStorage, false)).toBe(true);
    // Signed in, the account holds it: the offer would contradict the account screen's own words.
    expect(keepCopyDue(localStorage, true)).toBe(false);
    expect(keepCopyDue(null, false)).toBe(false);
    closeDownloadOffer(localStorage);
    expect(keepCopyDue(localStorage, false)).toBe(false);
  });
});

describe("the card", () => {
  it("says what is at risk and why in the coach's words, without a word about accounts, paying or a backup that keeps itself", () => {
    practiceFor(KEEP_COPY_DAYS);
    render(<KeepCopyCard storage={localStorage} signedIn={false} />);
    expect(card()!.textContent).toContain(KEEP_COPY_BODY);
    expect(KEEP_COPY_BODY).not.toMatch(/account|sign in|pay|sync|backup|back up|up to date/i);
    expect(KEEP_COPY_BODY).toContain("as it is today");
    expect(screen.getByRole("button", { name: KEEP_COPY_BUTTON })).toBeTruthy();
    expect(screen.getByRole("button", { name: KEEP_COPY_NOT_NOW })).toBeTruthy();
  });

  it("is not there before the first week, nor signed in", () => {
    practiceFor(2);
    const { unmount } = render(<KeepCopyCard storage={localStorage} signedIn={false} />);
    expect(card()).toBeNull();
    unmount();
    practiceFor(KEEP_COPY_DAYS);
    render(<KeepCopyCard storage={localStorage} signedIn />);
    expect(card()).toBeNull();
  });

  it("downloads the device's records as the same file Download my data makes, then never comes back", () => {
    practiceFor(KEEP_COPY_DAYS);
    const createObjectURL = vi.fn((_blob: Blob) => "blob:copy");
    const revokeObjectURL = vi.fn();
    Object.assign(URL, { createObjectURL, revokeObjectURL });
    const clicked: HTMLAnchorElement[] = [];
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) { clicked.push(this); });
    try {
      const { unmount } = render(<KeepCopyCard storage={localStorage} signedIn={false} />);
      fireEvent.click(screen.getByRole("button", { name: KEEP_COPY_BUTTON }));
      expect(createObjectURL).toHaveBeenCalledTimes(1);
      expect(clicked[0]!.download).toBe(DATA_FILE_NAME);
      // The file is what this device holds: the practice days just recorded are in it.
      const blob = createObjectURL.mock.calls[0]![0];
      expect(blob.type).toBe("application/json");
      expect(card()).toBeNull();
      expect(isDownloadOfferDone(localStorage)).toBe(true);
      unmount();
      render(<KeepCopyCard storage={localStorage} signedIn={false} />);
      expect(card()).toBeNull();
    } finally {
      click.mockRestore();
    }
  });

  it("goes for good on Not now, with nothing downloaded", () => {
    practiceFor(KEEP_COPY_DAYS);
    const { unmount } = render(<KeepCopyCard storage={localStorage} signedIn={false} />);
    fireEvent.click(screen.getByRole("button", { name: KEEP_COPY_NOT_NOW }));
    expect(card()).toBeNull();
    expect(isDownloadOfferDone(localStorage)).toBe(true);
    unmount();
    render(<KeepCopyCard storage={localStorage} signedIn={false} />);
    expect(card()).toBeNull();
  });
});
