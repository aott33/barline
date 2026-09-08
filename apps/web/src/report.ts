import { barlineApiUrl } from "./env";
import { diagnostics } from "./diagnostics";

/** What the app sends with a report: the person's words plus the facts they could not type. */
export interface Report {
  kind: "bug" | "idea";
  text: string;
  version: string;
  screen: string;
  chart: string;
  agent: string;
  display: "installed" | "browser";
  error: string;
  /** The honeypot: a field the form hides. A person never fills it, and the API files nothing when it is filled. */
  website: string;
}

export type SendResult = "sent" | "unset" | "limited" | "failed";

export const REPORT_TEXT_MAX = 2000;

/** Whether the page runs as the installed app rather than in a browser tab. */
function installed(): boolean {
  try {
    const nav = navigator as { standalone?: boolean };
    return (typeof matchMedia === "function" && matchMedia("(display-mode: standalone)").matches) || nav.standalone === true;
  } catch {
    return false;
  }
}

export function buildReport(kind: Report["kind"], text: string, website = ""): Report {
  const d = diagnostics();
  return {
    kind,
    text: text.trim().slice(0, REPORT_TEXT_MAX),
    version: typeof __BARLINE_VERSION__ === "string" ? __BARLINE_VERSION__ : "",
    screen: d.screen,
    chart: d.chart,
    agent: typeof navigator === "undefined" ? "" : navigator.userAgent.slice(0, 300),
    display: installed() ? "installed" : "browser",
    error: d.error,
    website,
  };
}

type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body: string }) => Promise<{ status: number }>;

/**
 * Send a report to the API, which files it as an issue. The outcomes a
 * person needs a different sentence for: sent; not set up on this build (no
 * API address, or the API has no token); asked to wait; or a failure of any
 * other kind, network included.
 */
export async function sendReport(report: Report, fetchLike: FetchLike = (u, i) => fetch(u, i), api: string | null = barlineApiUrl()): Promise<SendResult> {
  if (!api) return "unset";
  try {
    const res = await fetchLike(`${api}/feedback`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(report) });
    if (res.status === 201) return "sent";
    if (res.status === 503) return "unset";
    if (res.status === 429) return "limited";
    return "failed";
  } catch {
    return "failed";
  }
}
