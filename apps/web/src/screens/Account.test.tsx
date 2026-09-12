// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { AccountActions, AccountState } from "../sync/useAccount";

// The screen is tested against a fake controller: the state it shows and the actions it calls are the contract.
const fake = vi.hoisted(() => ({
  state: null as unknown as AccountState,
  actions: null as unknown as AccountActions,
}));
vi.mock("../sync/useAccount", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../sync/useAccount")>()),
  useAccount: () => [fake.state, fake.actions] as const,
}));

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { CHARTS } from "../charts";
import { DEVICE_KEY, isFavourite, loadGlobalSettings, readChartRecord, readPracticeDay, safeStorage, saveSettings, defaultSettings } from "../settings";
import { SIGNIN_NOTICE_KEY } from "../sync/auth";
import { Account, RESEND_COOLDOWN_MS, relativeTime, resendWait, syncLine } from "./Account";

const FIXTURE = readFileSync(join(__dirname, "../sync/__fixtures__/barline-data.json"), "utf8");
const TEACHER = "01J9YB2G7QZ4N8S5T1KX3M9VWE";

const base: AccountState = { status: "signed_out", user: null, email: "", codeSentAt: null, error: null, sync: "off", lastSyncedAt: null, handover: null };
const snapshot = { preferences: null, lastChart: null, chartSettings: [], favourites: [], practiceDays: [], practiceCursor: null, charts: [] };

function setState(patch: Partial<AccountState>) {
  fake.state = { ...base, ...patch };
}

beforeEach(() => {
  fake.state = base;
  fake.actions = {
    setEmail: vi.fn(),
    requestCode: vi.fn(async () => {}),
    verifyCode: vi.fn(async () => {}),
    cancelCode: vi.fn(),
    signOut: vi.fn(async () => {}),
    signOutAndClear: vi.fn(async () => {}),
    deleteAccount: vi.fn(async () => true),
    downloadData: vi.fn(async () => snapshot),
    syncNow: vi.fn(async () => {}),
    keepLocalData: vi.fn(async () => {}),
    startFresh: vi.fn(async () => {}),
    photoAccess: vi.fn(async () => false),
    entitlement: vi.fn(async () => undefined),
    readSheet: vi.fn(async () => ({ ok: false as const, line: "" })),
    checkChart: vi.fn(async () => null),
  };
});
afterEach(() => {
  cleanup();
  sessionStorage.clear();
  localStorage.clear();
});

/** Picks a file in the Import my data control, as a drummer would from the file picker. */
async function pickFile(text: string, name = "barline-data.json") {
  const input = screen.getByLabelText(/Import my data/) as HTMLInputElement;
  const file = new File([text], name, { type: "application/json" });
  await act(async () => { fireEvent.change(input, { target: { files: [file] } }); });
  await act(async () => {});
}

describe("relativeTime and syncLine", () => {
  const now = 1_700_000_000_000;
  it("says how long ago in plain words", () => {
    expect(relativeTime(now - 5_000, now)).toBe("just now");
    expect(relativeTime(now - 60_000, now)).toBe("a minute ago");
    expect(relativeTime(now - 5 * 60_000, now)).toBe("5 minutes ago");
    expect(relativeTime(now - 60 * 60_000, now)).toBe("an hour ago");
    expect(relativeTime(now - 3 * 3_600_000, now)).toBe("3 hours ago");
    expect(relativeTime(now - 24 * 3_600_000, now)).toBe("yesterday");
    expect(relativeTime(now - 72 * 3_600_000, now)).toBe("3 days ago");
    expect(relativeTime(now + 60_000, now)).toBe("just now");
  });
  it("turns the sync status into one line", () => {
    expect(syncLine("idle", now - 1_000, now)).toBe("Synced just now");
    expect(syncLine("idle", now - 10 * 60_000, now)).toBe("Synced 10 minutes ago");
    expect(syncLine("idle", null, now)).toBe("Not synced yet");
    expect(syncLine("syncing", null, now)).toBe("Syncing");
    expect(syncLine("offline", null, now)).toBe("Offline, will sync later");
    expect(syncLine("error", null, now)).toBe("Sync failed, retrying");
  });
});

