// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import type { AccountState } from "../sync/useAccount";

const fake = vi.hoisted(() => ({ state: null as unknown as AccountState }));
vi.mock("../sync/useAccount", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../sync/useAccount")>()),
  useAccount: () => [fake.state, {}] as const,
}));

import { Library } from "./Library";

const base: AccountState = { status: "signed_out", user: null, email: "", error: null, sync: "off", lastSyncedAt: null };

beforeEach(() => { fake.state = base; });
afterEach(cleanup);

describe("Library account entry point", () => {
  it("is absent on a build without sign-in", () => {
    fake.state = { ...base, status: "unavailable" };
    render(<Library charts={[]} />);
    expect(screen.queryByRole("link", { name: /Account/ })).toBeNull();
    expect(screen.getByRole("heading", { name: "Barline" })).toBeTruthy();
  });

  it("links to the account screen when signed out, with no sync mark", () => {
    render(<Library charts={[]} />);
    const link = screen.getByRole("link", { name: "Account" });
    expect(link.getAttribute("href")).toBe("#/account");
    expect(link.textContent).toBe("");
  });

  it("carries the sync mark when signed in", () => {
    fake.state = { ...base, status: "signed_in", user: { id: "u1", email: "drummer@example.com" }, sync: "idle", lastSyncedAt: Date.now() };
    const { unmount } = render(<Library charts={[]} />);
    expect(screen.getByRole("link", { name: "Account, synced" }).textContent).toBe("Synced");
    unmount();
    fake.state = { ...fake.state, sync: "offline" };
    render(<Library charts={[]} />);
    expect(screen.getByRole("link", { name: "Account, not synced" }).textContent).toBe("Not synced");
  });
});
