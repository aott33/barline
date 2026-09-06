import { useCallback, useEffect, useMemo, useState } from "react";
import { CHARTS, findChart } from "./charts";
import { isFirstVisit } from "./firstRun";
import { LIBRARY_HREF, useRoute } from "./route";
import { safeStorage, touchDevice } from "./settings";
import { Library } from "./screens/Library";
import { Landing } from "./screens/Landing";
import { ChartScreen } from "./screens/ChartScreen";
import { PracticeScreen } from "./screens/PracticeScreen";
import { Account } from "./screens/Account";

export function App() {
  const route = useRoute();
  const storage = useMemo(() => safeStorage(), []);
  // Open Barline was tapped on this page: `#/` is the library from now on, even where storage cannot remember it.
  const [opened, setOpened] = useState(false);
  const open = useCallback(() => {
    touchDevice(storage);
    setOpened(true);
    location.hash = LIBRARY_HREF;
  }, [storage]);

  const key = route.screen === "chart" || route.screen === "practice" ? `${route.screen}:${route.id}` : route.screen;
  useEffect(() => { window.scrollTo(0, 0); }, [key, opened]);

  if (route.screen === "chart" || route.screen === "practice") {
    const chart = findChart(CHARTS, route.id);
    if (!chart) return <NotFound />;
    return route.screen === "chart" ? <ChartScreen key={chart.id} chart={chart} /> : <PracticeScreen key={chart.id} chart={chart} />;
  }
  if (route.screen === "account") return <Account charts={CHARTS} />;
  if (route.screen === "about") return <Landing back onOpen={open} />;
  // The landing page is what a first-time visitor sees at the root; anyone with app data or a session lands in the library.
  if (!opened && isFirstVisit(storage)) return <Landing onOpen={open} />;
  return <Library charts={CHARTS} />;
}

function NotFound() {
  useEffect(() => { document.title = "Not found · Barline"; }, []);
  return (
    <main className="screen library">
      <header className="library__head">
        <div className="library__head-text">
          <h1 className="library__title">Barline</h1>
          <p className="muted">That chart is not in the library.</p>
        </div>
      </header>
      <a className="btn" href={LIBRARY_HREF}>Back to library</a>
    </main>
  );
}
