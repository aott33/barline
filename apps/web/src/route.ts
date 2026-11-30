import { useEffect, useState } from "react";

/**
 * Tiny path router (M3-120): `/` is the library (or, on a first visit, the landing page), `/about` the
 * landing page, `/chart/<id>` a chart, `/chart/<id>/practice` its practice history,
 * `/chart/<id>/edit` the editor for one of your own charts, `/account` the account screen.
 * The host rewrites every path to the app (`vercel.json`), and the service
 * worker does the same offline, so a deep link loads and a refresh stays put.
 *
 * The app was a hash router (`#/chart/<id>`) until 1.1.16, and the owner
 * read the `#` as a bug. Every old link keeps working: a hash that starts
 * `#/` is read as the route and replaced with the clean path on arrival, so a
 * bookmark, a shared screen or a sign-in link from before lands where it did.
 *
 * `/find` is the practice finder, one screen: the three questions and the
 * results together, so changing an answer is one tap from the list. It was
 * four screens once (`/find/level`, `/find/focus`, `/find/genre` and
 * `/find/results`), so anything under `/find/` still lands on the finder and
 * the screen replaces the path with `/find` on arrival. Someone's bookmark
 * keeps working and Back does not bounce between the two.
 *
 * `#/s/<payload>` is a chart somebody sent, and it is the one route that stays
 * in the fragment on purpose. The chart travels in the fragment rather than
 * behind an id, so nothing is fetched and nothing is stored: a fragment never
 * reaches a server, so a chart handed to a student does not pass through ours.
 * There is no share id to expire and nothing to take down.
 *
 * `/roadmap` is the public roadmap: what is in the app, what is being
 * written now, what comes after it, and what is only an idea. It is a page
 * about the app rather than a screen of it, so it sits beside `/about` and is
 * reachable from the menu and from the foot of the landing page.
 *
 * `/chart/<id>/print` is the chart as one page to print (M3-125): the same
 * document, laid out for paper, with the browser's print window doing the
 * rest. `#/s/<payload>/print` is the same page for a chart somebody sent,
 * before it is kept, so a parent with a link and a printer needs no account
 * and no lesson in the app first.
 *
 * `/practice` is your practice across every chart (M3-20): what was played,
 * timed or logged, on which days, newest first, one screen instead of one
 * chart at a time. It sits beside `/my-charts` in the menu.
 *
 * `/words` is Drum words: every word the app uses, grouped the way a
 * beginner meets them. A page about drumming rather than a screen of the app,
 * so it sits beside `/about` and is reached from the menu.
 *
 * `/list/<id>` is a list of charts (M3-135): Your first month at
 * `/list/first-month`, and every list after it at the same kind of address,
 * drawn by one screen. A list lives in the library (the row of doors under
 * the Continue card) and its page's parent is the library, so Back reads
 * Library. Not `/first-month`: the first list takes the family's route so the
 * second needs no new one. `/lists`, an index, is reserved and not built.
 *
 * `/my-charts` is the library again, opened on Mine: one screen, not two,
 * because a drummer's own charts and the catalogue are the same list of things
 * to practice and a phone has room for one library. The route says where to look
 * first (`focus`), which the library reads as the filter it starts on, so the
 * pressed chip says which list is on screen. Tapping a chip other than Mine
 * replaces this path with `/`, because a route that names a list has to stop
 * naming it once that list is gone, and a stale `/my-charts` makes the menu row
 * pointing at it do nothing. Replaced rather than pushed: Back still means back
 * to the screen before, not back through five filter taps.
 *
 * Links are plain anchors with a path for an href. A click on one is taken
 * here and pushed onto the history rather than loading the page again, unless
 * it opens elsewhere (a new tab, a download, a modifier key), so the app
 * stays up and the audio context stays warm. `navigate` is the same move
 * from code.
 */
