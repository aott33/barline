import { useEffect, useRef, useState, type FormEvent, type RefObject } from "react";
import { LIBRARY_HREF } from "../route";
import { SIGNIN_NOTICE_KEY } from "../sync/auth";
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

export function Account() {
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
          {state.status === "signed_in" ? <SignedIn state={state} actions={actions} heading={heading} onDeleted={() => setDeleted(true)} /> : step === "email" ? <EmailForm state={state} actions={actions} heading={heading} /> : <CodeForm state={state} actions={actions} heading={heading} />}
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
  const verifying = state.status === "verifying";
  const ready = isCode(code) && !verifying;
  const submit = (e: FormEvent) => { e.preventDefault(); if (ready) void actions.verifyCode(code); };
  const again = () => { setCode(""); void actions.requestCode(); };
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
        <button type="button" className="btn" onClick={again} disabled={verifying}>Send again</button>
      </div>
    </form>
  );
}

function SignedIn({ state, actions, heading, onDeleted }: Props & { onDeleted(): void }) {
  const [now, setNow] = useState(() => Date.now());
  const [busy, setBusy] = useState<"none" | "sync" | "download" | "signout" | "delete">("none");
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
  const download = () => run("download", async () => saveJson(await actions.downloadData(), "barline-data.json"));
  const remove = () => run("delete", async () => { if (await actions.deleteAccount()) onDeleted(); });
  const canDelete = confirm.trim().toLowerCase() === "delete" && busy === "none";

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
          <button type="button" className="btn btn--primary" onClick={() => run("sync", actions.syncNow)} disabled={busy !== "none" || state.sync === "syncing"}>Sync now</button>
          <button type="button" className="btn" onClick={() => run("signout", actions.signOut)} disabled={busy !== "none"}>Sign out</button>
        </div>
        <p className="account__note">Signing out keeps the loops and tempos saved on this device.</p>
      </section>

      <section className="account__card" aria-labelledby="download-title">
        <h2 id="download-title" className="account__subtitle">Your data</h2>
        <p className="account__note">A JSON file with your preferences, last chart, chart settings, favourites and practice days.</p>
        <button type="button" className="btn" onClick={download} disabled={busy !== "none"}>{busy === "download" ? "Preparing" : "Download my data"}</button>
      </section>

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

function Privacy() {
  return (
    <section className="account__card account__privacy" aria-labelledby="privacy-title">
      <h2 id="privacy-title" className="account__subtitle">Account and privacy</h2>
      <p className="account__note">
        Signed in, Barline stores your email address and your practice settings: the loop, tempo and count mode for each chart,
        your guide level and last chart, your favourites and your practice days (how many passes you played on a chart each
        day, for how long and at what tempos). That is all, and it is used only to carry those settings between your own devices. Deleting your account removes every one of those records at once. No
        analytics, no tracking, nothing shared.
      </p>
    </section>
  );
}
