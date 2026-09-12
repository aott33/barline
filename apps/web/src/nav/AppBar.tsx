import { useCallback, useRef, useState } from "react";
import { LIBRARY_HREF } from "../route";
import { useAccount, type AccountState } from "../sync/useAccount";
import { ChevronLeftIcon, MenuIcon } from "../icons";
import { Menu, type MenuAction, type MenuHere } from "./Menu";

export interface AppBarProps {
  /**
   * The way back from this screen, with the destination's name. Absent on the
   * library, where the wordmark takes the left instead.
   */
  back?: {
    href: string;
    label: string;
    /**
     * Asked before the link is followed. False keeps the screen, so a screen
     * holding work nobody has saved can say so rather than lose it to one tap.
     */
    confirm?(): boolean;
  };
  /** Actions the screen puts in the menu, under the app's own rows. */
  actions?: MenuAction[];
  /**
   * Sticky by default. The chart screen passes false so the bar scrolls away
   * with the title block and the notation keeps the height; the floating pill
   * carries Back within reach of the thumb there.
   */
  sticky?: boolean;
  /** Which menu row is the page you are on, for aria-current. */
  here?: MenuHere;
}

/** Whether the account is signed in and everything is pushed, for the mark on the Menu button. */
export function syncMark(account: AccountState): "synced" | "not synced" | null {
  if (account.status !== "signed_in") return null;
  return account.sync === "idle" ? "synced" : "not synced";
}

/**
 * The one row at the top of every screen: the wordmark on the library, a Back
 * link elsewhere, and the Menu button on the right. The button owns the
 * menu's open state and takes focus back when it closes.
 */
export function AppBar({ back, sticky = true, here, actions }: AppBarProps) {
  const [account] = useAccount();
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  // Focus goes back to the button before the menu unmounts, so it never lands on the body.
  const close = useCallback(() => { button.current?.focus(); setOpen(false); }, []);
  const mark = syncMark(account);

  return (
    <header className={sticky ? "appbar" : "appbar appbar--scrolls"}>
      <div className="appbar__lead">
        {back
          ? (
            <a
              className="appbar__back"
              href={back.href}
              onClick={(e) => { if (back.confirm && !back.confirm()) e.preventDefault(); }}
            >
              <ChevronLeftIcon />
              <span>{back.label}</span>
            </a>
          )
          : <a className="appbar__wordmark" href={LIBRARY_HREF}><h1>Bar Line</h1></a>}
      </div>
      <button ref={button} type="button" className="appbar__menu" aria-haspopup="dialog" aria-expanded={open} aria-controls="app-menu"
        aria-label={mark ? `Menu, ${mark}` : undefined} onClick={() => setOpen(true)}>
        <MenuIcon />
        <span>Menu</span>
        {mark && <span className={"appbar__menu-mark" + (mark === "synced" ? " is-synced" : "")} title={mark === "synced" ? "Synced" : "Not synced"} aria-hidden="true" />}
      </button>
      {open && <Menu account={account} here={here} actions={actions} onClose={close} />}
    </header>
  );
}
