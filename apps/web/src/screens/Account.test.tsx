// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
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

import { SIGNIN_NOTICE_KEY } from "../sync/auth";
import { Account, relativeTime, syncLine } from "./Account";

const base: AccountState = { status: "signed_out", user: null, email: "", error: null, sync: "off", lastSyncedAt: null };
const snapshot = { preferences: null, lastChart: null, chartSettings: [], favourites: [], practiceDays: [], practiceCursor: null };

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
    deleteAccount: vi.fn(async () => true),
    downloadData: vi.fn(async () => snapshot),
    syncNow: vi.fn(async () => {}),
  };
});
afterEach(() => {
  cleanup();
  sessionStorage.clear();
});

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
    expect(screen.getByRole("link", { name: /Library/ }).getAttribute("href")).toBe("#/");
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByText("Account and privacy")).toBeNull();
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
    expect(screen.getByText(/No analytics, no tracking, nothing shared\./)).toBeTruthy();
    expect(screen.getByText(/practice days \(how many passes you played on a chart each day/)).toBeTruthy();
    expect(screen.getByText("A JSON file with your preferences, last chart, chart settings, favourites and practice days.")).toBeTruthy();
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
