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

/** Three lines: the way into the menu. */
export const MenuIcon = () => (
  <svg {...base}><path d="M4 7h16M4 12h16M4 17h16" /></svg>
);

/** Books on a shelf: the library. */
export const LibraryIcon = () => (
  <svg {...base}><path d="M4 5h4v14H4zM10 5h4v14h-4zM16.5 5.5l3.5 1-3.2 12.5-3.5-1z" /></svg>
);

/** An i in a circle: about Bar Line. */
export const InfoIcon = () => (
  <svg {...base}><circle cx="12" cy="12" r="9" /><path d="M12 11v5" /><circle cx="12" cy="8" r="0.7" fill="currentColor" /></svg>
);

/** A house: add to home screen. */
export const HomeIcon = () => (
  <svg {...base}><path d="M4 11l8-7 8 7v9a1 1 0 0 1-1 1h-4v-6h-6v6H5a1 1 0 0 1-1-1z" /></svg>
);

/** Two arrows, one up and one down: the order a list is in, and that it can be turned round. */
export const SortIcon = () => (
  <svg {...base} width={16} height={16}><path d="M8 4v16M8 20l-3-3M8 20l3-3M16 20V4M16 4l-3 3M16 4l3 3" /></svg>
);
/** A speech bubble: report a problem, or an idea. */
export const ReportIcon = () => (
  <svg {...base}><path d="M4 5.5h16v10.5H9.5L5 20v-4H4z" /></svg>
);
/** A plus: start a new chart. */
export const PlusIcon = () => (
  <svg {...base}><path d="M12 5v14M5 12h14" /></svg>
);

/** A waste bin: delete one of your own charts. */
/** A pencil: the way into the editor. */
export const PencilIcon = () => (
  <svg {...base}><path d="M4 20h4l10-10a2.83 2.83 0 0 0-4-4L4 16v4Z" /><path d="M13.5 6.5l4 4" /></svg>
);

export const TrashIcon = () => (
  <svg {...base}><path d="M4 7h16M10 4h4M6 7l1 13h10l1-13M10 11v6M14 11v6" /></svg>
);

/** A page with a pen: the charts you wrote. */
export const MyChartsIcon = () => (
  <svg {...base}><path d="M13 4H7a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1v-8" /><path d="M16.5 3.5a1.8 1.8 0 0 1 2.6 2.5L14 11l-3 .8.8-3z" /></svg>
);

/** A tick: on the roadmap, work that is in the app already. */
export const CheckIcon = () => (
  <svg {...base} width={14} height={14} strokeWidth={3}><path d="M4.5 12.5l5 5 10-11" /></svg>
);

/** A flag on a pole: what we are building. */
export const FlagIcon = () => (
  <svg {...base}><path d="M6 21V4" /><path d="M6 5h11l-2.4 3.4L17 12H6z" /></svg>
);

/** An arrow down into a tray: a new build waiting. */
export const UpdateIcon = () => (
  <svg {...base}><path d="M12 4v11" /><path d="M7.5 10.5L12 15l4.5-4.5" /><path d="M4 17v2a1 1 0 001 1h14a1 1 0 001-1v-2" /></svg>
);

/** The History calendar with a tick inside: the day is logged. */
export const CalendarCheckIcon = () => (
  <svg {...base}><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18" /><path d="M8 3v4M16 3v4" /><path d="M8.5 15.5l2.5 2.5 4.5-5" /></svg>
);

/** An open book: what the words mean. */
export const WordsIcon = () => (
  <svg {...base}><path d="M12 7v13" /><path d="M3 5.5h6a3 3 0 013 3" /><path d="M21 5.5h-6a3 3 0 00-3 3" /><path d="M3 5.5V18h6a3 3 0 013 2" /><path d="M21 5.5V18h-6a3 3 0 00-3 2" /></svg>
);

/** A record in a sleeve: whose sounds these are. */
export const CreditsIcon = () => (
  <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><circle cx="12" cy="12" r="8" fill="none" stroke="currentColor" strokeWidth="1.8" /><circle cx="12" cy="12" r="2.2" fill="currentColor" /><path d="M12 4a8 8 0 0 1 8 8" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
);

export const PrinterIcon = () => (
  <svg {...base}><path d="M6 9V3h12v6" /><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" /><rect x="6" y="14" width="12" height="7" /></svg>
);

/** A funnel: the library's filters. Not the sliders, which are the practice settings on a chart. */
export const FilterIcon = () => (
  <svg {...base}><path d="M3.5 5.5h17l-6.6 7.7v5.4l-3.8 2v-7.4z" /></svg>
);

/** A chevron down: the row of the filter sheet that is open. */
export const ChevronDownIcon = () => (
  <svg {...base} width={16} height={16}><path d="M5 9l7 7 7-7" /></svg>
);

/** A cross: close the sheet without applying it. */
export const CloseIcon = () => (
  <svg {...base}><path d="M6 6l12 12M18 6L6 18" /></svg>
);

/** A chevron left: back from the questions to the filter rows, inside the sheet. */
export const BackIcon = () => (
  <svg {...base}><path d="M15 5l-7 7 7 7" /></svg>
);
