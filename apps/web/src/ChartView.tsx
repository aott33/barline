import { useEffect, useMemo, useRef, useState } from "react";
import type { Chart } from "@barline/chart-schema";
import { engrave, type Shape } from "barline-engrave";

const INK = "#1A1A1A";

function ShapeEl({ s }: { s: Shape }) {
  switch (s.t) {
    case "line": return <line x1={s.x1} y1={s.y1} x2={s.x2} y2={s.y2} stroke={INK} strokeWidth={s.w} strokeLinecap="round" strokeDasharray={s.dash} />;
    case "rect": return <rect x={s.x} y={s.y} width={s.w} height={s.h} fill={INK} />;
    case "ellipse": return <ellipse cx={s.cx} cy={s.cy} rx={s.rx} ry={s.ry} transform={`rotate(${s.rot} ${s.cx} ${s.cy})`} fill={s.hollow ? "none" : INK} stroke={s.hollow ? INK : "none"} strokeWidth={1.6} />;
    case "circle": return <circle cx={s.cx} cy={s.cy} r={s.r} fill={INK} />;
    case "path": return s.fill
      ? <path d={s.d} fill={INK} stroke={s.w ? INK : "none"} strokeWidth={s.w ?? 0} strokeLinejoin="round" />
      : <path d={s.d} fill="none" stroke={INK} strokeWidth={s.w ?? 1} strokeLinecap="round" strokeLinejoin="round" />;
    case "text": return (
      <text x={s.x} y={s.y} fontSize={s.size} fontWeight={s.weight ?? 400} textAnchor={s.anchor ?? "start"} fontStyle={s.italic ? "italic" : "normal"} fill={INK}
        fontFamily={s.serif ? "Georgia, 'Times New Roman', serif" : "Helvetica, Arial, sans-serif"}>{s.s}</text>
    );
  }
}

export function ChartView({ chart, counts, labels }: { chart: Chart; counts: boolean; labels: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(360);
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver((e) => setWidth(Math.max(300, Math.floor(e[0]!.contentRect.width))));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  const e = useMemo(() => engrave(chart, { width, counts, labels }), [chart, width, counts, labels]);
  return (
    <div ref={ref} style={{ background: "#FAF9F5", borderRadius: 8, overflow: "hidden" }}>
      <svg width={width} height={e.height} viewBox={`0 0 ${width} ${e.height}`} style={{ display: "block" }}>
        {e.shapes.map((s, i) => <ShapeEl key={i} s={s} />)}
      </svg>
    </div>
  );
}
