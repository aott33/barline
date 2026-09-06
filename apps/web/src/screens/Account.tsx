import { useEffect, useRef, useState, type ChangeEvent, type FormEvent, type RefObject } from "react";
import type { Chart } from "@barline/chart-schema";
import { barContexts } from "barline-engrave";
import { CHARTS, findChart } from "../charts";
import { LIBRARY_HREF } from "../route";
import { safeStorage } from "../settings";
import { SIGNIN_NOTICE_KEY } from "../sync/auth";
import { NOT_A_DATA_FILE, importDataFile, importSummary } from "../sync/dataFile";
import { useAccount, type AccountState, type SyncStatus } from "../sync/useAccount";
import { ChevronLeftIcon } from "../icons";

/** How long ago something happened, in plain words. */
export function relativeTime(then: number, now: number): string {
  const s = Math.max(0, Math.round((now - then) / 1000));
  if (s < 60) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return m === 1 ? "a minute ago" : `${m} minutes ago`;
  const h = Math.round(m / 60);
  if (h < 24) return h === 1 ? "an hour ago" : `${h} hours ago`;
  const d = Math.round(h / 24);
  return d === 1 ? "yesterday" : `${d} days ago`;
}

/** The one-line sync status shown under the email. */
export function syncLine(sync: SyncStatus, lastSyncedAt: number | null, now: number): string {
  switch (sync) {
    case "syncing": return "Syncing";
    case "offline": return "Offline, will sync later";
    case "error": return "Sync failed, retrying";
    case "idle": return lastSyncedAt === null ? "Not synced yet" : `Synced ${relativeTime(lastSyncedAt, now)}`;
    case "off": return "Not synced";
  }
}

// Supabase sends six digits by default and allows up to ten; accept the whole
// range so a project setting can never lock a drummer out of the code field.
const CODE_MIN = 6;
const CODE_MAX = 10;
const isCode = (s: string) => new RegExp(`^\\d{${CODE_MIN},${CODE_MAX}}$`).test(s);

/** How long after a send the Send again button waits, so a tap cannot flood an inbox or the mailer's rate limit. */
export const RESEND_COOLDOWN_MS = 60_000;

/** Whole seconds left of the resend cooldown, zero once it is over or when no code was sent. */
export function resendWait(codeSentAt: number | null, now: number): number {
  if (codeSentAt === null) return 0;
  return Math.max(0, Math.ceil((codeSentAt + RESEND_COOLDOWN_MS - now) / 1000));
}

/** Saves the account data as a JSON file through a temporary link, the only way a web page can offer a download. */
function saveJson(data: unknown, filename: string): void {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Which form is on screen. Focus moves to its heading when this changes, so a screen reader hears the new step. */
type Step = "email" | "code" | "signed_in";
const stepOf = (status: AccountState["status"]): Step => (status === "signed_in" ? "signed_in" : status === "code_sent" || status === "verifying" ? "code" : "email");

/** The one-line message main.tsx leaves after a failed sign-in link, read once and cleared. */
function takeNotice(): string | null {
  try {
    const notice = sessionStorage.getItem(SIGNIN_NOTICE_KEY);
    if (notice) sessionStorage.removeItem(SIGNIN_NOTICE_KEY);
    return notice || null;
  } catch {
    return null;
  }
}

export function Account({ charts = CHARTS }: { charts?: Chart[] }) {
  const [state, actions] = useAccount();
  const [deleted, setDeleted] = useState(false);
  const [notice] = useState(takeNotice);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { document.title = "Account · Barline"; }, []);
  // A finished deletion shows its note above the sign-in form until the next sign-in starts.
  useEffect(() => { if (state.status !== "signed_out") setDeleted(false); }, [state.status]);
  // Moving between the email form, the code form and the signed-in view puts focus on the new heading.
  const step = stepOf(state.status);
  const lastStep = useRef(step);
  useEffect(() => {
    if (lastStep.current !== step) heading.current?.focus();
    lastStep.current = step;
  }, [step]);

  return (
    <main className="screen account">
      <header className="account__head">
        <a className="btn btn--quiet account__back" href={LIBRARY_HREF}><ChevronLeftIcon /><span>Library</span></a>
      </header>
      {state.status === "unavailable" ? (
        <section className="account__card" aria-labelledby="account-title">
          <h1 id="account-title" className="account__title">Account</h1>
          <p className="muted">Sign-in is not set up on this build. Everything else works as usual.</p>
        </section>
      ) : (
        <>
          {deleted && state.status === "signed_out" && <p className="account__done" role="status">Your account is deleted. The settings on this device stay.</p>}
          {notice && step === "email" && <p className="account__done" role="status">{notice}</p>}
          {state.status === "signed_in" ? <SignedIn state={state} actions={actions} heading={heading} charts={charts} onDeleted={() => setDeleted(true)} /> : step === "email" ? <EmailForm state={state} actions={actions} heading={heading} /> : <CodeForm state={state} actions={actions} heading={heading} />}
          {state.status !== "signed_in" && <YourData actions={actions} charts={charts} signedIn={false} />}
          <Privacy />
        </>
      )}
    </main>
  );
}

