import { useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import type { Chart } from "@barline/chart-schema";
import { ShapeEl } from "../chart/ShapeEl";
import { ChevronLeftIcon, ChevronRightIcon } from "../icons";
import { drumKeyRow, markRows, restRows, restsNote, signRows, type Legend, type LegendRow } from "./legend";
import { termForArticulation, termForMark, wordLabel, type Term } from "../words";
import type { Articulation } from "@barline/chart-schema";

/** Bottom sheet listing the drums, rests, marks and structural signs used in this chart, drawn on a staff. */
export function NotationHelp({ chart, onClose }: { chart: Chart; onClose(): void }) {
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => { closeRef.current?.focus(); }, []);
  const drums = useMemo(() => drumKeyRow(chart), [chart]);
  const rests = useMemo(() => restRows(chart), [chart]);
  const restsLine = useMemo(() => restsNote(chart), [chart]);
  const marks = useMemo(() => markRows(chart), [chart]);
  const signs = useMemo(() => signRows(chart), [chart]);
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
          {rests.length > 0 && (
            <div className="sheet__group">
              {/* Straight after the drums, on the coach's order: which drum, then played or not, then how it is hit,
                  then where to go next. One row per rest value with how long to wait in this chart's counting, and
                  one line for the group rather than the same glossary sentence under every row. */}
              <h3 className="sheet__group-title">Rests in this chart</h3>
              {restsLine && <p className="sheet__note key-group__note">{restsLine}</p>}
              <ul className="key-list">
                {rests.map((row) => <KeyRow key={row.label} row={row} />)}
              </ul>
            </div>
          )}
          {marks.length > 0 && (
            <div className="sheet__group">
              <h3 className="sheet__group-title">Marks in this chart</h3>
              <ul className="key-list">
                {marks.map((row, i) => <KeyRow key={`${i}-${row.label}`} row={row} />)}
              </ul>
            </div>
          )}
          {signs.length > 0 && (
            <div className="sheet__group">
              <h3 className="sheet__group-title">Signs in this chart</h3>
              <ul className="key-list">
                {signs.map((row) => <KeyRow key={row.label} row={row} />)}
              </ul>
            </div>
          )}
        </div>
      </div>
    </>
  );
}


/** The word behind a mark the Key draws, so the picture and what it means sit together (M3-48). */
function meaningOf(label: string): Term | null {
  const art = Object.entries(ART_FOR_LABEL).find(([l]) => l === label)?.[1];
  return (art ? termForArticulation(art) : null) ?? termForMark(label);
}

/** The Key's own labels back to the articulation they draw, so a mark can find its word. */
const ART_FOR_LABEL: Record<string, Articulation> = {
  "Accent": "accent", "Ghost note": "ghost", "Flam": "flam", "Cross stick": "crossStick", "Open": "open",
};

/**
 * One mark or sign: the picture on the left, the name, what it is drawn on,
 * and what it means on the right. A list rather than a scrolling row, because
 * a sentence does not fit under a 120px column.
 */
function KeyRow({ row }: { row: LegendRow }) {
  const term = meaningOf(row.label);
  return (
    <li className="key-row">
      <span className="key-row__art"><LegendSvg legend={row.legend} label={row.muted ? `${row.label}, ${row.muted}` : row.label} /></span>
      <span className="key-row__body">
        <span className="key-row__label">{wordLabel(row.label)}</span>
        <span className="key-row__muted">{row.muted}</span>
        {term && <span className="key-row__meaning">{term.line}</span>}
      </span>
    </li>
  );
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
