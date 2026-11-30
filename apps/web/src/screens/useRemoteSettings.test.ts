// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, renderHook } from "@testing-library/react";
import { notifySettings } from "../settings";
import { useRemoteSettings } from "./useRemoteSettings";

afterEach(cleanup);

describe("useRemoteSettings", () => {
  it("re-reads a remote change to this chart at once when stopped, and global preferences at once either way", () => {
    const chart = vi.fn(), global = vi.fn();
    renderHook(() => useRemoteSettings("c1", false, chart, global));
    notifySettings({ kind: "chart", chartId: "c1", source: "remote" });
    expect(chart).toHaveBeenCalledTimes(1);
    notifySettings({ kind: "global", source: "remote" });
    expect(global).toHaveBeenCalledTimes(1);
    notifySettings({ kind: "chart", chartId: "other", source: "remote" }); // another chart
    notifySettings({ kind: "chart", chartId: "c1", source: "local" }); // the screen's own save
    notifySettings({ kind: "global", source: "local" });
    expect(chart).toHaveBeenCalledTimes(1);
    expect(global).toHaveBeenCalledTimes(1);
  });

  it("holds a remote change to this chart while playing and applies it once when playback stops", () => {
    const chart = vi.fn(), global = vi.fn();
    const { rerender } = renderHook(({ playing }) => useRemoteSettings("c1", playing, chart, global), { initialProps: { playing: true } });
    notifySettings({ kind: "chart", chartId: "c1", source: "remote" });
    notifySettings({ kind: "chart", chartId: "c1", source: "remote" });
    expect(chart).not.toHaveBeenCalled();
    notifySettings({ kind: "global", source: "remote" });
    expect(global).toHaveBeenCalledTimes(1); // guide level and last chart are not the running loop
    rerender({ playing: false });
    expect(chart).toHaveBeenCalledTimes(1);
    rerender({ playing: true });
    rerender({ playing: false });
    expect(chart).toHaveBeenCalledTimes(1); // nothing new arrived
  });

  it("stops listening when unmounted", () => {
    const chart = vi.fn(), global = vi.fn();
    const { unmount } = renderHook(() => useRemoteSettings("c1", false, chart, global));
    unmount();
    notifySettings({ kind: "chart", chartId: "c1", source: "remote" });
    notifySettings({ kind: "global", source: "remote" });
    expect(chart).not.toHaveBeenCalled();
    expect(global).not.toHaveBeenCalled();
  });
});