export type Route =
  | { screen: "library"; focus?: "mine" | "find" }
  | { screen: "shared"; payload: string; print?: true }
  | { screen: "about" }
  | { screen: "roadmap" }
  | { screen: "report" }
  | { screen: "chart"; id: string }
  | { screen: "practice"; id: string }
  | { screen: "print"; id: string }
  | { screen: "practice_all" }
  | { screen: "words" }
  | { screen: "credits" }
  | { screen: "edit"; id: string }
  | { screen: "account" }
  | { screen: "list"; id: string };

export const LIBRARY_HREF = "/";
export const MY_CHARTS_HREF = "/my-charts";
/** A chart in a link. The payload is the chart itself, so this fragment is long and is never typed by hand; it stays a fragment so it never reaches a server. */
export const sharedHref = (payload: string) => `#/s/${payload}`;
/** A chart somebody sent, as a page to print, before it is kept. */
export const sharedPrintHref = (payload: string) => `${sharedHref(payload)}/print`;
export const ABOUT_HREF = "/about";
export const ROADMAP_HREF = "/roadmap";
/** Report a problem, or an idea: filed as an issue by the API, no account needed. */
export const REPORT_HREF = "/report";
export const ACCOUNT_HREF = "/account";
/** Your practice across every chart. */
export const PRACTICE_HREF = "/practice";
/** Drum words: what the words mean. */
export const WORDS_HREF = "/words";
/** Credits: whose recordings the kit plays, and the licence that asks for the credit. */
export const CREDITS_HREF = "/credits";
export const FINDER_HREF = "/find";
export const chartHref = (id: string) => `/chart/${encodeURIComponent(id)}`;
export const practiceHref = (id: string) => `${chartHref(id)}/practice`;
export const editHref = (id: string) => `${chartHref(id)}/edit`;
/** The chart as one page to print. */
export const printHref = (id: string) => `${chartHref(id)}/print`;
/** A list of charts: a bundled one by its word, or one of your own by its id. */
export const listHref = (id: string) => `/list/${encodeURIComponent(id)}`;

