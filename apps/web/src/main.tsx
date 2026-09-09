import { createRoot } from "react-dom/client";
import { captureInstallPrompt } from "./install";
// Before anything else: the browser's install event can arrive before the app has drawn a screen.
captureInstallPrompt();
import "./styles.css";
import { App } from "./App";
import { LINK_EXPIRED_MESSAGE, LINK_NOT_REQUESTED_MESSAGE, hasLinkSignIn, leaveSigninNotice, linkError, withoutSignInParams } from "./sync/auth";
import { completeLinkSignIn } from "./sync/supabaseBackend";
import { ACCOUNT_HREF, LIBRARY_HREF } from "./route";
import { watchForUpdates } from "./update";

/**
 * A sign-in link from the email lands here with tokens in the URL. They are
 * exchanged for a session before the hash router reads the URL, and never
 * otherwise: the adapter is a small module and loads the Supabase client
 * only inside `completeLinkSignIn`, so a signed-out first paint still costs
 * no library. The exchange only happens on the device that asked for the
 * code; a link that lands anywhere else is left alone and the account
 * screen says so. A link that failed (expired, already used) comes back with
 * an error in the fragment instead; the account screen then shows one line
 * and offers a new code. Whatever happens, the app renders, and the tokens
 * are stripped from the address bar either way.
 */
/** How long a sign-in link may hold the first paint. Six seconds is longer than a healthy exchange and shorter than a person giving up. */
export const SIGN_IN_WAIT_MS = 6000;

async function start(): Promise<void> {
  if (hasLinkSignIn(location.href)) {
    let toAccount = linkError(location.href) !== null;
    if (toAccount) {
      leaveSigninNotice(LINK_EXPIRED_MESSAGE);
    } else {
      try {
        // The exchange has no timeout of its own, and until it answers nothing rendered: a slow account
        // service was a blank page (M3-31). Past the wait the app renders anyway and the exchange finishes
        // in the background, where the account controller picks the session up as it would any sign-in.
        const outcome = await Promise.race([completeLinkSignIn(location.href), new Promise<"slow">((resolve) => setTimeout(() => resolve("slow"), SIGN_IN_WAIT_MS))]);
        if (outcome === "not_requested") {
          leaveSigninNotice(LINK_NOT_REQUESTED_MESSAGE);
          toAccount = true;
        }
        if (outcome === "slow") toAccount = true;
      } catch {
        /* an expired or used link: the account screen shows signed out */
      }
    }
    // Neither the tokens nor the PKCE code may stay in the address bar or reach the router.
    // Under PKCE the code sits in the query string, so the search has to be cleaned too.
    history.replaceState(null, "", `${location.pathname}${withoutSignInParams(location.search)}${toAccount ? ACCOUNT_HREF : LIBRARY_HREF}`);
  }
  createRoot(document.getElementById("root")!).render(<App />);
  // Once a screen is up: watch for a new build waiting behind this one, for the menu's Update row.
  watchForUpdates();
}

void start();
