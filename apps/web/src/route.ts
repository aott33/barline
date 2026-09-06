import { useEffect, useState } from "react";

/** Tiny hash router: `#/` is the library, `#/chart/<id>` a chart, `#/account` the account screen. */
export type Route = { screen: "library" } | { screen: "chart"; id: string } | { screen: "account" };

export const LIBRARY_HREF = "#/";
export const ACCOUNT_HREF = "#/account";
export const chartHref = (id: string) => `#/chart/${encodeURIComponent(id)}`;

const CHART = /^\/chart\/([^/?#]+)\/?$/;
const ACCOUNT = /^\/account\/?$/;

export function parseRoute(hash: string): Route {
  const path = hash.replace(/^#/, "");
  if (ACCOUNT.test(path)) return { screen: "account" };
  const m = CHART.exec(path);
  if (!m) return { screen: "library" };
  try {
    const id = decodeURIComponent(m[1]!);
    return id ? { screen: "chart", id } : { screen: "library" };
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
