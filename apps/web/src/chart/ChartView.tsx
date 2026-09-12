import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { MouseEvent as RMouseEvent, MutableRefObject, PointerEvent as RPointerEvent } from "react";
import type { Chart } from "@barline/chart-schema";
import { barContexts, engrave, type BarBox, placeVoice, type Frac } from "barline-engrave";
import type { LoopRange, PlayheadFrame } from "../playback";
import { ShapeEl } from "./ShapeEl";
import { barAt, loopEdgeX, loopLabel, loopSpans, moveLoopEnd, nearestBeatBoundary, playheadX, sameLoop, type LoopEnd } from "./loop";
import { systemToShow } from "./follow";
import { TURN_EARLY_DEFAULT_MS } from "../settings";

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
  /** Seconds before a bar on another system starts that the view turns to that system; the default second where there is no setting to read. */
  turnEarly?: number;
  onTapBar(bar: number): void;
  onLoopChange(loop: LoopRange): void;
  frameSink: FrameSink;
  /**
   * Bars still to check (photo import): a flat band behind each, the
   * teacher's highlighter, drawn under everything else so the open bar's
   * dashed box sits on top of it. Only the editor passes this; the chart
   * screen and the shared view never mark a doubt. The notation expert's
   * ruling of 11 September 2026.
   */
  marked?: readonly number[];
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

const NO_MARKS: readonly number[] = [];

