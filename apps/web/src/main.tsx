import { createRoot } from "react-dom/client";
import "./styles.css";
import { App } from "./App";
import { LINK_EXPIRED_MESSAGE, LINK_NOT_REQUESTED_MESSAGE, hasLinkSignIn, leaveSigninNotice, linkError, withoutSignInParams } from "./sync/auth";
import { completeLinkSignIn } from "./sync/supabaseBackend";
import { ACCOUNT_HREF, LIBRARY_HREF } from "./route";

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
async function start(): Promise<void> {
  if (hasLinkSignIn(location.href)) {
    let toAccount = linkError(location.href) !== null;
    if (toAccount) {
      leaveSigninNotice(LINK_EXPIRED_MESSAGE);
    } else {
      try {
        if ((await completeLinkSignIn(location.href)) === "not_requested") {
          leaveSigninNotice(LINK_NOT_REQUESTED_MESSAGE);
          toAccount = true;
        }
      } catch {
        /* an expired or used link: the account screen shows signed out */
      }
    }
    // Neither the tokens nor the PKCE code may stay in the address bar or reach the router.
    // Under PKCE the code sits in the query string, so the search has to be cleaned too.
    history.replaceState(null, "", `${location.pathname}${withoutSignInParams(location.search)}${toAccount ? ACCOUNT_HREF : LIBRARY_HREF}`);
  }
  createRoot(document.getElementById("root")!).render(<App />);
}

void start();
