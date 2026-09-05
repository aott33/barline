import { useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import type { Chart } from "@barline/chart-schema";
import { ShapeEl } from "../chart/ShapeEl";
import { ChevronLeftIcon, ChevronRightIcon } from "../icons";
import { drumKeyRow, marksExcerpt, type Legend } from "./legend";

/** Bottom sheet listing the drums and marks used in this chart, drawn on a staff. */
export function NotationHelp({ chart, onClose }: { chart: Chart; onClose(): void }) {
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => { closeRef.current?.focus(); }, []);
  const drums = useMemo(() => drumKeyRow(chart), [chart]);
  const marks = useMemo(() => marksExcerpt(chart), [chart]);
  const notes = useMemo(() => readingNotes(chart), [chart]);
  const drumNames = drums.labels.map((l) => l.lines.join(" ")).join(", ");

  return (
    <>
      <div className="scrim" onClick={onClose} aria-hidden="true" />
      <div className="sheet" role="dialog" aria-modal="true" aria-labelledby="help-title">
        <div className="sheet__head">
          <h2 id="help-title" className="sheet__title">Notation help</h2>
          <button ref={closeRef} type="button" className="btn btn--quiet" onClick={onClose}>Close</button>
        </div>
        <div className="sheet__body">
          <div className="sheet__group">
            <h3 className="sheet__group-title">Drums in this chart</h3>
            <ScrollRow label="drum key">
              <LegendSvg legend={drums} label={`Drum key: ${drumNames}`} />
            </ScrollRow>
          </div>
          {marks && (
            <div className="sheet__group">
              <h3 className="sheet__group-title">Marks in this chart</h3>
              <ScrollRow label="marks">
                <LegendSvg legend={marks} label={`Marks: ${marks.labels.map((l) => `${l.lines.join(" ")}, ${l.muted ?? ""}`).join("; ")}`} />
              </ScrollRow>
            </div>
          )}
          <p className="sheet-note sheet__note">{notes.join(" ")}</p>
        </div>
      </div>
    </>
  );
}

/** Plain-language reading notes, including only the signs this chart actually uses. */
function readingNotes(chart: Chart): string[] {
  const out = ["Cymbals and hi-hat take x heads at the top of the staff; drums take round heads."];
  if (chart.bars.some((b) => b.simile)) out.push("A slash between two dots means play the previous bar again.");
  if (chart.bars.some((b) => b.repeatStart || b.repeatEnd)) out.push("Repeat dots mark a section to play again; the number after x says how many times in total.");
  out.push("Bar numbers sit at the top-left of each bar.");
  return out;
}

/**
 * A horizontally scrolling row that fades at whichever edge still hides content
 * and offers a nudge button there, so nothing is ever silently cut off.
 */
function ScrollRow({ label, children }: { label: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ left: false, right: false });

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => {
      const left = el.scrollLeft > 2;
      const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 2;
      setEdges((p) => (p.left === left && p.right === right ? p : { left, right }));
    };
    update();
    el.addEventListener("scroll", update, { passive: true });
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(update);
    ro?.observe(el);
    return () => { el.removeEventListener("scroll", update); ro?.disconnect(); };
  }, []);

  const nudge = (dir: -1 | 1) => {
    const el = ref.current;
    if (!el) return;
    const reduce = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollBy({ left: dir * el.clientWidth * 0.8, behavior: reduce ? "auto" : "smooth" });
  };

  return (
    <div className={"scroll-row" + (edges.left ? " has-left" : "") + (edges.right ? " has-right" : "")}>
      <div ref={ref} className="scroll-x">{children}</div>
      {edges.left && (
        <button type="button" className="scroll-row__nudge scroll-row__nudge--left" aria-label={`Scroll ${label} left`} onClick={() => nudge(-1)}>
          <span><ChevronLeftIcon /></span>
        </button>
      )}
      {edges.right && (
        <button type="button" className="scroll-row__nudge scroll-row__nudge--right" aria-label={`Scroll ${label} right`} onClick={() => nudge(1)}>
          <span><ChevronRightIcon /></span>
        </button>
      )}
    </div>
  );
}

function LegendSvg({ legend, label }: { legend: Legend; label: string }) {
  return (
    <svg width={legend.width} height={legend.height} viewBox={`0 0 ${legend.width} ${legend.height}`} role="img" aria-label={label}>
      <g transform={`translate(${legend.dx} 0)`}>
        {legend.shapes.map((s, i) => <ShapeEl key={i} s={s} />)}
      </g>
      {legend.labels.map((l, i) => (
        <text key={i} className="legend-label" x={l.x} y={l.y} textAnchor="middle">
          {l.lines.map((line, k) => <tspan key={k} x={l.x} dy={k === 0 ? 0 : 14}>{line}</tspan>)}
          {l.muted && <tspan className="legend-label--muted" x={l.x} dy={14}>{l.muted}</tspan>}
        </text>
      ))}
    </svg>
  );
}