function EngravedChart({ chart, counts, labels, barNumbers, loop, selected, currentBar, playing, turnEarly, onTapBar, onLoopChange, frameSink, width, marked = NO_MARKS }: ChartViewProps & { width: number }) {
  const svgRef = useRef<SVGSVGElement>(null);
  const playhead = useRef<SVGRectElement>(null);

  const engraved = useMemo(() => engrave(chart, { width, counts, labels, barNumbers }), [chart, width, counts, labels, barNumbers]);
  // Time signature per bar, for snapping loop handles to beat groups.
  const ctx = useMemo(() => barContexts(chart), [chart]);
  // Exact note onsets per bar, so loop edges are drawn between notes rather than through a notehead.
  const onsets = useMemo<Frac[][]>(
    () => chart.bars.map((b) => b.voices.flatMap((v) => placeVoice(v).filter((p) => !p.rest && p.notes.length > 0).map((p) => p.pos))),
    [chart],
  );
  const { boxes, shapes, height } = engraved;
  // The engraver may return a page wider than the container when a bar cannot
  // fit at legible spacing; the surface then scrolls sideways instead of clipping.
  const pageW = engraved.width;

  // Scroll a system into view above whatever fixed chrome covers the bottom of the
  // viewport: the dock, and on phone the floating toolbar pill that sits above it.
  const reveal = (box: BarBox) => {
    const svg = svgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    const scale = rect.height / Math.max(1, height);
    const top = rect.top + box.y * scale;
    const bottom = top + box.h * scale;
    let limit = window.innerHeight;
    for (const sel of ["[data-dock]", "[data-toolbar]"]) {
      const el = document.querySelector<HTMLElement>(sel);
      if (!el || getComputedStyle(el).position === "static") continue;
      const r = el.getBoundingClientRect();
      if (r.height === 0) continue; // hidden in this layout, for example the toolbar in compact landscape
      limit = Math.min(limit, r.top);
    }
    // The layout says how much headroom to leave above the system (less when the title is a single line).
    const margin = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--scroll-margin")) || 88;
    if (top >= margin - 16 && bottom <= limit - 12) return;
    const reduce = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({ top: window.scrollY + top - margin, behavior: reduce ? "auto" : "smooth" });
  };

  // Playhead: moved imperatively from the transport's frame callback. The same frames say
  // which bar plays next and how soon, so the system it sits on is revealed that early rather
  // than after its beat 1 (once per system, so a smooth scroll is asked for once, not sixty
  // times a second). The lead is read through a ref so a change mid-play needs no new sink.
  const shown = useRef(-1);
  const early = useRef(turnEarly ?? TURN_EARLY_DEFAULT_MS / 1000);
  early.current = turnEarly ?? TURN_EARLY_DEFAULT_MS / 1000;
  useEffect(() => {
    frameSink.current = (f) => {
      const r = playhead.current;
      if (!r) return;
      const box = f ? boxes[f.bar] : undefined;
      if (!f || !box) { r.setAttribute("visibility", "hidden"); shown.current = -1; return; }
      r.setAttribute("x", String(playheadX(box, f.bar, f.frac, loop, ctx, onsets) - 1));
      r.setAttribute("y", String(box.y));
      r.setAttribute("height", String(box.h));
      r.setAttribute("visibility", "visible");
      const show = systemToShow(f, boxes, early.current);
      if (show !== shown.current) { shown.current = show; reveal(boxes[show]!); }
    };
    return () => { frameSink.current = null; };
  }, [boxes, height, frameSink, loop?.a, loop?.b, loop?.aBeat, loop?.bBeat, ctx, onsets]);

  // Keep the sounding system in view when the bar changes by other means: a tap on a bar, a
  // loop moved while playing, or a layout that changed under the playhead.
  useEffect(() => {
    if (!playing || currentBar < 0) return;
    const box = boxes[currentBar];
    if (box) reveal(box);
  }, [playing, currentBar, boxes, height]);

  const toSvg = (clientX: number, clientY: number) => {
    const r = svgRef.current!.getBoundingClientRect();
    return { x: (clientX - r.left) * (pageW / Math.max(1, r.width)), y: (clientY - r.top) * (height / Math.max(1, r.height)) };
  };

  // Loop handle dragging with pointer capture; a drag or handle tap swallows the click that follows.
  const drag = useRef<{ end: LoopEnd; id: number } | null>(null);
  const suppressClick = useRef(false);
  const onHandleDown = (end: LoopEnd) => (ev: RPointerEvent<HTMLDivElement>) => {
    ev.stopPropagation();
    ev.preventDefault();
    try { ev.currentTarget.setPointerCapture(ev.pointerId); } catch { /* not all pointers can be captured */ }
    drag.current = { end, id: ev.pointerId };
    suppressClick.current = true;
  };
  const onHandleMove = (ev: RPointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || !loop || ev.pointerId !== d.id) return;
    const { x, y } = toSvg(ev.clientX, ev.clientY);
    const to = nearestBeatBoundary(boxes, ctx, x, y);
    if (!to) return;
    const next = moveLoopEnd(loop, d.end, to, ctx);
    d.end = next.end;
    if (!sameLoop(next.loop, loop)) onLoopChange(next.loop);
  };
  const onHandleUp = (ev: RPointerEvent<HTMLDivElement>) => {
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

  const spans = loop ? loopSpans(boxes, loop, ctx, onsets) : [];
  const cur = currentBar >= 0 ? boxes[currentBar] : undefined;
  const sel = selected !== null ? boxes[selected] : undefined;
  const startBox = loop ? boxes[loop.a] : undefined;
  const endBox = loop ? boxes[loop.b] : undefined;
  // Handles sit on the bar line for a whole bar, on the beat line when the loop is trimmed to beats.
  const startX = loop && startBox ? loopEdgeX(startBox, "a", loop, ctx, onsets) : 0;
  const endX = loop && endBox ? loopEdgeX(endBox, "b", loop, ctx, onsets) : 0;
  const startName = loop ? `bar ${loop.a + 1}${loop.aBeat ? `, beat ${loop.aBeat + 1}` : ""}` : "";
  const endName = loop ? `bar ${loop.b + 1}${loop.bBeat ? `, beat ${loop.bBeat}` : ""}` : "";
  const label = `${chart.title}: ${boxes.length} bars of drum notation${loop ? `, looping ${loopLabel(loop)}` : ""}${marked.length ? `, ${marked.length} ${marked.length === 1 ? "bar" : "bars"} still to check` : ""}`;

  return (
    <div className="chart-stage" style={{ width: pageW, height }}>
      <svg ref={svgRef} className="chart-svg" width={pageW} height={height} viewBox={`0 0 ${pageW} ${height}`} role="img" aria-label={label} onClick={onClick}>
        {marked.map((i) => { const b = boxes[i]; return b ? <rect key={`check-${i}`} className="bar-check" x={b.x} y={b.y} width={b.w} height={b.h} rx={4} /> : null; })}
        {spans.map((s, i) => <rect key={i} className="loop-tint" x={s.x} y={s.y} width={s.w} height={s.h} rx={6} />)}
        {cur && <rect className="bar-current" x={cur.x} y={cur.y} width={cur.w} height={cur.h} rx={4} />}
        {sel && <rect className="bar-selected" x={sel.x + 1} y={Math.max(0, sel.y - 16)} width={sel.w - 2} height={sel.h - 2 + Math.min(16, sel.y)} rx={6} />}
        {shapes.map((s, i) => <ShapeEl key={i} s={s} />)}
        <rect ref={playhead} className="playhead" x={0} y={0} width={2} height={0} rx={1} visibility="hidden" />
        {startBox && <HandleMark x={startX} box={startBox} />}
        {endBox && <HandleMark x={endX} box={endBox} />}
      </svg>
      {/* Grab areas are HTML, not SVG: mobile browsers only honour touch-action on HTML elements,
          so a finger on an SVG handle would scroll the page and cancel the drag. */}
      {loop && startBox && <Grab end="a" x={startX} box={startBox} name={startName} onDown={onHandleDown("a")} onMove={onHandleMove} onUp={onHandleUp} />}
      {loop && endBox && <Grab end="b" x={endX} box={endBox} name={endName} onDown={onHandleDown("b")} onMove={onHandleMove} onUp={onHandleUp} />}
    </div>
  );
}

