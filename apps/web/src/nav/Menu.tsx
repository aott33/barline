import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { ABOUT_HREF, ACCOUNT_HREF, LIBRARY_HREF, MY_CHARTS_HREF, PRACTICE_HREF, ROADMAP_HREF, REPORT_HREF, WORDS_HREF, CREDITS_HREF, ROUTE_EVENT } from "../route";
import { type AccountState } from "../sync/useAccount";
import { useHomeScreenOffer } from "../screens/HomeScreenHint";
import { installLine } from "../install";
import { syncLine } from "../screens/syncLine";
import { updateLabel, useUpdateOffer } from "../update";
import { CalendarIcon, ChevronRightIcon, FlagIcon, HomeIcon, InfoIcon, LibraryIcon, MyChartsIcon, PersonIcon, ReportIcon, UpdateIcon, WordsIcon, CreditsIcon } from "../icons";

/** The screen the menu was opened from, so its row can say it is the page you are on. */
/**
 * Help me choose left this list on 18 September 2026 (M3-139): it is a way into
 * the library rather than a place beside it, and it is a row in the library's
 * filter sheet now. It keeps its screen, and the first-run card and the empty
 * states keep their button to it, which is the condition the coach put on
 * taking the row away.
 */
export type MenuHere = "library" | "myCharts" | "practice" | "words" | "about" | "roadmap" | "report" | "credits";

/** The iOS wording, for a phone with no install event of its own. */


const FOCUSABLE = 'a[href], button:not([disabled])';

/**
 * The slide-in menu: the account card, the places to go, and the line about
 * what is stored. A dialog above every other layer, including the dock. Focus moves in
 * on open, stays inside while it is open and goes back to the Menu button on
 * close; Escape, the scrim and Close all close it.
 */
/** An action a screen puts in the menu, for what belongs to that screen rather than to the app: Delete chart from the editor. */
export interface MenuAction { label: string; onSelect(): void; danger?: boolean }