type Props = { state: AccountState; actions: ReturnType<typeof useAccount>[1]; heading: RefObject<HTMLHeadingElement> };

function EmailForm({ state, actions, heading }: Props) {
  const sending = state.status === "sending";
  const submit = (e: FormEvent) => { e.preventDefault(); if (!sending && state.email.trim()) void actions.requestCode(); };
  return (
    <form className="account__card" onSubmit={submit} aria-labelledby="account-title">
      <h1 id="account-title" className="account__title" ref={heading} tabIndex={-1}>Sign in</h1>
      <p className="muted">We email you a code to type in. No password.</p>
      <div className="account__field">
        <label className="account__label" htmlFor="account-email">Email</label>
        <input id="account-email" className="field" type="email" name="email" autoComplete="email" inputMode="email" spellCheck={false}
          value={state.email} onChange={(e) => actions.setEmail(e.currentTarget.value)} disabled={sending} required />
      </div>
      {state.error && <p className="account__error" role="alert">{state.error}</p>}
      <button type="submit" className="btn btn--primary account__submit" disabled={sending || !state.email.trim()}>{sending ? "Sending" : "Send code"}</button>
    </form>
  );
}

function CodeForm({ state, actions, heading }: Props) {
  const [code, setCode] = useState("");
  const [now, setNow] = useState(() => Date.now());
  const verifying = state.status === "verifying";
  const ready = isCode(code) && !verifying;
  const submit = (e: FormEvent) => { e.preventDefault(); if (ready) void actions.verifyCode(code); };
  const again = () => { setCode(""); void actions.requestCode(); };
  // The cooldown counts from the controller's stamp, so a re-render or a reload cannot reset it; the tick only redraws the label.
  const wait = resendWait(state.codeSentAt, now);
  useEffect(() => {
    if (wait === 0) return;
    const t = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(t);
  }, [wait === 0]);
  useEffect(() => { setNow(Date.now()); }, [state.codeSentAt]);
  return (
    <form className="account__card" onSubmit={submit} aria-labelledby="account-title">
      <h1 id="account-title" className="account__title" ref={heading} tabIndex={-1}>Check your email</h1>
      <p className="muted">We sent a code to <strong className="account__email">{state.email}</strong>. Type it here. The link in the email works too.</p>
      <div className="account__field">
        <label className="account__label" htmlFor="account-code">Code from the email</label>
        <input id="account-code" className="field account__code" type="text" name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]*"
          maxLength={CODE_MAX} value={code} onChange={(e) => setCode(e.currentTarget.value.replace(/\D/g, "").slice(0, CODE_MAX))} disabled={verifying} />
      </div>
      {state.error && <p className="account__error" role="alert">{state.error}</p>}
      <button type="submit" className="btn btn--primary account__submit" disabled={!ready}>{verifying ? "Checking" : "Sign in"}</button>
      <div className="account__row">
        <button type="button" className="btn" onClick={() => { setCode(""); actions.cancelCode(); }} disabled={verifying}>Use a different email</button>
        <button type="button" className="btn" onClick={again} disabled={verifying || wait > 0}>{wait > 0 ? `Send again (${wait})` : "Send again"}</button>
      </div>
    </form>
  );
}

