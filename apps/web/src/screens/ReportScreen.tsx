import { useEffect, useState } from "react";
import { AppBar } from "../nav/AppBar";
import { LIBRARY_HREF } from "../route";
import { REPORT_TEXT_MAX, buildReport, sendReport, type Report, type SendResult } from "../report";

export const REPORT_LEAD = "Something wrong, or something you wish it did. It is posted publicly on Bar Line's GitHub page, with the app version, the screen and chart you were on and your browser, and nothing else about you. Leave out anything you would not want seen.";
export const REPORT_OFFLINE = "You are offline. Send it when you are back on a network.";
export const REPORT_SENT = "Sent. Thank you.";
export const REPORT_UNSET = "Reports are not set up on this build.";
export const REPORT_LIMITED = "That is a lot of reports in a short time. Try again in a few minutes.";
export const REPORT_FAILED = "That did not send. Check the connection and try again.";

const RESULT_LINE: Record<SendResult, string> = { sent: REPORT_SENT, unset: REPORT_UNSET, limited: REPORT_LIMITED, failed: REPORT_FAILED };

/**
 * Report a problem, or an idea. One choice, one box, Send. The app adds the
 * facts a drummer cannot type (report.ts) and the API files it as an issue;
 * the person never touches GitHub and needs no account. The hidden field is
 * the honeypot: a person never sees it, so a filled one is a bot.
 */
export function ReportScreen({ send = sendReport }: { send?: (r: Report) => Promise<SendResult> } = {}) {
  useEffect(() => { document.title = "Report a problem · Bar Line"; }, []);
  const [kind, setKind] = useState<Report["kind"]>("bug");
  const [text, setText] = useState("");
  const [website, setWebsite] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<SendResult | null>(null);
  const [online, setOnline] = useState(() => (typeof navigator === "undefined" ? true : navigator.onLine !== false));

  useEffect(() => {
    const up = () => setOnline(true), down = () => setOnline(false);
    window.addEventListener("online", up);
    window.addEventListener("offline", down);
    return () => { window.removeEventListener("online", up); window.removeEventListener("offline", down); };
  }, []);

  const ready = text.trim().length >= 3 && online && !busy;

  const submit = async (e: { preventDefault(): void }) => {
    e.preventDefault();
    if (!ready) return;
    setBusy(true);
    const r = await send(buildReport(kind, text, website));
    setBusy(false);
    setResult(r);
  };

  return (
    <main className="screen report">
      <AppBar back={{ href: LIBRARY_HREF, label: "Library" }} here="report" />
      {result === "sent" ? (
        <section className="report__card" aria-labelledby="report-title">
          <h1 id="report-title" className="report__title">Report a problem</h1>
          <p className="report__done" role="status">{REPORT_SENT}</p>
          <p><a className="btn btn--primary" href={LIBRARY_HREF}>Back to the library</a></p>
        </section>
      ) : (
        <form className="report__card" onSubmit={submit} aria-labelledby="report-title">
          <h1 id="report-title" className="report__title">Report a problem</h1>
          <p className="muted">{REPORT_LEAD}</p>
          <div className="segmented segmented--fill segmented--halves" role="group" aria-label="What kind">
            <button type="button" className="segmented__item" aria-pressed={kind === "bug"} onClick={() => setKind("bug")}>Problem</button>
            <button type="button" className="segmented__item" aria-pressed={kind === "idea"} onClick={() => setKind("idea")}>Idea</button>
          </div>
          <div className="report__field">
            <label className="report__label" htmlFor="report-text">{kind === "bug" ? "What happened?" : "What would you like?"}</label>
            <textarea id="report-text" className="report__text" value={text} maxLength={REPORT_TEXT_MAX} rows={6}
              onChange={(e) => setText(e.currentTarget.value)} />
          </div>
          {/* The honeypot. Hidden from every person and every screen reader; only a bot filling every field finds it. */}
          <div className="visually-hidden" aria-hidden="true">
            <label htmlFor="report-website">Website</label>
            <input id="report-website" type="text" name="website" tabIndex={-1} autoComplete="off" value={website} onChange={(e) => setWebsite(e.currentTarget.value)} />
          </div>
          {!online && <p className="report__note" role="status">{REPORT_OFFLINE}</p>}
          {result && <p className="report__error" role="alert">{RESULT_LINE[result]}</p>}
          <div>
            <button type="submit" className="btn btn--primary" disabled={!ready}>{busy ? "Sending" : "Send"}</button>
          </div>
        </form>
      )}
    </main>
  );
}
