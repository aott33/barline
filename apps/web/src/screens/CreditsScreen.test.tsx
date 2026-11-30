// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import type { AccountState } from "../sync/useAccount";

vi.mock("../sync/useAccount", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../sync/useAccount")>()),
  useAccount: () => [{ status: "signed_out", user: null, email: "", codeSentAt: null, error: null, sync: "off", lastSyncedAt: null, handover: null } as AccountState, {}] as const,
}));

import { CHANGES_LINE, CreditsScreen } from "./CreditsScreen";
import { KIT } from "../playback/sampleKit";

afterEach(cleanup);

describe("Credits", () => {
  it("names the library, its maker and the licence, from the kit's own manifest, with links to both", () => {
    render(<CreditsScreen />);
    expect(screen.getByRole("heading", { level: 1, name: "Whose sounds these are" })).toBeTruthy();
    expect(screen.getByText(`${KIT.credit.name}, by ${KIT.credit.by}`)).toBeTruthy();
    expect(screen.getByRole("link", { name: KIT.credit.name }).getAttribute("href")).toBe(KIT.credit.source);
    expect(screen.getByRole("link", { name: KIT.credit.licence }).getAttribute("href")).toBe(KIT.credit.licenceUrl);
    // CC BY asks that changes are said: they are, in one line.
    expect(screen.getByText(CHANGES_LINE)).toBeTruthy();
    expect(document.title).toBe("Credits · Bar Line");
  });

  it("says which sounds are not from the library, so the credit claims exactly what it should", () => {
    render(<CreditsScreen />);
    const rest = screen.getByText("The rest").parentElement!;
    expect(rest.textContent).toContain("cowbell, tambourine, clap");
    expect(rest.textContent).toContain("still the synthesised placeholder");
  });

  it("has no em dash and no personal name", () => {
    const { container } = render(<CreditsScreen />);
    expect(container.textContent).not.toContain("—");
    expect(container.textContent).not.toMatch(/kinwie/i);
  });
});
