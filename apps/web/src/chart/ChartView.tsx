import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { MouseEvent as RMouseEvent, MutableRefObject, PointerEvent as RPointerEvent } from "react";
import type { Chart } from "@barline/chart-schema";
import { engrave, type BarBox } from "barline-engrave";
import type { LoopRange, PlayheadFrame } from "../playback";
import { ShapeEl } from "./ShapeEl";
import { barAt, loopLabel, loopSpans, moveLoopEnd, nearestBar, type LoopEnd } from "./loop";

/** Narrowest engraving; below this the surface scrolls horizontally instead of clipping. */
export const MIN_WIDTH = 320;
/** Height the host keeps before the first measurement, so the page does not jump when the chart appears. */
const PLACEHOLDER_H = 240;
const PILL_W = 12, PILL_H = 36, HIT_W = 44;

/** Where the transport's animation frames go; ChartView fills it so the playhead never passes through React state. */
export type FrameSink = MutableRefObject<((f: PlayheadFrame | null) => void) | null>;

export interface ChartViewProps {
  chart: Chart;
  counts: boolean;
  labels: boolean;
  barNumbers: boolean;
  loop: LoopRange | null;
  selected: number | null;
  /** Chart bar index sounding now; -1 when idle or counting in. */
  currentBar: number;
  playing: boolean;
  onTapBar(bar: number): void;
  onLoopChange(loop: LoopRange): void;
  frameSink: FrameSink;
}

/**
 * Measures its host, then engraves at that width. The first pass renders the
 * host empty (with a placeholder height) so there is one engrave per mount,
 * not one at MIN_WIDTH and another after measuring.
 */
