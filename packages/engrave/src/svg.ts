import type { Shape, Shapes } from "./glyphs";

export interface SvgOptions { ink?: string; paper?: string | null; fontSans?: string; fontSerif?: string }

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export function shapeToSvg(s: Shape, o: Required<SvgOptions>): string {
  const ink = o.ink;
  switch (s.t) {
    case "line": return `<line x1="${r(s.x1)}" y1="${r(s.y1)}" x2="${r(s.x2)}" y2="${r(s.y2)}" stroke="${ink}" stroke-width="${s.w}" stroke-linecap="round"${s.dash ? ` stroke-dasharray="${s.dash}"` : ""}/>`;
    case "rect": return `<rect x="${r(s.x)}" y="${r(s.y)}" width="${r(s.w)}" height="${r(s.h)}" fill="${ink}"/>`;
    case "ellipse": return `<ellipse cx="${r(s.cx)}" cy="${r(s.cy)}" rx="${s.rx}" ry="${s.ry}" transform="rotate(${s.rot} ${r(s.cx)} ${r(s.cy)})" ${s.hollow ? `fill="none" stroke="${ink}" stroke-width="1.6"` : `fill="${ink}"`}/>`;
    case "circle": return `<circle cx="${r(s.cx)}" cy="${r(s.cy)}" r="${s.r}" fill="${ink}"/>`;
    case "path": return s.fill
      ? `<path d="${s.d}" fill="${ink}" stroke="${s.w ? ink : "none"}" stroke-width="${s.w ?? 0}" stroke-linejoin="round"/>`
      : `<path d="${s.d}" fill="none" stroke="${ink}" stroke-width="${s.w ?? 1}" stroke-linecap="round" stroke-linejoin="round"/>`;
    case "text": return `<text x="${r(s.x)}" y="${r(s.y)}" font-size="${s.size}" font-family="${s.serif ? o.fontSerif : o.fontSans}" font-weight="${s.weight ?? 400}" font-style="${s.italic ? "italic" : "normal"}" text-anchor="${s.anchor ?? "start"}" fill="${ink}">${esc(s.s)}</text>`;
  }
}

const r = (n: number) => Math.round(n * 100) / 100;

export function toSvg(shapes: Shapes, width: number, height: number, opts: SvgOptions = {}): string {
  const o: Required<SvgOptions> = {
    ink: opts.ink ?? "#111",
    paper: opts.paper === undefined ? "#fff" : opts.paper,
    fontSans: opts.fontSans ?? "Helvetica, Arial, sans-serif",
    fontSerif: opts.fontSerif ?? "Georgia, 'Times New Roman', serif",
  };
  const bg = o.paper ? `<rect width="100%" height="100%" fill="${o.paper}"/>` : "";
  // Lining figures: the serif's digits are old-style by default, and a tempo of 80 read as 8o at arm's length.
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" style="font-variant-numeric:lining-nums">${bg}${shapes.map((s) => shapeToSvg(s, o)).join("")}</svg>`;
}