export function Menu({ account, here, actions, onClose }: { account: AccountState; here?: MenuHere; actions?: MenuAction[]; onClose(): void }) {
  const panel = useRef<HTMLDivElement>(null);
  const first = useRef<HTMLButtonElement>(null);

  useEffect(() => { first.current?.focus(); }, []);

  // The page behind the menu does not scroll while it is open.
  useEffect(() => {
    const body = document.body;
    const before = body.style.overflow;
    body.style.overflow = "hidden";
    return () => { body.style.overflow = before; };
  }, []);

  // Following a row leaves the menu open when the screen behind it stays mounted, for example Library from the library.
  useEffect(() => {
    window.addEventListener(ROUTE_EVENT, onClose);
    window.addEventListener("popstate", onClose);
    return () => {
      window.removeEventListener(ROUTE_EVENT, onClose);
      window.removeEventListener("popstate", onClose);
    };
  }, [onClose]);

  /**
   * Escape closes and Tab cycles inside. Every key stops here: the chart
   * screen listens on the window for Space, C, T and the brackets, and none
   * of those belong to a menu that is open over it.
   */
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (e.key === "Escape") { e.preventDefault(); onClose(); return; }
    if (e.key !== "Tab") return;
    const items = Array.from(panel.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? []);
    if (items.length === 0) return;
    const edge = e.shiftKey ? items[0]! : items[items.length - 1]!;
    if (document.activeElement === edge) {
      e.preventDefault();
      (e.shiftKey ? items[items.length - 1]! : items[0]!).focus();
    }
  };

  return (
    <>
      <div className="scrim" onClick={onClose} aria-hidden="true" />
      <div id="app-menu" className="menu" role="dialog" aria-modal="true" aria-labelledby="app-menu-title" ref={panel} onKeyDown={onKeyDown}>
        <div className="menu__head">
          <h2 id="app-menu-title" className="menu__title">Menu</h2>
          <button ref={first} type="button" className="btn btn--quiet" onClick={onClose}>Close</button>
        </div>
        <div className="menu__body">
          <AccountCard account={account} />
          <ul className="menu__list">
            <UpdateRow />
            <Row href={LIBRARY_HREF} icon={<LibraryIcon />} label="Library" current={here === "library"} />
            <Row href={WORDS_HREF} icon={<WordsIcon />} label="Drum words" current={here === "words"} />
            <Row href={MY_CHARTS_HREF} icon={<MyChartsIcon />} label="My charts" current={here === "myCharts"} />
            <Row href={PRACTICE_HREF} icon={<CalendarIcon />} label="Practice" current={here === "practice"} />
            <Row href={ABOUT_HREF} icon={<InfoIcon />} label="About Bar Line" current={here === "about"} />
            <Row href={ROADMAP_HREF} icon={<FlagIcon />} label="What we are building" current={here === "roadmap"} />
            <Row href={REPORT_HREF} icon={<ReportIcon />} label="Report a problem" current={here === "report"} />
            <Row href={CREDITS_HREF} icon={<CreditsIcon />} label="Credits" current={here === "credits"} />
            <HomeScreenRow />
          </ul>
          {actions && actions.length > 0 && (
            <ul className="menu__list menu__list--actions" aria-label="This chart">
              {actions.map((a) => (
                <li key={a.label}>
                  <button type="button" className={"menu__item menu__item--button" + (a.danger ? " menu__item--danger" : "")} onClick={() => { onClose(); a.onSelect(); }}>
                    <span className="menu__item-label">{a.label}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <p className="menu__foot">Nothing is stored on our servers unless you sign in.</p>
        {/* Which build this phone runs, for a bug report: the version CHANGELOG.md describes. */}
        <p className="menu__foot menu__version">Bar Line {__BARLINE_VERSION__}</p>
      </div>
    </>
  );
}

/** One place to go. The chevron says the row leaves the menu. */
function Row({ href, icon, label, current }: { href: string; icon: ReactNode; label: string; current: boolean }) {
  return (
    <li>
      <a className="menu__item" href={href} aria-current={current ? "page" : undefined}>
        {icon}
        <span className="menu__item-label">{label}</span>
        <span className="list__chevron" aria-hidden="true"><ChevronRightIcon /></span>
      </a>
    </li>
  );
}

/**
 * The account card: the way in when signed out, the address and how the sync
 * is doing when signed in. Absent on a build without sign-in, as the library
 * icon it replaces was.
 */
function AccountCard({ account }: { account: AccountState }) {
  const [now, setNow] = useState(() => Date.now());
  const signedIn = account.status === "signed_in";
  // The "Synced 3 minutes ago" line keeps up while the menu stays open.
  useEffect(() => {
    if (!signedIn) return;
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, [signedIn]);

  if (account.status === "unavailable") return null;
  const email = account.user?.email ?? account.email;
  const line = signedIn ? syncLine(account.sync, account.lastSyncedAt, now) : "Your loops, tempos and favourites on your other devices.";

  return (
    <a className="menu__account" href={ACCOUNT_HREF} aria-label={signedIn ? `Account, ${email}, ${line.toLowerCase()}` : undefined}>
      <PersonIcon />
      <span className="menu__account-body">
        <span className="menu__account-title">{signedIn ? email : "Sign in"}</span>
        <span className="menu__account-line">
          {signedIn && <span className={"menu__dot" + (account.sync === "idle" ? " is-synced" : "")} aria-hidden="true" />}
          {line}
        </span>
      </span>
      <span className="list__chevron" aria-hidden="true"><ChevronRightIcon /></span>
    </a>
  );
}

/**
 * Add to home screen, on the phones the landing page's hint is for. Where the
 * browser offers its install event the row opens that prompt; on iOS, where
 * there is no such event, it shows the one line that says where the option
 * is. The row does not follow the hint's Not now flag: dismissing a banner
 * should not take the way to install it out of the menu as well.
 */
function HomeScreenRow() {
  const { eligible, canPrompt, install } = useHomeScreenOffer();
  const [showing, setShowing] = useState(false);
  if (!eligible) return null;
  return (
    <li>
      <button type="button" className="menu__item" aria-expanded={canPrompt ? undefined : showing}
        onClick={() => (canPrompt ? install() : setShowing((s) => !s))}>
        <HomeIcon />
        <span className="menu__item-label">Add to home screen</span>
        <span className="list__chevron" aria-hidden="true"><ChevronRightIcon /></span>
      </button>
      {!canPrompt && showing && <p className="menu__note">{installLine()}</p>}
    </li>
  );
}

/**
 * Update to the new build, when one is installed and waiting (update.ts). The
 * first row, because a drummer who opened the menu to find out why the app
 * looks stuck should see the answer before the places to go. One tap restarts
 * the app on the new build; the row reads Updating until the page reloads.
 * Absent when nothing waits, which is nearly always.
 */
function UpdateRow() {
  const offer = useUpdateOffer();
  if (!offer.waiting) return null;
  return (
    <li>
      <button type="button" className="menu__item menu__item--button menu__item--update" onClick={offer.update} disabled={offer.applying} aria-busy={offer.applying || undefined}>
        <UpdateIcon />
        <span className="menu__item-label">{updateLabel(offer, __BARLINE_VERSION__)}</span>
        <span className="list__chevron" aria-hidden="true"><ChevronRightIcon /></span>
      </button>
    </li>
  );
}