describe("Account screen, unavailable", () => {
  it("shows one line and the way back, nothing else", () => {
    setState({ status: "unavailable" });
    render(<Account />);
    expect(screen.getByText(/Sign-in is not set up on this build/)).toBeTruthy();
    expect(screen.getByRole("link", { name: /Library/ }).getAttribute("href")).toBe("/");
    expect(screen.queryByRole("textbox")).toBeNull();
    // The app bar's Menu button is the only one; the screen itself offers nothing to press.
    expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual(["Menu"]);
    expect(screen.queryByText("Account and privacy")).toBeNull();
  });
});

describe("Account screen app bar", () => {
  it("leads with the way back to the library, in the bar every screen has", () => {
    setState({ status: "signed_out" });
    render(<Account />);
    const bar = document.querySelector<HTMLElement>(".appbar")!;
    expect(within(bar).getByRole("link", { name: "Library" }).getAttribute("href")).toBe("/");
    expect(within(bar).getByRole("button", { name: "Menu" })).toBeTruthy();
    expect(within(bar).queryByRole("heading")).toBeNull();
  });
});

describe("Account screen, signed out", () => {
  it("offers the email form and sends the code", () => {
    setState({ status: "signed_out", email: "drummer@example.com" });
    render(<Account />);
    expect(screen.getByRole("heading", { name: "Sign in" })).toBeTruthy();
    expect(screen.getByText("We email you a code to type in. No password.")).toBeTruthy();
    const email = screen.getByLabelText("Email") as HTMLInputElement;
    expect(email.type).toBe("email");
    expect(email.getAttribute("autocomplete")).toBe("email");
    expect(email.getAttribute("inputmode")).toBe("email");
    fireEvent.change(email, { target: { value: "other@example.com" } });
    expect(fake.actions.setEmail).toHaveBeenCalledWith("other@example.com");
    const send = screen.getByRole("button", { name: "Send code" });
    expect((send as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(send);
    expect(fake.actions.requestCode).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Account and privacy")).toBeTruthy();
  });

  it("keeps Send code disabled with no address, while sending, and shows the error line", () => {
    setState({ status: "signed_out", email: "" });
    const { unmount } = render(<Account />);
    expect((screen.getByRole("button", { name: "Send code" }) as HTMLButtonElement).disabled).toBe(true);
    unmount();
    setState({ status: "sending", email: "drummer@example.com", error: "That address did not work." });
    render(<Account />);
    expect((screen.getByRole("button", { name: "Sending" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByRole("alert").textContent).toBe("That address did not work.");
  });
});

describe("Account screen, code sent", () => {
  it("shows the address, takes six to ten digits and signs in", () => {
    setState({ status: "code_sent", email: "drummer@example.com" });
    render(<Account />);
    expect(screen.getByRole("heading", { name: "Check your email" })).toBeTruthy();
    expect(screen.getByText("drummer@example.com")).toBeTruthy();
    expect(screen.getByText(/The link in the email works too/)).toBeTruthy();
    const code = screen.getByLabelText("Code from the email") as HTMLInputElement;
    expect(code.getAttribute("inputmode")).toBe("numeric");
    expect(code.getAttribute("autocomplete")).toBe("one-time-code");
    expect(code.maxLength).toBe(10);
    const signIn = screen.getByRole("button", { name: "Sign in" }) as HTMLButtonElement;
    expect(signIn.disabled).toBe(true);
    fireEvent.change(code, { target: { value: "12345" } });
    expect(signIn.disabled).toBe(true);
    fireEvent.change(code, { target: { value: "12a3456" } });
    expect(code.value).toBe("123456");
    expect(signIn.disabled).toBe(false);
    fireEvent.change(code, { target: { value: "69059494" } });
    expect(signIn.disabled).toBe(false);
    fireEvent.change(code, { target: { value: "123456789012" } });
    expect(code.value).toBe("1234567890");
    fireEvent.change(code, { target: { value: "123456" } });
    fireEvent.click(signIn);
    expect(fake.actions.verifyCode).toHaveBeenCalledWith("123456");
  });

  it("goes back to the email form or sends the code again", () => {
    setState({ status: "code_sent", email: "drummer@example.com" });
    render(<Account />);
    fireEvent.click(screen.getByRole("button", { name: "Use a different email" }));
    expect(fake.actions.cancelCode).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Send again" }));
    expect(fake.actions.requestCode).toHaveBeenCalledTimes(1);
  });

  it("holds Send again for sixty seconds after a send, counting down in the label from the controller's stamp", () => {
    vi.useFakeTimers();
    try {
      const sentAt = Date.now();
      setState({ status: "code_sent", email: "drummer@example.com", codeSentAt: sentAt });
      const { rerender } = render(<Account />);
      const again = () => screen.getByRole("button", { name: /^Send again/ }) as HTMLButtonElement;
      expect(again().textContent).toBe("Send again (60)");
      expect(again().disabled).toBe(true);
      act(() => { vi.advanceTimersByTime(18_000); });
      expect(again().textContent).toBe("Send again (42)");
      expect(again().disabled).toBe(true);
      // A re-render with the same state does not restart the count: the stamp, not the render, is the clock.
      rerender(<Account />);
      expect(again().textContent).toBe("Send again (42)");
      act(() => { vi.advanceTimersByTime(42_000); });
      expect(again().textContent).toBe("Send again");
      expect(again().disabled).toBe(false);
      fireEvent.click(again());
      expect(fake.actions.requestCode).toHaveBeenCalledTimes(1);
      // The controller stamps the new send, and the count starts over from that stamp.
      setState({ status: "code_sent", email: "drummer@example.com", codeSentAt: Date.now() });
      rerender(<Account />);
      expect(again().textContent).toBe("Send again (60)");
      expect(again().disabled).toBe(true);
      // Use a different email is not held.
      expect((screen.getByRole("button", { name: "Use a different email" }) as HTMLButtonElement).disabled).toBe(false);
    } finally {
      vi.useRealTimers();
    }
    expect(RESEND_COOLDOWN_MS).toBe(60_000);
    expect(resendWait(null, 5)).toBe(0);
    expect(resendWait(1_000, 1_000)).toBe(60);
    expect(resendWait(1_000, 1_000 + 17_500)).toBe(43);
    expect(resendWait(1_000, 1_000 + 60_000)).toBe(0);
    expect(resendWait(1_000, 1_000 + 90_000)).toBe(0);
  });

  it("locks the form while the code is checked", () => {
    setState({ status: "verifying", email: "drummer@example.com" });
    render(<Account />);
    expect((screen.getByLabelText("Code from the email") as HTMLInputElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: "Checking" }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe("Account screen, signed in", () => {
  const user = { id: "u1", email: "drummer@example.com" };

  it("shows the email, the sync line and the actions", async () => {
    setState({ status: "signed_in", user, sync: "idle", lastSyncedAt: Date.now() - 2_000 });
    render(<Account />);
    expect(screen.getByRole("heading", { name: "Signed in" })).toBeTruthy();
    expect(screen.getByText("drummer@example.com")).toBeTruthy();
    expect(screen.getByRole("status").textContent).toBe("Synced just now");
    fireEvent.click(screen.getByRole("button", { name: "Sync now" }));
    expect(fake.actions.syncNow).toHaveBeenCalledTimes(1);
    // One thing at a time: Sign out waits until the sync call has settled.
    expect((screen.getByRole("button", { name: "Sign out" }) as HTMLButtonElement).disabled).toBe(true);
    await act(async () => {});
    expect((screen.getByRole("button", { name: "Sign out" }) as HTMLButtonElement).disabled).toBe(false);
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Sign out" })); });
    expect(fake.actions.signOut).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/Signing out keeps the loops and tempos saved on this device/)).toBeTruthy();
  });

  it("says writing is included for an account that pays, and leaves a free one exactly as it was", () => {
    const cardOf = (patch: Partial<AccountState>) => {
      setState({ status: "signed_in", user, sync: "idle", lastSyncedAt: null, ...patch });
      const { container, unmount } = render(<Account />);
      const html = container.innerHTML;
      unmount();
      cleanup();
      return html;
    };
    const unasked = cardOf({});
    expect(unasked).not.toContain("Writing is included in your account.");
    // A free account's card is the same markup as before the flag existed, not a card with the line hidden in it.
    expect(cardOf({ paid: false })).toBe(unasked);
    // An account that could not be asked is a free one's card too: nothing is claimed either way.
    expect(cardOf({ paid: undefined })).toBe(unasked);
    expect(cardOf({ paid: true })).toContain("Writing is included in your account.");
  });

  it("offers Sign out and clear this device for a shared kit, with one sentence saying what goes", async () => {
    setState({ status: "signed_in", user, sync: "idle" });
    render(<Account />);
    expect(screen.getByText("For a shared kit. Removes the loops, favourites and practice saved here.")).toBeTruthy();
    const clear = screen.getByRole("button", { name: "Sign out and clear this device" }) as HTMLButtonElement;
    expect(clear.disabled).toBe(false);
    fireEvent.click(clear);
    expect(fake.actions.signOutAndClear).toHaveBeenCalledTimes(1);
    expect(fake.actions.signOut).not.toHaveBeenCalled();
    expect((screen.getByRole("button", { name: "Clearing" }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: "Sign out" }) as HTMLButtonElement).disabled).toBe(true);
    await act(async () => {});
    expect(screen.getByRole("button", { name: "Sign out and clear this device" })).toBeTruthy();
  });

  it("words the other sync states plainly", () => {
    for (const [sync, text] of [["offline", "Offline, will sync later"], ["error", "Sync failed, retrying"], ["syncing", "Syncing"]] as const) {
      setState({ status: "signed_in", user, sync });
      const { unmount } = render(<Account />);
      expect(screen.getByRole("status").textContent).toBe(text);
      unmount();
    }
  });

  it("downloads the account data as barline-data.json", async () => {
    setState({ status: "signed_in", user, sync: "idle" });
    const createObjectURL = vi.fn(() => "blob:barline");
    const revokeObjectURL = vi.fn();
    Object.assign(URL, { createObjectURL, revokeObjectURL });
    const clicked: string[] = [];
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) { clicked.push(this.download); });
    render(<Account />);
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Download my data" })); });
    await waitFor(() => expect(clicked.length).toBe(1));
    expect(fake.actions.downloadData).toHaveBeenCalledTimes(1);
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(clicked).toEqual(["barline-data.json"]);
    click.mockRestore();
  });

  it("enables Delete account only once the word delete is typed, then confirms and shows the sign-in form", async () => {
    setState({ status: "signed_in", user, sync: "idle" });
    const { rerender } = render(<Account />);
    expect(screen.getByText(/deletes your account and everything synced with it/)).toBeTruthy();
    const del = screen.getByRole("button", { name: "Delete account" }) as HTMLButtonElement;
    const confirm = screen.getByLabelText("Type delete to confirm");
    expect(del.disabled).toBe(true);
    fireEvent.change(confirm, { target: { value: "delet" } });
    expect(del.disabled).toBe(true);
    fireEvent.change(confirm, { target: { value: "Delete" } });
    expect(del.disabled).toBe(false);
    await act(async () => { fireEvent.click(del); });
    expect(fake.actions.deleteAccount).toHaveBeenCalledTimes(1);
    // The controller reports signed out once the account is gone.
    setState({ status: "signed_out" });
    rerender(<Account />);
    expect(screen.getByText(/Your account is deleted. The settings on this device stay./)).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Sign in" })).toBeTruthy();
  });

  it("shows no deletion note when the deletion failed: the user stays signed in and reads the message", async () => {
    setState({ status: "signed_in", user, sync: "idle" });
    fake.actions.deleteAccount = vi.fn(async () => false);
    const { rerender } = render(<Account />);
    fireEvent.change(screen.getByLabelText("Type delete to confirm"), { target: { value: "delete" } });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Delete account" })); });
    expect(fake.actions.deleteAccount).toHaveBeenCalledTimes(1);
    setState({ status: "signed_in", user, sync: "idle", error: "The account could not be deleted. Check your connection and try again." });
    rerender(<Account />);
    expect(screen.queryByText(/Your account is deleted/)).toBeNull();
    expect(screen.getByRole("heading", { name: "Signed in" })).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toMatch(/could not be deleted/);
    // Signing out later is not a deletion either.
    setState({ status: "signed_out" });
    rerender(<Account />);
    expect(screen.queryByText(/Your account is deleted/)).toBeNull();
  });

  it("says what is stored in plain words", () => {
    setState({ status: "signed_in", user, sync: "idle" });
    render(<Account />);
    expect(screen.getByText(/No analytics, no tracking, no ads, nothing shared\./)).toBeTruthy();
    expect(screen.getByText(/Our email and hosting providers keep delivery and access logs for a short time\./)).toBeTruthy();
    expect(screen.getByText(/practice days \(how many passes you played on a chart each day/)).toBeTruthy();
    expect(screen.getByText(/^A JSON file with your preferences, last chart, chart settings, favourites, practice days and the charts you wrote\./)).toBeTruthy();
    expect(screen.getByText(/import that file on another device/)).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/practice sessions/);
    expect(screen.getByText(/The settings on this device stay/)).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/this phone/);
  });
});

describe("Account screen, moving between steps", () => {
  it("moves focus to the new heading when the form changes step and after sign-in", () => {
    setState({ status: "signed_out", email: "drummer@example.com" });
    const { rerender } = render(<Account />);
    expect(document.activeElement).toBe(document.body); // first paint takes nothing
    setState({ status: "sending", email: "drummer@example.com" });
    rerender(<Account />);
    expect(document.activeElement).toBe(document.body); // same step, still sending
    setState({ status: "code_sent", email: "drummer@example.com" });
    rerender(<Account />);
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Check your email" }));
    setState({ status: "signed_in", user: { id: "u1", email: "drummer@example.com" }, sync: "idle" });
    rerender(<Account />);
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Signed in" }));
    setState({ status: "signed_out" });
    rerender(<Account />);
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Sign in" }));
  });

  it("shows the note a failed sign-in link left behind, once", () => {
    sessionStorage.setItem(SIGNIN_NOTICE_KEY, "That link has expired. Ask for a new code.");
    setState({ status: "signed_out" });
    const { unmount } = render(<Account />);
    expect(screen.getByRole("status").textContent).toBe("That link has expired. Ask for a new code.");
    expect(sessionStorage.getItem(SIGNIN_NOTICE_KEY)).toBeNull();
    unmount();
    render(<Account />);
    expect(screen.queryByRole("status")).toBeNull();
  });
});

describe("Account screen, your data", () => {
  const user = { id: "u1", email: "drummer@example.com" };

  it("offers Download and Import signed out too, and the download is what the controller hands back", async () => {
    setState({ status: "signed_out" });
    const createObjectURL = vi.fn(() => "blob:barline");
    Object.assign(URL, { createObjectURL, revokeObjectURL: vi.fn() });
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    render(<Account charts={CHARTS} />);
    expect(screen.getByText(/saved on this device\./)).toBeTruthy();
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Download my data" })); });
    await waitFor(() => expect(createObjectURL).toHaveBeenCalledTimes(1));
    expect(fake.actions.downloadData).toHaveBeenCalledTimes(1);
    click.mockRestore();
    const input = screen.getByLabelText(/Import my data/) as HTMLInputElement;
    expect(input.type).toBe("file");
    expect(input.getAttribute("accept")).toBe("application/json,.json");
    expect(input.closest("label")?.classList.contains("btn")).toBe(true); // the label is the button-sized target
  });

  it("imports a data file into this device and says how many records were taken, signed out", async () => {
    setState({ status: "signed_out" });
    localStorage.setItem(DEVICE_KEY, JSON.stringify({ id: "device-here", keepAwake: true, playSide: "right", labels: {} }));
    render(<Account charts={CHARTS} />);
    await pickFile(FIXTURE);
    expect(screen.getByRole("status").textContent).toBe("Imported 9 records, 3 skipped.");
    const storage = safeStorage();
    expect(readChartRecord(storage, TEACHER)).toMatchObject({ bpm: 96, loop: { a: 1, b: 2 } });
    expect(readChartRecord(storage, "01J9YC0ECRASH0N1TW0BARPHR0")).toMatchObject({ loop: null, bpm: 72 }); // a loop past the chart's two bars is dropped, the record kept
    expect(loadGlobalSettings(storage)).toMatchObject({ guideLevel: 60, lastChartId: TEACHER });
    expect(isFavourite(storage, TEACHER)).toBe(true);
    expect(readPracticeDay(storage, TEACHER, "2026-09-01", "device-file")).toMatchObject({ passes: 5 });
    expect(readPracticeDay(storage, TEACHER, "2026-09-01", "device-here")).toMatchObject({ passes: 3 });
    // The same file again: nothing newer in it.
    await pickFile(FIXTURE);
    expect(screen.getByRole("status").textContent).toBe("Imported 0 records, 12 skipped.");
  });

  it("skips records older than what is here and counts one record in the singular", async () => {
    setState({ status: "signed_in", user, sync: "idle" });
    saveSettings(safeStorage(), TEACHER, { ...defaultSettings(80, false), bpm: 120 }, () => 9_000);
    render(<Account charts={CHARTS} />);
    await pickFile(JSON.stringify({ preferences: { guideLevel: 20, updatedAt: 1 }, lastChart: null, chartSettings: [{ chartId: TEACHER, loop: null, bpm: 60, countMode: "off", countIn: true, counts: false, barNumbers: true, updatedAt: 5_000 }], favourites: [], practiceDays: [] }));
    expect(screen.getByText("Imported 1 record, 1 skipped.")).toBeTruthy();
    expect(readChartRecord(safeStorage(), TEACHER)).toMatchObject({ bpm: 120 });
  });

  it("says when the file is not a Bar Line export: corrupt JSON, and JSON of another shape", async () => {
    setState({ status: "signed_out" });
    render(<Account charts={CHARTS} />);
    await pickFile("{ this is not json");
    expect(screen.getByRole("alert").textContent).toBe("That file is not a Bar Line export.");
    await pickFile(JSON.stringify({ id: "x", title: "A chart, not an export", bars: [] }), "chart.json");
    expect(screen.getByRole("alert").textContent).toBe("That file is not a Bar Line export.");
    expect(localStorage.length).toBe(0);
  });
});

describe("Account screen, shared device", () => {
  const user = { id: "u2", email: "second@example.com" };

  it("shows the question with both answers while a handover is pending, and holds Sync now", async () => {
    setState({ status: "signed_in", user, sync: "off", handover: { previousAccountId: "u1" } });
    render(<Account charts={CHARTS} />);
    expect(screen.getByText(/^This device was used by another account\. Keep the loops, tempos, favourites and practice saved here, or start fresh\?/)).toBeTruthy();
    expect(screen.getByText(/If this is not your data, choose Start fresh\./)).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/u1/); // the previous account is never named
    expect((screen.getByRole("button", { name: "Sync now" }) as HTMLButtonElement).disabled).toBe(true);
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Keep and upload" })); });
    expect(fake.actions.keepLocalData).toHaveBeenCalledTimes(1);
    expect(fake.actions.startFresh).not.toHaveBeenCalled();
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Start fresh" })); });
    expect(fake.actions.startFresh).toHaveBeenCalledTimes(1);
  });

  it("asks the same question, worded for a first account, when the device held data before anyone signed in", async () => {
    setState({ status: "signed_in", user, sync: "off", handover: { previousAccountId: null } });
    render(<Account charts={CHARTS} />);
    expect(screen.getByText(/^This device already has loops, tempos, favourites or practice saved from before you signed in\. Keep them and upload them, or start fresh\?/)).toBeTruthy();
    expect(screen.getByText(/If this is not your data, choose Start fresh\./)).toBeTruthy();
    expect(screen.queryByText(/used by another account/)).toBeNull();
    expect((screen.getByRole("button", { name: "Sync now" }) as HTMLButtonElement).disabled).toBe(true);
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Start fresh" })); });
    expect(fake.actions.startFresh).toHaveBeenCalledTimes(1);
  });

  it("shows no question once answered, or when the same account came back", () => {
    setState({ status: "signed_in", user, sync: "idle", handover: null });
    render(<Account charts={CHARTS} />);
    expect(screen.queryByText(/used by another account/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Keep and upload" })).toBeNull();
    expect((screen.getByRole("button", { name: "Sync now" }) as HTMLButtonElement).disabled).toBe(false);
  });
});
