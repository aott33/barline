import { useEffect, useState } from "react";

/**
 * Tiny hash router: `#/` is the library (or, on a first visit, the landing page), `#/about` the landing page,
 * `#/chart/<id>` a chart, `#/chart/<id>/practice` its practice history, `#/account` the account screen.
 */
export type Route = { screen: "library" } | { screen: "about" } | { screen: "chart"; id: string } | { screen: "practice"; id: string } | { screen: "account" };

export const LIBRARY_HREF = "#/";
export const ABOUT_HREF = "#/about";
export const ACCOUNT_HREF = "#/account";
export const chartHref = (id: string) => `#/chart/${encodeURIComponent(id)}`;
export const practiceHref = (id: string) => `${chartHref(id)}/practice`;

const CHART = /^\/chart\/([^/?#]+)(\/practice)?\/?$/;
const ACCOUNT = /^\/account\/?$/;
const ABOUT = /^\/about\/?$/;

export function parseRoute(hash: string): Route {
  const path = hash.replace(/^#/, "");
  if (ACCOUNT.test(path)) return { screen: "account" };
  if (ABOUT.test(path)) return { screen: "about" };
  const m = CHART.exec(path);
  if (!m) return { screen: "library" };
  try {
    const id = decodeURIComponent(m[1]!);
    if (!id) return { screen: "library" };
    return m[2] ? { screen: "practice", id } : { screen: "chart", id };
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
