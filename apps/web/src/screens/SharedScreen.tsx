import { useEffect, useMemo, useRef, useState } from "react";
import type { Chart } from "@barline/chart-schema";
import { ChartView, type FrameSink } from "../chart/ChartView";
import { loopLabel } from "../chart/loop";
import { chartMeta } from "../charts";
import { MY_CHARTS_HREF, chartHref, navigate, sharedHref, sharedPrintHref } from "../route";
import { PrintScreen } from "./PrintScreen";
import { decodeShare, type SharedChart } from "../share";
import { saveMyChart, newChartId, MY_CHARTS_CAP } from "../myCharts";
import { safeStorage, saveSettings, defaultSettings } from "../settings";
import { AppBar } from "../nav/AppBar";

/**
 * A chart somebody sent (M3-6). The chart is in the link itself, so this screen
 * fetches nothing: it decodes, checks the document against the same validator
 * that guards localStorage, and shows it.
 *
 * It is a doorway rather than a second chart screen. Keeping it is one tap, and
 * a kept chart opens in the ordinary chart screen where the loop, the tempo,
 * the transport and the practice history all already work. Building a parallel
 * screen with half of those would be the wrong kind of thrift.
 *
 * Nothing here needs an account. A chart arrives, it is read, and it is kept on
 * the device, which is the whole product signed out.
 */
export function SharedScreen({ payload, print = false }: { payload: string; print?: boolean }) {
  const [state, setState] = useState<"reading" | "bad" | SharedChart>("reading");
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    document.title = "A chart someone sent · Bar Line";
    void decodeShare(payload).then((shared) => { if (live) setState(shared ?? "bad"); });
    return () => { live = false; };
  }, [payload]);

  if (state === "reading") return <Waiting line="Opening the chart" />;
  if (state === "bad") return <Waiting line="This link does not open. Ask for a new one." />;
  // The page to print, before the chart is kept (M3-125): a parent with a link and a printer needs no account and no lesson in the app first.
  if (print) return <PrintScreen chart={state.chart} mine back={{ href: sharedHref(payload), label: "Chart" }} counts labels />;
  return <Arrived shared={state} payload={payload} problem={problem} setProblem={setProblem} />;
}

function Waiting({ line }: { line: string }) {
  return (
    <main className="screen shared">
      <AppBar back={{ href: MY_CHARTS_HREF, label: "My charts" }} sticky={false} />
      <p className="shared__note" role="status">{line}</p>
    </main>
  );
}

function Arrived({ shared, payload, problem, setProblem }: { shared: SharedChart; payload: string; problem: string | null; setProblem: (s: string | null) => void }) {
  const meta = useMemo(() => chartMeta(shared.chart), [shared.chart]);
  // Nothing plays on this screen, so the sink is only here to satisfy the shared view.
  const frameSink: FrameSink = useRef(null);
  const bpm = shared.bpm ?? meta.bpm;
  /** What the sender was practising, in the words the library already uses for it. */
  const assignment = shared.loop ? `${loopLabel(shared.loop)} at ${meta.tempoGlyph} ${bpm}` : `${meta.tempoGlyph} ${bpm}`;

  const keep = () => {
    // A new id, because the sender's id belongs to the sender's chart. Two people
    // keeping the same link keep two charts, which is what a handed out sheet is.
    const id = newChartId();
    const chart: Chart = { ...shared.chart, id, rights: { source: "imported", status: "private" } };
    const result = saveMyChart(safeStorage(), { id, title: shared.chart.title, chart, rightsSource: "imported" });
    if (result !== "saved" && result !== "unchanged") {
      setProblem(
        result === "no_room" ? "There is no room left in this browser. Delete a chart and try again."
        : result === "full" ? `You have ${MY_CHARTS_CAP} charts, which is as many as one account holds. Delete one and save again.`
        : result === "invalid" ? "That chart could not be kept."
        : "This browser will not let Bar Line keep anything.",
      );
      return;
    }
    // The tempo and the loop travelled with the chart, so they are what it opens on.
    saveSettings(safeStorage(), id, { ...defaultSettings(meta.bpm, false), bpm, loop: shared.loop ?? null });
    navigate(chartHref(id));
  };

  return (
    <main className="screen shared">
      <AppBar back={{ href: MY_CHARTS_HREF, label: "My charts" }} sticky={false} />
      <header className="shared__head">
        <p className="shared__from">Someone sent you this chart</p>
        <h1 className="shared__title">{shared.chart.title}</h1>
        <p className="shared__meta">{meta.bars} {meta.bars === 1 ? "bar" : "bars"} · {meta.ts} · {assignment}</p>
      </header>
      <ChartView
        chart={shared.chart}
        counts
        labels
        barNumbers={false}
        loop={shared.loop ?? null}
        selected={null}
        currentBar={-1}
        playing={false}
        onTapBar={() => undefined}
        onLoopChange={() => undefined}
        frameSink={frameSink}
      />
      {shared.chart.notes && <p className="shared__notes">{shared.chart.notes}</p>}
      {problem && <p className="shared__problem" role="alert">{problem}</p>}
      <div className="shared__actions">
        <button type="button" className="btn btn--primary" onClick={keep}>Keep this chart</button>
      </div>
      <p className="shared__note">Keeping it puts it in My charts on this device, at the tempo and loop it was sent with.</p>
      <div className="shared__actions">
        <a className="btn" href={sharedPrintHref(payload)}>Print</a>
      </div>
    </main>
  );
}
