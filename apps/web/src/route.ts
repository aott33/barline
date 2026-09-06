import { useEffect, useState } from "react";

/**
 * Tiny hash router: `#/` is the library (or, on a first visit, the landing page), `#/about` the landing page,
 * `#/chart/<id>` a chart, `#/chart/<id>/practice` its practice history,
 * `#/chart/<id>/edit` the editor for one of your own charts, `#/account` the account screen.
 *
 * `#/my-charts` is the library again, opened on My charts: one screen, not two,
 * because a drummer's own charts and the catalogue are the same list of things
 * to practise and a phone has room for one library. The route only says where
 * to look first (`focus`), so the section scrolls into view and shows its empty
 * state when there is nothing there yet.
 */
export type Route =
  | { screen: "library"; focus?: "mine" }
  | { screen: "about" }
  | { screen: "chart"; id: string }
  | { screen: "practice"; id: string }
  | { screen: "edit"; id: string }
  | { screen: "account" };

export const LIBRARY_HREF = "#/";
export const MY_CHARTS_HREF = "#/my-charts";
export const ABOUT_HREF = "#/about";
export const ACCOUNT_HREF = "#/account";
export const chartHref = (id: string) => `#/chart/${encodeURIComponent(id)}`;
export const practiceHref = (id: string) => `${chartHref(id)}/practice`;
export const editHref = (id: string) => `${chartHref(id)}/edit`;

const CHART = /^\/chart\/([^/?#]+)(\/practice|\/edit)?\/?$/;
const ACCOUNT = /^\/account\/?$/;
const ABOUT = /^\/about\/?$/;
const MY_CHARTS = /^\/my-charts\/?$/;

export function parseRoute(hash: string): Route {
  const path = hash.replace(/^#/, "");
  if (ACCOUNT.test(path)) return { screen: "account" };
  if (ABOUT.test(path)) return { screen: "about" };
  if (MY_CHARTS.test(path)) return { screen: "library", focus: "mine" };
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
