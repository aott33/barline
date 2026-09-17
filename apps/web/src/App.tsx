import { Component, useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import type { Chart } from "@barline/chart-schema";
import { CHARTS, findChart } from "./charts";
import { isFirstVisit } from "./firstRun";
import { readMyChart } from "./myCharts";
import { LIBRARY_HREF, REPORT_HREF, useRoute, type Route, navigate } from "./route";
import { safeStorage, subscribeSettings, touchDevice } from "./settings";
import { Library } from "./screens/Library";
import { Finder } from "./screens/Finder";
import { Landing } from "./screens/Landing";
import { Roadmap } from "./screens/Roadmap";
import { ReportScreen } from "./screens/ReportScreen";
import { noteError, noteScreen } from "./diagnostics";
import { SharedScreen } from "./screens/SharedScreen";
import { ChartScreen } from "./screens/ChartScreen";
import { PrintScreen, printBack } from "./screens/PrintScreen";
import { EditorScreen } from "./editor/EditorScreen";
import { PracticeScreen } from "./screens/PracticeScreen";
import { PracticeAllScreen } from "./screens/PracticeAllScreen";
import { ListScreen } from "./screens/ListScreen";
import { findList } from "./lists";
import { WordsScreen } from "./screens/WordsScreen";
import { CreditsScreen } from "./screens/CreditsScreen";
import { Account } from "./screens/Account";
import { AppBar } from "./nav/AppBar";

/**
 * A screen that throws is a blank page without this, and a chart that arrives
 * by link is anonymous input. The boundary catches the throw, says so in one
 * line, and offers the library; the rest of the app is untouched. Keyed on the
 * route so the next screen gets a fresh start.
 */
export class ScreenBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError(): { failed: boolean } { return { failed: true }; }
  // Kept for the report screen, so "Report this" carries what broke without the person retyping it.
  componentDidCatch(error: unknown) { noteError(error); }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <main className="screen empty">
        <p>This screen could not be shown. The chart may be one Bar Line cannot draw.</p>
        <p className="empty__actions"><a className="btn btn--primary" href={LIBRARY_HREF}>Back to the library</a><a className="btn" href={REPORT_HREF}>Report this</a></p>
      </main>
    );
  }
}

export function App() {
  const route = useRoute();
  const key = "id" in route ? `${route.screen}:${route.id}` : route.screen;
  return <ScreenBoundary key={key}><Routed /></ScreenBoundary>;
}

function Routed() {
  const route = useRoute();
  const storage = useMemo(() => safeStorage(), []);
  // Open Bar Line was tapped, or a link in the landing page's menu followed: `/` is the library from now on, even where storage cannot remember it.
  const [opened, setOpened] = useState(false);
  const settle = useCallback(() => {
    touchDevice(storage);
    setOpened(true);
  }, [storage]);
  const open = useCallback(() => {
    settle();
    navigate(LIBRARY_HREF);
  }, [settle]);

  const key = "id" in route ? `${route.screen}:${route.id}` : route.screen;
  useEffect(() => {
    window.scrollTo(0, 0);
    // The screen a report is about is the one before the report screen, so that one is not noted.
    if (route.screen !== "report") noteScreen(...describeRoute(route));
  }, [key, opened]);

  if (route.screen === "chart" || route.screen === "practice" || route.screen === "edit" || route.screen === "print") return <ChartRoute key={route.id} screen={route.screen} id={route.id} />;
  if (route.screen === "account") return <Account charts={CHARTS} />;
  if (route.screen === "practice_all") return <PracticeAllScreen charts={CHARTS} />;
  if (route.screen === "list") return <ListScreen key={route.id} id={route.id} charts={CHARTS} />;
  if (route.screen === "words") return <WordsScreen />;
  if (route.screen === "credits") return <CreditsScreen />;
  if (route.screen === "finder") return <Finder charts={CHARTS} />;
  if (route.screen === "about") return <Landing back onOpen={open} />;
  if (route.screen === "roadmap") return <Roadmap />;
  if (route.screen === "report") return <ReportScreen />;
  if (route.screen === "shared") return <SharedScreen payload={route.payload} print={route.print} />;
  // The landing page is what a first-time visitor sees at the root; anyone with app data or a session lands in the library.
  if (!opened && isFirstVisit(storage)) return <Landing onOpen={open} onLeave={settle} />;
  return <Library charts={CHARTS} focus={route.focus} />;
}

/** A route in words for a report: the screen, and the chart by title when it is a catalogue one. A chart of your own is named as that, never by its contents. */
export function describeRoute(route: Route): [string, string] {
  if (route.screen === "list") return ["list", findList(route.id)?.name ?? "a list no longer here"];
  if ("id" in route) {
    const found = findChart(CHARTS, route.id);
    return [route.screen, found ? found.title : "one of your own charts"];
  }
  return [route.screen === "library" && route.focus === "mine" ? "my charts" : route.screen, ""];
}

/**
 * The chart at an id: the catalogue first, then the charts the drummer wrote
 * (`barline.charts.v1`), so a private chart opens at `/chart/<id>` like any
 * other and the dock, the per-chart settings, the heart and the practice
 * history all keep working by id. The store is watched while the screen is
 * open, so a chart the account changed or deleted on another device is
 * followed here too.
 */
function ChartRoute({ screen, id }: { screen: "chart" | "practice" | "edit" | "print"; id: string }) {
  const catalogue = findChart(CHARTS, id);
  const [own, setOwn] = useState(() => (catalogue ? null : readMyChart(safeStorage(), id)));
  useEffect(() => {
    if (catalogue) return;
    setOwn(readMyChart(safeStorage(), id));
    return subscribeSettings((change) => {
      if (change.kind === "chart_doc" && change.id === id) setOwn(readMyChart(safeStorage(), id));
    });
  }, [catalogue, id]);
  const chart: Chart | undefined = catalogue ?? own?.chart;
  if (!chart) return <NotFound />;
  if (screen === "edit") return <EditorScreen chart={chart} mine={!catalogue} />;
  if (screen === "print") return <PrintScreen chart={chart} back={printBack(chart)} />;
  return screen === "chart" ? <ChartScreen chart={chart} mine={!catalogue} /> : <PracticeScreen chart={chart} />;
}

function NotFound() {
  useEffect(() => { document.title = "Not found · Bar Line"; }, []);
  return (
    <main className="screen library">
      <AppBar here="library" />
      <p className="muted">That chart is not in the library.</p>
      <a className="btn not-found__back" href={LIBRARY_HREF}>Back to library</a>
    </main>
  );
}