function SignedIn({ state, actions, heading, charts, onDeleted }: Props & { charts: Chart[]; onDeleted(): void }) {
  const [now, setNow] = useState(() => Date.now());
  const [busy, setBusy] = useState<"none" | "sync" | "signout" | "clear" | "delete" | "keep" | "fresh">("none");
  const [confirm, setConfirm] = useState("");
  const [note, setNote] = useState<string | null>(null);
  // The "Synced 3 minutes ago" line keeps up without a full refresh.
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => { setNow(Date.now()); }, [state.sync, state.lastSyncedAt]);

  const run = async (what: typeof busy, job: () => Promise<void>) => {
    setBusy(what);
    setNote(null);
    try {
      await job();
    } catch {
      setNote("That did not work. Check the connection and try again.");
    } finally {
      setBusy("none");
    }
  };
  const remove = () => run("delete", async () => { if (await actions.deleteAccount()) onDeleted(); });
  const canDelete = confirm.trim().toLowerCase() === "delete" && busy === "none";
  const pending = state.handover !== null;

  return (
    <>
      <section className="account__card" aria-labelledby="account-title">
        <h1 id="account-title" className="account__title" ref={heading} tabIndex={-1}>Signed in</h1>
        <p className="account__email">{state.user?.email ?? state.email}</p>
        <p className="account__sync" role="status">
          <span className={`account__dot account__dot--${state.sync}`} aria-hidden="true" />
          {syncLine(state.sync, state.lastSyncedAt, now)}
        </p>
        {(state.error || note) && <p className="account__error" role="alert">{note ?? state.error}</p>}
        <div className="account__row">
          <button type="button" className="btn btn--primary" onClick={() => run("sync", actions.syncNow)} disabled={busy !== "none" || pending || state.sync === "syncing"}>Sync now</button>
          <button type="button" className="btn" onClick={() => run("signout", actions.signOut)} disabled={busy !== "none"}>Sign out</button>
        </div>
        <p className="account__note">Signing out keeps the loops and tempos saved on this device.</p>
        <div className="account__row">
          <button type="button" className="btn" onClick={() => run("clear", actions.signOutAndClear)} disabled={busy !== "none"}>{busy === "clear" ? "Clearing" : "Sign out and clear this device"}</button>
        </div>
        <p className="account__note">For a shared kit. Removes the loops, favourites and practice saved here.</p>
      </section>

      {pending && (
        <section className="account__card account__card--ask" aria-labelledby="handover-title">
          <h2 id="handover-title" className="account__subtitle">This device</h2>
          <p className="account__ask">
            {state.handover?.previousAccountId === null
              ? "This device already has loops, tempos, favourites or practice saved from before you signed in. Keep them and upload them, or start fresh?"
              : "This device was used by another account. Keep the loops, tempos, favourites and practice saved here, or start fresh?"}
            {" "}If this is not your data, choose Start fresh.
          </p>
          <div className="account__row">
            <button type="button" className="btn btn--primary" onClick={() => run("keep", actions.keepLocalData)} disabled={busy !== "none"}>{busy === "keep" ? "Uploading" : "Keep and upload"}</button>
            <button type="button" className="btn" onClick={() => run("fresh", actions.startFresh)} disabled={busy !== "none"}>{busy === "fresh" ? "Clearing" : "Start fresh"}</button>
          </div>
          <p className="account__note">Keep uploads what is saved here to your account. Start fresh clears it and loads your account. Drum labels and the play side stay either way.</p>
        </section>
      )}

      <YourData actions={actions} charts={charts} signedIn={!pending} />

      <section className="account__card account__card--danger" aria-labelledby="delete-title">
        <h2 id="delete-title" className="account__subtitle">Delete account</h2>
        <p className="account__note">This deletes your account and everything synced with it. The settings on this device stay.</p>
        <div className="account__field">
          <label className="account__label" htmlFor="account-confirm">Type delete to confirm</label>
          <input id="account-confirm" className="field" type="text" name="confirm" autoComplete="off" autoCapitalize="none" spellCheck={false}
            value={confirm} onChange={(e) => setConfirm(e.currentTarget.value)} disabled={busy !== "none"} />
        </div>
        <button type="button" className="btn btn--danger" onClick={remove} disabled={!canDelete}>{busy === "delete" ? "Deleting" : "Delete account"}</button>
      </section>
    </>
  );
}

