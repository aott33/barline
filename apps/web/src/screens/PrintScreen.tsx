import { useEffect, useMemo } from "react";
import type { Chart } from "@barline/chart-schema";
import { barContexts, engrave } from "barline-engrave";
import { ShapeEl } from "../chart/ShapeEl";
import { chartMeta } from "../charts";
import { drumKeyRow } from "../key/legend";
import { AppBar } from "../nav/AppBar";
import { chartHref } from "../route";
import { defaultSettings, loadSettings, safeStorage } from "../settings";
import { PAGE_WIDTH, SYSTEM_BLEED, printBarNumbers, shapesBySystem, systemLabel, systemWindows } from "./printSheet";

/** The one line on screen above the button, in the coach's words. Not printed. */
export const PRINT_LINE = "This is what prints. Pick the paper size in the print window.";
/** The app's address on the foot of the page, so a student with the paper can find the chart on a phone. */
export const PRINT_FOOT = "barline.io";

export interface PrintSheetProps {
  chart: Chart;
  counts: boolean;
  labels: boolean;
  /** One of the drummer's own charts prints no author line: their name is not in the record, and "by you" is wrong on a student's copy. */
  mine: boolean;
}

/**
 * The chart as a page (M3-125). The same engraving the chart screen draws,
 * black on white, with nothing that only means something on a screen: no
 * dock, no playhead, no loop, no month line, no next-step card.
 *
 * Each system is its own SVG, a window onto the engraving, so the browser
 * can only break a page between systems and never through one. The header
 * is kept with the first system and the teacher's paragraph with the last,
 * so a page never opens on a bare title or ends on one with the words
 * overleaf. A chart that does not fit one page runs to a second at a system
 * boundary rather than shrinking: the notation expert ruled the staff size
 * is right for a student and stays.
 */
export function PrintSheet({ chart, counts, labels, mine }: PrintSheetProps) {
  const meta = useMemo(() => chartMeta(chart), [chart]);
  const subtitle = chart.subtitle?.trim();
  const notes = chart.notes?.trim();
  const barNumbers = printBarNumbers(chart);
  const engraved = useMemo(() => engrave(chart, { width: PAGE_WIDTH, counts, labels, barNumbers }), [chart, counts, labels, barNumbers]);
  const systems = useMemo(() => systemWindows(engraved.boxes), [engraved]);
  const perSystem = useMemo(() => shapesBySystem(engraved.shapes, systems), [engraved, systems]);
  // A handout without a key is not a handout: when the drum names are not down the left of the first system, the key row says which line is which drum.
  const key = useMemo(() => (labels ? null : drumKeyRow(chart)), [chart, labels]);
  const pageW = engraved.width;
  const bars = barContexts(chart).length;

  return (
    <article className="print-sheet" aria-label={`${chart.title}, as a page to print`}>
      <header className="print-sheet__head">
        <h1 className="print-sheet__title">{chart.title}</h1>
        {subtitle && <p className="print-sheet__subtitle">{subtitle}</p>}
        {!mine && <p className="print-sheet__author">{meta.author}</p>}
      </header>
      {key && (
        <div className="print-sheet__key">
          <svg className="print-sheet__key-svg" width={key.width} height={key.height} viewBox={`0 0 ${key.width} ${key.height}`} role="img"
            aria-label={`Drum key: ${key.labels.map((l) => l.lines.join(" ")).join(", ")}`}>
            {key.shapes.map((s, i) => <ShapeEl key={i} s={s} />)}
            {key.labels.map((l, i) => (
              <text key={i} x={l.x} y={l.y} textAnchor="middle" fontSize={11} fill="var(--ink-muted)">
                {l.lines.map((line, j) => <tspan key={j} x={l.x} dy={j === 0 ? 0 : 13}>{line}</tspan>)}
              </text>
            ))}
          </svg>
        </div>
      )}
      <div className="print-sheet__systems" data-bars={bars}>
        {systems.map((w, i) => {
          const h = w.h + 2 * SYSTEM_BLEED;
          const cls = "print-sheet__system" + (i === 0 ? " print-sheet__system--first" : "") + (i === systems.length - 1 ? " print-sheet__system--last" : "");
          return (
            <svg key={i} className={cls} width={pageW} height={h} viewBox={`0 ${w.y - SYSTEM_BLEED} ${pageW} ${h}`} role="img" aria-label={systemLabel(w, i)}>
              {perSystem[i]!.map((s, j) => <ShapeEl key={j} s={s} />)}
            </svg>
          );
        })}
      </div>
      {notes && (
        <section className="print-sheet__notes" aria-labelledby="print-notes-title">
          <h2 id="print-notes-title" className="print-sheet__notes-title">How to practice this</h2>
          <p className="print-sheet__notes-body">{notes}</p>
        </section>
      )}
      <footer className="print-sheet__foot">Bar Line · {PRINT_FOOT}</footer>
    </article>
  );
}

export interface PrintScreenProps {
  chart: Chart;
  mine: boolean;
  /** Where Back goes: the chart, or the shared chart's doorway. */
  back: { href: string; label: string };
  /** Counts and labels as the chart shows them; absent, the chart's own saved setting is read. */
  counts?: boolean;
  labels?: boolean;
}

/**
 * The print sheet with the way to print it: the app bar carrying Back, one
 * line saying what this is, and a Print button that opens the browser's own
 * print window. On screen the page is shown on paper colours so what you see
 * is what prints; in print the bar, the line and the button are not there.
 */
export function PrintScreen({ chart, mine, back, counts, labels }: PrintScreenProps) {
  // The counts and the drum names follow the chart's own setting, the same one the screen reads,
  // so a beginner chart prints with both on the way the reference render has them.
  const shown = useMemo(() => {
    if (counts !== undefined && labels !== undefined) return { counts, labels };
    const meta = chartMeta(chart);
    const beginner = (chart.tags?.difficulty ?? 9) <= 2;
    const s = loadSettings(safeStorage(), chart.id, defaultSettings(meta.bpm, false, beginner), barContexts(chart));
    return { counts: counts ?? s.counts, labels: labels ?? s.labels };
  }, [chart, counts, labels]);

  useEffect(() => { document.title = `Print ${chart.title} · Bar Line`; }, [chart.title]);

  return (
    <main className="screen print-screen">
      <AppBar back={back} />
      <div className="print-screen__bar">
        <p className="print-screen__line">{PRINT_LINE}</p>
        <button type="button" className="btn btn--primary print-screen__print" onClick={() => window.print()}>Print</button>
      </div>
      <PrintSheet chart={chart} counts={shown.counts} labels={shown.labels} mine={mine} />
    </main>
  );
}

/** Where Back goes from a chart's print page. */
export const printBack = (chart: Chart) => ({ href: chartHref(chart.id), label: "Chart" });