/** Geometry shared by the drawn handle and its grab area. */
function handleGeometry(end: LoopEnd, x: number, box: BarBox) {
  const cy = box.staffTop + 18;
  const hitTop = Math.min(box.y, cy - 30);
  const hitH = Math.max(box.y + box.h, cy + 30) - hitTop;
  // The hit area leans into the chart (right of a start handle, left of an end
  // handle) so the full 44px stays inside the page when the loop touches an edge.
  const hitX = end === "a" ? x - 14 : x - (HIT_W - 14);
  return { cy, hitTop, hitH, hitX };
}

/** Amber line and grab pill drawn on a loop edge, spanning the system. Visual only; see Grab. */
function HandleMark({ x, box }: { x: number; box: BarBox }) {
  const cy = box.staffTop + 18;
  return (
    <g className="loop-handle" aria-hidden="true">
      <line className="loop-handle__line" x1={x} y1={box.y} x2={x} y2={box.y + box.h} />
      <rect className="loop-handle__pill" x={x - PILL_W / 2} y={cy - PILL_H / 2} width={PILL_W} height={PILL_H} rx={PILL_W / 2} />
      <line className="loop-handle__grip" x1={x} y1={cy - 7} x2={x} y2={cy + 7} />
    </g>
  );
}

interface GrabProps {
  end: LoopEnd;
  x: number;
  box: BarBox;
  /** Where the handle sits, for the accessible name: "bar 3" or "bar 3, beat 2". */
  name: string;
  onDown(ev: RPointerEvent<HTMLDivElement>): void;
  onMove(ev: RPointerEvent<HTMLDivElement>): void;
  onUp(ev: RPointerEvent<HTMLDivElement>): void;
}

/** 44px-wide HTML grab area over a loop handle. Positioned in SVG units, which equal CSS pixels here. */
function Grab({ end, x, box, name, onDown, onMove, onUp }: GrabProps) {
  const { hitTop, hitH, hitX } = handleGeometry(end, x, box);
  return (
    <div
      className="loop-grab"
      role="button"
      aria-label={`${end === "a" ? "Loop start" : "Loop end"}, ${name}. Drag to move; it snaps to beats.`}
      style={{ left: hitX, top: hitTop, width: HIT_W, height: hitH }}
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={onUp}
    />
  );
}
