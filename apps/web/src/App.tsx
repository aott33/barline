import { useEffect } from "react";
import { CHARTS, findChart } from "./charts";
import { LIBRARY_HREF, useRoute } from "./route";
import { Library } from "./screens/Library";
import { ChartScreen } from "./screens/ChartScreen";
import { PracticeScreen } from "./screens/PracticeScreen";
import { Account } from "./screens/Account";

export function App() {
  const route = useRoute();
  const key = route.screen === "chart" || route.screen === "practice" ? `${route.screen}:${route.id}` : route.screen;
  useEffect(() => { window.scrollTo(0, 0); }, [key]);

  if (route.screen === "chart" || route.screen === "practice") {
    const chart = findChart(CHARTS, route.id);
    if (!chart) return <NotFound />;
    return route.screen === "chart" ? <ChartScreen key={chart.id} chart={chart} /> : <PracticeScreen key={chart.id} chart={chart} />;
  }
  if (route.screen === "account") return <Account charts={CHARTS} />;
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