/**
 * Download and import, signed in or not. Signed in, the download is what the
 * account holds; signed out, what this device holds, in the same file shape,
 * so a device with no account can be backed up and restored. Importing reads
 * a file back into this device by the same rules a sync uses (latest write
 * wins per record) and, signed in, the changed records sync up as usual.
 */
function YourData({ actions, charts, signedIn }: { actions: Props["actions"]; charts: Chart[]; signedIn: boolean }) {
  const [busy, setBusy] = useState<"none" | "download" | "import">("none");
  const [line, setLine] = useState<{ text: string; ok: boolean } | null>(null);
  const download = async () => {
    setBusy("download");
    setLine(null);
    try {
      saveJson(await actions.downloadData(), "barline-data.json");
    } catch {
      setLine({ text: "That did not work. Check the connection and try again.", ok: false });
    } finally {
      setBusy("none");
    }
  };
  const meterOf = (chartId: string) => {
    const chart = findChart(charts, chartId);
    return chart ? barContexts(chart) : null;
  };
  const onFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const input = e.currentTarget;
    const file = input.files?.[0];
    if (!file) return;
    setBusy("import");
    setLine(null);
    try {
      const result = importDataFile(safeStorage(), await file.text(), { meterOf });
      setLine(result ? { text: importSummary(result), ok: true } : { text: NOT_A_DATA_FILE, ok: false });
    } catch {
      setLine({ text: "That file could not be read.", ok: false });
    } finally {
      setBusy("none");
      // The same file can be picked again; a change event needs the value to change.
      input.value = "";
    }
  };
  return (
    <section className="account__card" aria-labelledby="download-title">
      <h2 id="download-title" className="account__subtitle">Your data</h2>
      <p className="account__note">
        {signedIn
          ? "A JSON file with your preferences, last chart, chart settings, favourites and practice days."
          : "A JSON file with the preferences, last chart, chart settings, favourites and practice days saved on this device."}
        {" "}Import puts a file like it back, keeping whichever copy of each record is newer.
      </p>
      {line && <p className={line.ok ? "account__done" : "account__error"} role={line.ok ? "status" : "alert"}>{line.text}</p>}
      <div className="account__row">
        <button type="button" className="btn" onClick={download} disabled={busy !== "none"}>{busy === "download" ? "Preparing" : "Download my data"}</button>
        <label className={`btn account__file${busy !== "none" ? " is-disabled" : ""}`}>
          <input type="file" className="visually-hidden" accept="application/json,.json" onChange={onFile} disabled={busy !== "none"} />
          {busy === "import" ? "Importing" : "Import my data"}
        </label>
      </div>
    </section>
  );
}

function Privacy() {
  return (
    <section className="account__card account__privacy" aria-labelledby="privacy-title">
      <h2 id="privacy-title" className="account__subtitle">Account and privacy</h2>
      <p className="account__note">
        Signed in, Barline stores your email address and your practice settings: the loop, tempo and count mode for each chart,
        your guide level and last chart, your favourites and your practice days (how many passes you played on a chart each
        day, for how long and at what tempos). That is all, and it is used only to carry those settings between your own devices; you can download it as a file at any time and import that file on another device. Deleting your account removes every one of those records at once. Our email and hosting providers keep delivery and access logs for a short time. No
        analytics, no tracking, nothing shared.
      </p>
    </section>
  );
}
