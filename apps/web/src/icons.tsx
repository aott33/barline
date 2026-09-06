/** Inline SVG icons; every icon is decorative and paired with a text label. */

const base = { width: 20, height: 20, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true, focusable: false } as const;

export const PlayIcon = () => (
  <svg {...base} fill="currentColor" stroke="none"><path d="M7 4.5v15a1 1 0 0 0 1.5.86l12-7.5a1 1 0 0 0 0-1.72l-12-7.5A1 1 0 0 0 7 4.5Z" /></svg>
);

export const StopIcon = () => (
  <svg {...base} fill="currentColor" stroke="none"><rect x="5" y="5" width="14" height="14" rx="2.5" /></svg>
);

export const ChevronLeftIcon = () => (
  <svg {...base}><path d="M15 5l-7 7 7 7" /></svg>
);

export const ChevronRightIcon = () => (
  <svg {...base} width={16} height={16}><path d="M9 5l7 7-7 7" /></svg>
);

export const HelpIcon = () => (
  <svg {...base}><circle cx="12" cy="12" r="9" /><path d="M9.3 9.5a2.8 2.8 0 0 1 5.4.8c0 1.8-2.7 2.2-2.7 4" /><circle cx="12" cy="17.3" r="0.6" fill="currentColor" /></svg>
);

export const SlidersIcon = () => (
  <svg {...base}><path d="M4 7h10M18 7h2M4 12h3M11 12h9M4 17h12M20 17h0" /><circle cx="15.5" cy="7" r="2" /><circle cx="8.5" cy="12" r="2" /><circle cx="17.5" cy="17" r="2" /></svg>
);

export const SkipStartIcon = () => (
  <svg {...base} fill="currentColor" stroke="none"><rect x="4" y="5" width="2.4" height="14" rx="1" /><path d="M19 5.9v12.2a1 1 0 0 1-1.55.84l-8.6-6.1a1 1 0 0 1 0-1.68l8.6-6.1A1 1 0 0 1 19 5.9Z" /></svg>
);

/** A calendar page: the practice history, day by day. */
export const CalendarIcon = () => (
  <svg {...base}><rect x="3.5" y="5" width="17" height="15.5" rx="2.5" /><path d="M3.5 10h17M8 3v4M16 3v4" /></svg>
);

export const PersonIcon = () => (
  <svg {...base}><circle cx="12" cy="8" r="4" /><path d="M4.5 20a7.5 7.5 0 0 1 15 0" /></svg>
);

/** A heart: outlined when the chart is not a favourite, filled when it is. */
export const HeartIcon = ({ filled = false }: { filled?: boolean }) => (
  <svg {...base} fill={filled ? "currentColor" : "none"}><path d="M12 20.4 4.9 13.6A4.6 4.6 0 0 1 4.6 7a4.6 4.6 0 0 1 6.5 0l.9.9.9-.9a4.6 4.6 0 0 1 6.5 0 4.6 4.6 0 0 1-.3 6.6Z" /></svg>
);
