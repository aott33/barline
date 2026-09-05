import { useState } from "react";
import type { Chart } from "@barline/chart-schema";
import teacher from "@barline/chart-schema/fixtures/teacher-beats.chart.json";
import ghost from "@barline/chart-schema/fixtures/example-ghost-groove.chart.json";
import { ChartView } from "./ChartView";

const CHARTS = [teacher as Chart, ghost as Chart];

export function App() {
  const [i, setI] = useState(0);
  const [counts, setCounts] = useState(true);
  const [labels, setLabels] = useState(true);
  const chart = CHARTS[i]!;
  return (
    <div style={{ maxWidth: 820, margin: "0 auto", padding: 16 }}>
      <div style={{ display: "flex", gap: 12, alignItems: "baseline", flexWrap: "wrap" }}>
        <h1 style={{ fontFamily: "Georgia, serif", fontStyle: "italic", fontWeight: 400, fontSize: 28, margin: 0 }}>{chart.title}</h1>
        <select value={i} onChange={(e) => setI(Number(e.target.value))}>
          {CHARTS.map((c, k) => <option key={k} value={k}>{c.title}</option>)}
        </select>
        <label><input type="checkbox" checked={counts} onChange={(e) => setCounts(e.target.checked)} /> counts</label>
        <label><input type="checkbox" checked={labels} onChange={(e) => setLabels(e.target.checked)} /> labels</label>
      </div>
      <div style={{ marginTop: 16 }}><ChartView chart={chart} counts={counts} labels={labels} /></div>
      <p style={{ opacity: 0.7, fontSize: 13 }}>M1 chart viewer. Playback, loop and editor arrive in M4; the prototype at docs/prototype has them against the old grid model.</p>
    </div>
  );
}