export function ChartView(props: ChartViewProps) {
  const host = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState<number | null>(null);

  // First measurement before paint, then follow resizes.
  useLayoutEffect(() => {
    const el = host.current;
    if (!el) return;
    const measure = () => setWidth(Math.max(MIN_WIDTH, Math.floor(el.clientWidth)));
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  return (
    <div ref={host} className="chart-view" style={width === null ? { minHeight: PLACEHOLDER_H } : undefined}>
      {width !== null && <EngravedChart {...props} width={width} />}
    </div>
  );
}

function EngravedChart({ chart, counts, labels, barNumbers, loop, selected, currentBar, playing, onTapBar, onLoopChange, frameSink, width }: ChartViewProps & { width: number }) {
  const svgRef = useRef<SVGSVGElement>(null);
  const playhead = useRef<SVGRectElement>(null);

  const engraved = useMemo(() => engrave(chart, { width, counts, labels, barNumbers }), [chart, width, counts, labels, barNumbers]);
  const { boxes, shapes, height } = engraved;
  // The engraver may return a page wider than the container when a bar cannot
  // fit at legible spacing; the surface then scrolls sideways instead of clipping.
  const pageW = engraved.width;

  // Playhead: moved imperatively from the transport's frame callback.
  useEffect(() => {
    frameSink.current = (f) => {
      const r = playhead.current;
      if (!r) return;
      const box = f ? boxes[f.bar] : undefined;
      if (!f || !box) { r.setAttribute("visibility", "hidden"); return; }
      r.setAttribute("x", String(box.xAtNumber(f.frac) - 1));
      r.setAttribute("y", String(box.y));
      r.setAttribute("height", String(box.h));
      r.setAttribute("visibility", "visible");
    };
    return () => { frameSink.current = null; };
  }, [boxes, frameSink]);

  // Keep the sounding system in view above whatever fixed chrome covers the bottom of the
  // viewport: the dock, and on phone the floating toolbar pill that sits above it.
  useEffect(() => {
    if (!playing || currentBar < 0) return;
    const box = boxes[currentBar];
    const svg = svgRef.current;
    if (!box || !svg) return;
    const rect = svg.getBoundingClientRect();
    const scale = rect.height / Math.max(1, height);
    const top = rect.top + box.y * scale;
    const bottom = top + box.h * scale;
    let limit = window.innerHeight;
    for (const sel of ["[data-dock]", "[data-toolbar]"]) {
      const el = document.querySelector<HTMLElement>(sel);
      if (el && getComputedStyle(el).position !== "static") limit = Math.min(limit, el.getBoundingClientRect().top);
    }
    if (top >= 72 && bottom <= limit - 12) return;
    const reduce = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({ top: window.scrollY + top - 88, behavior: reduce ? "auto" : "smooth" });
  }, [playing, currentBar, boxes, height]);

  const toSvg = (clientX: number, clientY: number) => {
    const r = svgRef.current!.getBoundingClientRect();
    return { x: (clientX - r.left) * (pageW / Math.max(1, r.width)), y: (clientY - r.top) * (height / Math.max(1, r.height)) };
  };

  // Loop handle dragging with pointer capture; a drag or handle tap swallows the click that follows.
  const drag = useRef<{ end: LoopEnd; id: number } | null>(null);
  const suppressClick = useRef(false);
  const onHandleDown = (end: LoopEnd) => (ev: RPointerEvent<SVGGElement>) => {
    ev.stopPropagation();
    ev.preventDefault();
    try { ev.currentTarget.setPointerCapture(ev.pointerId); } catch { /* not all pointers can be captured */ }
    drag.current = { end, id: ev.pointerId };
    suppressClick.current = true;
  };
  const onHandleMove = (ev: RPointerEvent<SVGGElement>) => {
    const d = drag.current;
    if (!d || !loop || ev.pointerId !== d.id) return;
    const { x, y } = toSvg(ev.clientX, ev.clientY);
    const bar = nearestBar(boxes, x, y);
    if (bar === null) return;
    const next = moveLoopEnd(loop, d.end, bar);
    d.end = next.end;
    if (next.loop.a !== loop.a || next.loop.b !== loop.b) onLoopChange(next.loop);
  };
  const onHandleUp = (ev: RPointerEvent<SVGGElement>) => {
    if (drag.current?.id !== ev.pointerId) return;
    drag.current = null;
    try { ev.currentTarget.releasePointerCapture(ev.pointerId); } catch { /* already released */ }
    // The click event, if any, is dispatched before this timeout runs.
    setTimeout(() => { suppressClick.current = false; }, 0);
  };
  const onClick = (ev: RMouseEvent<SVGSVGElement>) => {
    if (suppressClick.current) return;
    const { x, y } = toSvg(ev.clientX, ev.clientY);
    const bar = barAt(boxes, x, y);
    if (bar !== null) onTapBar(bar);
  };

  const spans = loop ? loopSpans(boxes, loop) : [];
  const cur = currentBar >= 0 ? boxes[currentBar] : undefined;
  const sel = selected !== null ? boxes[selected] : undefined;
  const startBox = loop ? boxes[loop.a] : undefined;
  const endBox = loop ? boxes[loop.b] : undefined;
  const label = `${chart.title}: ${boxes.length} bars of drum notation${loop ? `, looping ${loopLabel(loop)}` : ""}`;

  return (
    <svg ref={svgRef} className="chart-svg" width={pageW} height={height} viewBox={`0 0 ${pageW} ${height}`} role="img" aria-label={label} onClick={onClick}>
      {spans.map((s, i) => <rect key={i} className="loop-tint" x={s.x} y={s.y} width={s.w} height={s.h} rx={6} />)}
      {cur && <rect className="bar-current" x={cur.x} y={cur.y} width={cur.w} height={cur.h} rx={4} />}
      {sel && <rect className="bar-selected" x={sel.x + 1} y={sel.y + 1} width={sel.w - 2} height={sel.h - 2} rx={6} />}
      {shapes.map((s, i) => <ShapeEl key={i} s={s} />)}
      <rect ref={playhead} className="playhead" x={0} y={0} width={2} height={0} rx={1} visibility="hidden" />
      {startBox && <Handle end="a" x={startBox.x} box={startBox} onDown={onHandleDown("a")} onMove={onHandleMove} onUp={onHandleUp} />}
      {endBox && <Handle end="b" x={endBox.x + endBox.w} box={endBox} onDown={onHandleDown("b")} onMove={onHandleMove} onUp={onHandleUp} />}
    </svg>
  );
}

interface HandleProps {
  end: LoopEnd;
  x: number;
  box: BarBox;
  onDown(ev: RPointerEvent<SVGGElement>): void;
  onMove(ev: RPointerEvent<SVGGElement>): void;
  onUp(ev: RPointerEvent<SVGGElement>): void;
}

/**
 * Amber grab pill on a loop edge, spanning the system, with a 44px-wide hit area.
 * The hit area leans into the chart (right of a start handle, left of an end
 * handle) so the full 44px stays inside the SVG when the loop touches a system edge.
 */
function Handle({ end, x, box, onDown, onMove, onUp }: HandleProps) {
  const cy = box.staffTop + 18;
  const hitTop = Math.min(box.y, cy - 30);
  const hitH = Math.max(box.y + box.h, cy + 30) - hitTop;
  const hitX = end === "a" ? x - 14 : x - (HIT_W - 14);
  return (
    <g className="loop-handle" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
      <line className="loop-handle__line" x1={x} y1={box.y} x2={x} y2={box.y + box.h} />
      <rect className="loop-handle__pill" x={x - PILL_W / 2} y={cy - PILL_H / 2} width={PILL_W} height={PILL_H} rx={PILL_W / 2} />
      <line className="loop-handle__grip" x1={x} y1={cy - 7} x2={x} y2={cy + 7} />
      <rect className="loop-handle__hit" x={hitX} y={hitTop} width={HIT_W} height={hitH} />
    </g>
  );
}
