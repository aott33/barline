import { createRoot } from "react-dom/client";
import "./styles.css";
import { App } from "./App";
import { LINK_EXPIRED_MESSAGE, SIGNIN_NOTICE_KEY, hasLinkSignIn, linkError } from "./sync/auth";
import { completeLinkSignIn } from "./sync/supabaseBackend";
import { ACCOUNT_HREF, LIBRARY_HREF } from "./route";

/**
 * A sign-in link from the email lands here with tokens in the URL. They are
 * exchanged for a session before the hash router reads the URL, and never
 * otherwise: the adapter is a small module and loads the Supabase client
 * only inside `completeLinkSignIn`, so a signed-out first paint still costs
 * no library. A link that failed (expired, already used) comes back with an
 * error in the fragment instead; the account screen then shows one line and
 * offers a new code. Whatever happens, the app renders.
 */
async function start(): Promise<void> {
  if (hasLinkSignIn(location.href)) {
    const failed = linkError(location.href) !== null;
    if (failed) {
      try {
        sessionStorage.setItem(SIGNIN_NOTICE_KEY, LINK_EXPIRED_MESSAGE);
      } catch {
        /* no session storage: the form still shows, without the note */
      }
    } else {
      try {
        await completeLinkSignIn(location.href);
      } catch {
        /* an expired or used link: the account screen shows signed out */
      }
    }
    // The tokens must not stay in the address bar or reach the router.
    history.replaceState(null, "", `${location.pathname}${location.search}${failed ? ACCOUNT_HREF : LIBRARY_HREF}`);
  }
  createRoot(document.getElementById("root")!).render(<App />);
}

void start();
