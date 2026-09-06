import { createRoot } from "react-dom/client";
import "./styles.css";
import { App } from "./App";
import { hasLinkSignIn } from "./sync/auth";
import { LIBRARY_HREF } from "./route";

/**
 * A sign-in link from the email lands here with tokens in the URL. They are
 * exchanged for a session before the hash router reads the URL, and never
 * otherwise: a signed-out first paint does not load the Supabase adapter.
 * Whatever happens, the app renders.
 */
async function start(): Promise<void> {
  if (hasLinkSignIn(location.href)) {
    try {
      await import("./sync/supabaseBackend").then((m) => m.completeLinkSignIn(location.href));
    } catch {
      /* an expired or used link: the account screen shows signed out */
    }
    // The tokens must not stay in the address bar or reach the router.
    history.replaceState(null, "", `${location.pathname}${location.search}${LIBRARY_HREF}`);
  }
  createRoot(document.getElementById("root")!).render(<App />);
}

void start();
