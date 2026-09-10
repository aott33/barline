import { useEffect, useState } from "react";

/**
 * Tiny hash router: `#/` is the library (or, on a first visit, the landing page), `#/about` the landing page,
 * `#/chart/<id>` a chart, `#/chart/<id>/practice` its practice history,
 * `#/chart/<id>/edit` the editor for one of your own charts, `#/account` the account screen.
 *
 * `#/find` is the practice finder, one screen: the three questions and the
 * results together, so changing an answer is one tap from the list. It was
 * four screens once (`#/find/level`, `#/find/focus`, `#/find/genre` and
 * `#/find/results`), so anything under `/find/` still lands on the finder and
 * the screen replaces the hash with `#/find` on arrival. Someone's bookmark
 * keeps working and Back does not bounce between the two hashes.
 *
 * `#/s/<payload>` is a chart somebody sent. The chart travels in the fragment
 * rather than behind an id, so nothing is fetched and nothing is stored: a
 * fragment never reaches a server, so a chart handed to a student does not pass
 * through ours. There is no share id to expire and nothing to take down.
 *
 * `#/roadmap` is the public roadmap: what is in the app, what is being
 * written now, what comes after it, and what is only an idea. It is a page
 * about the app rather than a screen of it, so it sits beside `#/about` and is
 * reachable from the menu and from the foot of the landing page.
 *
 * `#/practice` is your practice across every chart (M3-20): what was played,
 * timed or logged, on which days, newest first, one screen instead of one
 * chart at a time. It sits beside `#/my-charts` in the menu.
 *
 * `#/words` is Drum words: every word the app uses, grouped the way a
 * beginner meets them. A page about drumming rather than a screen of the app,
 * so it sits beside `#/about` and is reached from the menu.
 *
 * `#/my-charts` is the library again, opened on Mine: one screen, not two,
 * because a drummer's own charts and the catalogue are the same list of things
 * to practice and a phone has room for one library. The route says where to look
 * first (`focus`), which the library reads as the filter it starts on, so the
 * pressed chip says which list is on screen. Tapping a chip other than Mine
 * replaces this hash with `#/`, because a route that names a list has to stop
 * naming it once that list is gone, and a stale `#/my-charts` makes the menu row
 * pointing at it do nothing. Replaced rather than pushed: Back still means back
 * to the screen before, not back through five filter taps.
 */
export type Route =
  | { screen: "library"; focus?: "mine" }
  | { screen: "shared"; payload: string }
  | { screen: "about" }
  | { screen: "roadmap" }
  | { screen: "report" }
  | { screen: "chart"; id: string }
  | { screen: "practice"; id: string }
  | { screen: "practice_all" }
  | { screen: "words" }
  | { screen: "credits" }
  | { screen: "edit"; id: string }
  | { screen: "finder" }
  | { screen: "account" };

export const LIBRARY_HREF = "#/";
export const MY_CHARTS_HREF = "#/my-charts";
/** A chart in a link. The payload is the chart itself, so this hash is long and is never typed by hand. */
export const sharedHref = (payload: string) => `#/s/${payload}`;
export const ABOUT_HREF = "#/about";
export const ROADMAP_HREF = "#/roadmap";
/** Report a problem, or an idea: filed as an issue by the API, no account needed. */
export const REPORT_HREF = "#/report";
export const ACCOUNT_HREF = "#/account";
/** Your practice across every chart. */
export const PRACTICE_HREF = "#/practice";
/** Drum words: what the words mean. */
export const WORDS_HREF = "#/words";
/** Credits: whose recordings the kit plays, and the licence that asks for the credit. */
export const CREDITS_HREF = "#/credits";
export const FINDER_HREF = "#/find";
export const chartHref = (id: string) => `#/chart/${encodeURIComponent(id)}`;
export const practiceHref = (id: string) => `${chartHref(id)}/practice`;
export const editHref = (id: string) => `${chartHref(id)}/edit`;

const CHART = /^\/chart\/([^/?#]+)(\/practice|\/edit)?\/?$/;
const ACCOUNT = /^\/account\/?$/;
const ABOUT = /^\/about\/?$/;
const ROADMAP = /^\/roadmap\/?$/;
const REPORT = /^\/report\/?$/;
const MY_CHARTS = /^\/my-charts\/?$/;
const PRACTICE_ALL = /^\/practice\/?$/;
const WORDS = /^\/words\/?$/;
const CREDITS = /^\/credits\/?$/;
/** `#/s/<payload>`: base64url, so letters, digits, dash and underscore, and never a slash. */
const SHARED = /^\/s\/([A-Za-z0-9_-]+)\/?$/;
/** `#/find`, and the four routes the wizard used, which are aliases for it now. */
const FIND = /^\/find(\/[^/?#]*)?\/?$/;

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
  if (shared) return { screen: "shared", payload: shared[1]! };
  if (FIND.test(path)) return { screen: "finder" };
  const m = CHART.exec(path);
  if (!m) return { screen: "library" };
  try {
    const id = decodeURIComponent(m[1]!);
    if (!id) return { screen: "library" };
    if (m[2] === "/practice") return { screen: "practice", id };
    if (m[2] === "/edit") return { screen: "edit", id };
    return { screen: "chart", id };
  } catch {
    return { screen: "library" };
  }
}

const currentHash = () => (typeof location === "undefined" ? "" : location.hash);

export function useRoute(): Route {
  const [route, setRoute] = useState<Route>(() => parseRoute(currentHash()));
  useEffect(() => {
    const onChange = () => setRoute(parseRoute(currentHash()));
    window.addEventListener("hashchange", onChange);
    return () => window.removeEventListener("hashchange", onChange);
  }, []);
  return route;
}
