import { describe, expect, it } from "vitest";
import { CHART_HOME_LINE, chartHome } from "./chartHome";
import { UNAVAILABLE, type AccountState } from "../sync/useAccount";
import { OUTBOX_KEY } from "../sync/engine";
import type { StorageLike } from "../settings";
import { newChartDocument } from "../myCharts";

function fakeStorage(initial: Record<string, string> = {}): StorageLike {
  const data = { ...initial };
  return { getItem: (k) => (k in data ? data[k]! : null), setItem: (k, v) => { data[k] = v; }, removeItem: (k) => { delete data[k]; } };
}
const signedIn: AccountState = { ...UNAVAILABLE, status: "signed_in", user: { id: "u1", email: "t@example.com" } as AccountState["user"], sync: "idle", chartSync: true };
const record = { id: "c1", title: "Lesson beat", chart: newChartDocument("c1", "Lesson beat"), rightsSource: "original", updatedAt: 1000, deletedAt: null };

describe("where a chart lives", () => {
  it("is on this device only when signed out, on a build without sign-in, or with chart sync off", () => {
    expect(chartHome(fakeStorage(), UNAVAILABLE, "c1")).toBe("device");
    expect(chartHome(fakeStorage(), { ...UNAVAILABLE, status: "signed_out" }, "c1")).toBe("device");
    expect(chartHome(fakeStorage(), { ...signedIn, chartSync: false }, "c1")).toBe("device");
    expect(chartHome(fakeStorage(), { ...signedIn, chartSync: undefined }, "c1")).toBe("device");
  });

  it("is saving while the chart's write sits in the queue for this user, and in the account once it has gone", () => {
    const queued = fakeStorage({ [OUTBOX_KEY]: JSON.stringify({ entries: [{ type: "chartDoc", userId: "u1", record }], cursors: {}, chartCursors: {} }) });
    expect(chartHome(queued, signedIn, "c1")).toBe("waiting");
    expect(chartHome(queued, signedIn, "c2")).toBe("account");
    const other = fakeStorage({ [OUTBOX_KEY]: JSON.stringify({ entries: [{ type: "chartDoc", userId: "u2", record }], cursors: {}, chartCursors: {} }) });
    expect(chartHome(other, signedIn, "c1")).toBe("account");
    expect(chartHome(fakeStorage(), signedIn, "c1")).toBe("account");
  });

  it("says each state in the words a teacher needs", () => {
    expect(CHART_HOME_LINE).toEqual({ device: "On this device only", waiting: "Saving to your account", account: "In your account" });
  });
});
