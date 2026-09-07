import { useEffect, useState } from "react";
import { FINDER_QUESTIONS } from "./finder";

/**
 * Tiny hash router: `#/` is the library (or, on a first visit, the landing page), `#/about` the landing page,
 * `#/chart/<id>` a chart, `#/chart/<id>/practice` its practice history,
 * `#/chart/<id>/edit` the editor for one of your own charts, `#/account` the account screen.
 *
 * `#/find` is the practice finder: `#/find/<question id>` is one question, one
 * per screen, and `#/find/results` the short list it leads to. The step is a
 * question id from the taxonomy, so a new question needs no route change, and
 * an unknown step falls back to the first question. Bare `#/find` carries no
 * step: the screen opens the results when answers are stored on this device
 * and the first question when they are not.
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
  /** `step` is a question id, "results", or "" for bare `#/find`. */
  | { screen: "finder"; step: string }
  | { screen: "account" };

export const LIBRARY_HREF = "#/";
export const MY_CHARTS_HREF = "#/my-charts";
export const ABOUT_HREF = "#/about";
export const ACCOUNT_HREF = "#/account";
export const FINDER_HREF = "#/find";
export const FINDER_RESULTS_STEP = "results";
export const finderStepHref = (id: string) => `${FINDER_HREF}/${id}`;
export const FINDER_RESULTS_HREF = finderStepHref(FINDER_RESULTS_STEP);
export const chartHref = (id: string) => `#/chart/${encodeURIComponent(id)}`;
export const practiceHref = (id: string) => `${chartHref(id)}/practice`;
export const editHref = (id: string) => `${chartHref(id)}/edit`;

const CHART = /^\/chart\/([^/?#]+)(\/practice|\/edit)?\/?$/;
const ACCOUNT = /^\/account\/?$/;
const ABOUT = /^\/about\/?$/;
const MY_CHARTS = /^\/my-charts\/?$/;
const FIND = /^\/find$/;
const FIND_STEP = /^\/find\/([^/?#]*)\/?$/;

/** A step the finder knows: a question id or the results. Anything else is the first question. */
const finderStep = (step: string): string =>
  step === FINDER_RESULTS_STEP || FINDER_QUESTIONS.some((q) => q.id === step) ? step : FINDER_QUESTIONS[0]?.id ?? "";

export function parseRoute(hash: string): Route {
  const path = hash.replace(/^#/, "");
  if (ACCOUNT.test(path)) return { screen: "account" };
  if (ABOUT.test(path)) return { screen: "about" };
  if (MY_CHARTS.test(path)) return { screen: "library", focus: "mine" };
  if (FIND.test(path)) return { screen: "finder", step: "" };
  const step = FIND_STEP.exec(path);
  if (step) return { screen: "finder", step: finderStep(step[1]!) };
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
