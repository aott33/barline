// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { REPORT_FAILED, REPORT_LEAD, REPORT_LIMITED, REPORT_OFFLINE, REPORT_SENT, REPORT_UNSET, ReportScreen } from "./ReportScreen";
import { buildReport, sendReport, type Report } from "../report";
import { noteError, noteScreen, resetDiagnostics } from "../diagnostics";

beforeEach(() => { resetDiagnostics(); Object.defineProperty(navigator, "onLine", { value: true, configurable: true }); });
afterEach(() => { cleanup(); vi.unstubAllEnvs(); });

const box = () => screen.getByRole("textbox", { name: "What happened?" });
const send = () => screen.getByRole("button", { name: "Send" });

describe("ReportScreen", () => {
  it("is one choice, one box and Send, and says where a report goes", () => {
    render(<ReportScreen send={vi.fn()} />);
    expect(screen.getByRole("heading", { level: 1, name: "Report a problem" })).toBeTruthy();
    expect(screen.getByText(REPORT_LEAD)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Something went wrong" }).getAttribute("aria-pressed")).toBe("true");
    expect(send().hasAttribute("disabled")).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "An idea" }));
    expect(screen.getByRole("textbox", { name: "What would you like?" })).toBeTruthy();
    expect(document.title).toBe("Report a problem · Barline");
  });

  it("sends the words with the facts the app knows, and says thank you", async () => {
    noteScreen("chart", "The money beat");
    noteError(new TypeError("boom"));
    const sent: Report[] = [];
    const sendFn = vi.fn(async (r: Report) => { sent.push(r); return "sent" as const; });
    render(<ReportScreen send={sendFn} />);
    fireEvent.change(box(), { target: { value: "  The count trails the snare.  " } });
    fireEvent.click(send());
    await waitFor(() => expect(screen.getByText(REPORT_SENT)).toBeTruthy());
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ kind: "bug", text: "The count trails the snare.", screen: "chart", chart: "The money beat", error: "TypeError: boom", website: "", display: "browser" });
    expect(sent[0]!.version).toMatch(/^\d+\.\d+\.\d+$/);
    expect(screen.getByRole("link", { name: "Back to the library" }).getAttribute("href")).toBe("#/");
  });

  it("says the other outcomes in one line each and keeps the words", async () => {
    for (const [result, line] of [["unset", REPORT_UNSET], ["limited", REPORT_LIMITED], ["failed", REPORT_FAILED]] as const) {
      const { unmount } = render(<ReportScreen send={vi.fn(async () => result)} />);
      fireEvent.change(box(), { target: { value: "Something is off" } });
      fireEvent.click(send());
      await waitFor(() => expect(screen.getByRole("alert").textContent).toBe(line));
      expect((box() as HTMLTextAreaElement).value).toBe("Something is off");
      unmount();
    }
  });

  it("waits while offline and says so", () => {
    Object.defineProperty(navigator, "onLine", { value: false, configurable: true });
    render(<ReportScreen send={vi.fn()} />);
    fireEvent.change(box(), { target: { value: "Something is off" } });
    expect(screen.getByText(REPORT_OFFLINE)).toBeTruthy();
    expect(send().hasAttribute("disabled")).toBe(true);
  });

  it("carries the hidden field a person never fills, out of the tab order", () => {
    render(<ReportScreen send={vi.fn()} />);
    const trap = document.querySelector<HTMLInputElement>("#report-website")!;
    expect(trap.tabIndex).toBe(-1);
    expect(trap.closest(".visually-hidden")).toBeTruthy();
    expect(buildReport("idea", "x", "http://spam").website).toBe("http://spam");
  });
});

describe("sendReport", () => {
  const report = buildReport("bug", "It broke");
  const fetchWith = (status: number) => vi.fn(async () => ({ status }));

  it("posts to the API's feedback route and maps the answer", async () => {
    const f = fetchWith(201);
    expect(await sendReport(report, f, "https://api.example")).toBe("sent");
    expect(f).toHaveBeenCalledWith("https://api.example/feedback", expect.objectContaining({ method: "POST" }));
    expect(JSON.parse((f.mock.calls[0] as unknown as [string, { body: string }])[1].body)).toMatchObject({ kind: "bug", text: "It broke" });
    expect(await sendReport(report, fetchWith(503), "https://api.example")).toBe("unset");
    expect(await sendReport(report, fetchWith(429), "https://api.example")).toBe("limited");
    expect(await sendReport(report, fetchWith(500), "https://api.example")).toBe("failed");
    expect(await sendReport(report, vi.fn(async () => { throw new Error("offline"); }), "https://api.example")).toBe("failed");
  });

  it("is not set up without an API address, and makes no call", async () => {
    const f = fetchWith(201);
    expect(await sendReport(report, f, null)).toBe("unset");
    expect(f).not.toHaveBeenCalled();
  });
});
