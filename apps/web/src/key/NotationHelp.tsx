import { useEffect, useMemo, useRef } from "react";
import type { Chart } from "@barline/chart-schema";
import { ShapeEl } from "../chart/ShapeEl";
import { articulationExcerpt, drumKeyRow, type Legend } from "./legend";

/** Bottom sheet listing the drums and marks used in this chart, drawn on a staff. */
export function NotationHelp({ chart, onClose }: { chart: Chart; onClose(): void }) {
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => { closeRef.current?.focus(); }, []);
  const drums = useMemo(() => drumKeyRow(chart), [chart]);
  const marks = useMemo(() => articulationExcerpt(chart), [chart]);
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
            <LegendSvg legend={drums} label={`Drum key: ${drumNames}`} />
          </div>
          {marks && (
            <div className="sheet__group">
              <h3 className="sheet__group-title">Marks in this chart</h3>
              <LegendSvg legend={marks} label={`Marks: ${marks.labels.map((l) => `${l.lines.join(" ")} on ${l.muted ?? ""}`).join(", ")}`} />
            </div>
          )}
          <p className="sheet-note" style={{ padding: "0 16px" }}>
            Cymbals and hi-hat take x heads at the top of the staff; drums take round heads. Bar numbers sit at the top-left of each bar.
          </p>
        </div>
      </div>
    </>
  );
}

function LegendSvg({ legend, label }: { legend: Legend; label: string }) {
  return (
    <div className="scroll-x">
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
    </div>
  );
}
