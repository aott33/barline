import type { Shape, ShapeKind } from "barline-engrave";

/** Ink token per shape kind. A kind without an entry, or none at all, is main notation ink (heads, stems, beams, rests, clef). */
const INK: Partial<Record<ShapeKind, string>> = {
  staff: "var(--ink-staff)",
  barline: "var(--ink-barline)",
  count: "var(--ink-muted)",
  number: "var(--ink-muted)",
  label: "var(--ink-muted)",
  header: "var(--ink-header)",
};

export const inkOf = (k?: ShapeKind) => (k && INK[k]) ?? "var(--ink)";

const SANS = "Helvetica, Arial, sans-serif";
const SERIF = "Georgia, 'Times New Roman', serif";

/** One engraver shape as an SVG element, coloured by its semantic kind. */
export function ShapeEl({ s }: { s: Shape }) {
  const ink = inkOf(s.k);
  switch (s.t) {
    case "line":
      return <line x1={s.x1} y1={s.y1} x2={s.x2} y2={s.y2} stroke={ink} strokeWidth={s.w} strokeLinecap="round" strokeDasharray={s.dash} />;
    case "rect":
      return <rect x={s.x} y={s.y} width={s.w} height={s.h} fill={ink} />;
    case "ellipse":
      return (
        <ellipse cx={s.cx} cy={s.cy} rx={s.rx} ry={s.ry} transform={`rotate(${s.rot} ${s.cx} ${s.cy})`}
          fill={s.hollow ? "none" : ink} stroke={s.hollow ? ink : "none"} strokeWidth={1.6} />
      );
    case "circle":
      return <circle cx={s.cx} cy={s.cy} r={s.r} fill={ink} />;
    case "path":
      return s.fill
        ? <path d={s.d} fill={ink} stroke={s.w ? ink : "none"} strokeWidth={s.w ?? 0} strokeLinejoin="round" />
        : <path d={s.d} fill="none" stroke={ink} strokeWidth={s.w ?? 1} strokeLinecap="round" strokeLinejoin="round" />;
    case "text":
      return (
        <text x={s.x} y={s.y} fontSize={s.size} fontWeight={s.weight ?? 400} textAnchor={s.anchor ?? "start"}
          fontStyle={s.italic ? "italic" : "normal"} fontFamily={s.serif ? SERIF : SANS} fill={ink}>{s.s}</text>
      );
  }
}
