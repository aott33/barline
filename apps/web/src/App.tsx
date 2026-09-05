import { useEffect } from "react";
import { CHARTS, findChart } from "./charts";
import { LIBRARY_HREF, useRoute } from "./route";
import { Library } from "./screens/Library";
import { ChartScreen } from "./screens/ChartScreen";

export function App() {
  const route = useRoute();
  const key = route.screen === "chart" ? route.id : "library";
  useEffect(() => { window.scrollTo(0, 0); }, [key]);

  if (route.screen === "chart") {
    const chart = findChart(CHARTS, route.id);
    if (chart) return <ChartScreen key={chart.id} chart={chart} />;
    return <NotFound />;
  }
  return <Library charts={CHARTS} />;
}

function NotFound() {
  useEffect(() => { document.title = "Not found · Barline"; }, []);
  return (
    <main className="screen library">
      <header className="library__head">
        <h1 className="library__title">Barline</h1>
        <p className="muted">That chart is not in the library.</p>
      </header>
      <a className="btn" href={LIBRARY_HREF}>Back to library</a>
    </main>
  );
}