const CHART = /^\/chart\/([^/?#]+)(\/practice|\/edit|\/print)?\/?$/;
const LIST = /^\/list\/([^/?#]+)\/?$/;
const ACCOUNT = /^\/account\/?$/;
const ABOUT = /^\/about\/?$/;
const ROADMAP = /^\/roadmap\/?$/;
const REPORT = /^\/report\/?$/;
const MY_CHARTS = /^\/my-charts\/?$/;
const PRACTICE_ALL = /^\/practice\/?$/;
const WORDS = /^\/words\/?$/;
const CREDITS = /^\/credits\/?$/;
/** `#/s/<payload>`: base64url, so letters, digits, dash and underscore, and never a slash. */
const SHARED = /^\/s\/([A-Za-z0-9_-]+)(\/print)?\/?$/;
/** `/find`, and the four routes the wizard used, which are aliases for it now. */
const FIND = /^\/find(\/[^/?#]*)?\/?$/;

/** A path (`/chart/x`) or a hash route, old or shared (`#/chart/x`, `#/s/...`), to the screen it names. */
export function parseRoute(hash: string): Route {
  const path = hash.replace(/^#/, "");
  if (ACCOUNT.test(path)) return { screen: "account" };
  if (ABOUT.test(path)) return { screen: "about" };
  if (ROADMAP.test(path)) return { screen: "roadmap" };
  if (REPORT.test(path)) return { screen: "report" };
  if (MY_CHARTS.test(path)) return { screen: "library", focus: "mine" };
  if (PRACTICE_ALL.test(path)) return { screen: "practice_all" };
  if (WORDS.test(path)) return { screen: "words" };
  if (CREDITS.test(path)) return { screen: "credits" };
  const shared = SHARED.exec(path);
  if (shared) return shared[2] ? { screen: "shared", payload: shared[1]!, print: true } : { screen: "shared", payload: shared[1]! };
  // `/find` stopped being a screen on 18 September 2026 (M3-146): Help me choose is a view inside
  // the library's filter sheet now. The path still works, and lands on the library with the
  // questions open, because it was linked from outside the app and from a drummer's own bookmarks.
  if (FIND.test(path)) return { screen: "library", focus: "find" };
  const list = LIST.exec(path);
  if (list) {
    try {
      return { screen: "list", id: decodeURIComponent(list[1]!) };
    } catch {
      return { screen: "library" };
    }
  }
  const m = CHART.exec(path);
  if (!m) return { screen: "library" };
  try {
    const id = decodeURIComponent(m[1]!);
    if (!id) return { screen: "library" };
    if (m[2] === "/practice") return { screen: "practice", id };
    if (m[2] === "/edit") return { screen: "edit", id };
    if (m[2] === "/print") return { screen: "print", id };
    return { screen: "chart", id };
  } catch {
    return { screen: "library" };
  }
}

/** A hash the old router would have read, or the share route, which lives in the fragment for good. */
const isHashRoute = (hash: string) => /^#\//.test(hash);
const isSharedHash = (hash: string) => /^#\/s\//.test(hash);

/** Where the app is: the hash when it carries a route, else the path. */
function currentLocation(): string {
  if (typeof location === "undefined") return "";
  return isHashRoute(location.hash) ? location.hash : location.pathname;
}

/** An old `#/...` link is replaced with its path, once, so the address bar reads clean and Back behaves. */
function settleLocation(): void {
  if (typeof location === "undefined" || typeof history === "undefined") return;
  const h = location.hash;
  if (!isHashRoute(h) || isSharedHash(h)) return;
  try { history.replaceState(null, "", `${h.slice(1)}${location.search}`); } catch { /* a browser that will not: the hash still routes */ }
}

/** Fired after `navigate` moves the app, so the router and the menu hear a move the browser does not announce. */
export const ROUTE_EVENT = "barline:navigate";

/** Move to a route from code: pushed onto the history, or replaced when the move is a correction rather than a step. */
export function navigate(href: string, opts: { replace?: boolean } = {}): void {
  if (typeof location === "undefined" || typeof history === "undefined") return;
  const url = href.startsWith("#") ? `${location.pathname}${location.search}${href}` : href;
  try {
    if (opts.replace) history.replaceState(null, "", url); else history.pushState(null, "", url);
  } catch {
    location.assign(url);
    return;
  }
  window.dispatchEvent(new Event(ROUTE_EVENT));
}

let linksTaken = false;
/**
 * Take every click on a same-page link so the app moves without a page load.
 * Left alone: a link that opens elsewhere (target, download), a click with a
 * modifier key or another button, an external or absolute address, and a
 * click something else already handled.
 */
function takeLinks(): void {
  if (linksTaken || typeof document === "undefined") return;
  linksTaken = true;
  document.addEventListener("click", (e) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const a = (e.target as Element | null)?.closest?.("a[href]");
    if (!a || a.getAttribute("target") || a.hasAttribute("download")) return;
    const href = a.getAttribute("href") ?? "";
    if (!href.startsWith("/") || href.startsWith("//")) return;
    e.preventDefault();
    navigate(href);
  });
}

export function useRoute(): Route {
  const [route, setRoute] = useState<Route>(() => { settleLocation(); return parseRoute(currentLocation()); });
  useEffect(() => {
    takeLinks();
    const onChange = () => { settleLocation(); setRoute(parseRoute(currentLocation())); };
    window.addEventListener("popstate", onChange);
    window.addEventListener("hashchange", onChange);
    window.addEventListener(ROUTE_EVENT, onChange);
    return () => {
      window.removeEventListener("popstate", onChange);
      window.removeEventListener("hashchange", onChange);
      window.removeEventListener(ROUTE_EVENT, onChange);
    };
  }, []);
  return route;
}
