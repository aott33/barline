import { useEffect, useState } from "react";

/** Tiny hash router: `#/` is the library, `#/chart/<id>` a chart. */
export type Route = { screen: "library" } | { screen: "chart"; id: string };

export const LIBRARY_HREF = "#/";
export const chartHref = (id: string) => `#/chart/${encodeURIComponent(id)}`;

const CHART = /^\/chart\/([^/?#]+)\/?$/;

export function parseRoute(hash: string): Route {
  const path = hash.replace(/^#/, "");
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

export function navigate(href: string) {
  if (typeof location !== "undefined") location.hash = href.replace(/^#/, "");
}
