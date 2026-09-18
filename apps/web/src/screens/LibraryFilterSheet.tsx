import { useEffect, useRef, useState } from "react";
import { FINDER_HREF } from "../route";
import { CheckIcon, ChevronDownIcon, ChevronRightIcon, CloseIcon } from "../icons";
import {
  LEVELS, LEVELS_NOT_HERE, MUSIC_GROUPS, NO_FILTER, filtersSet, isFiltered, kindOptions, labelsValue,
  levelValue, rowApplies, toggle, type FilterRow, type LibraryFilter,
} from "../libraryFilter";

export const SHEET_TITLE = "Filter";
export const DOOR_LABEL = "Help me choose";
export const DOOR_LINE = "Three questions, and a list to start on.";
export const CLEAR_LABEL = "Clear all";
export const NO_MATCH_LABEL = "No charts match";
/** "Show 47 charts", and the singular, which a one chart shelf earns often enough to write. */
export const showLabel = (count: number): string =>
  count === 0 ? NO_MATCH_LABEL : count === 1 ? "Show 1 chart" : `Show ${count} charts`;

/**
 * The library's filter, as a sheet that slides up (M3-140).
 *
 * A door, then the filters. The door is Help me choose, and it is a door
 * rather than three more rows because the drum-coach ruled that the guided
 * questions are not filters: they rank where a filter excludes, they drop
 * your last answer rather than showing you nothing, they are asked in a
 * student's words with a hint under each, and they end in a reason rather
 * than a number. A count on a button cannot be true under any of that. So the
 * questions keep their own screen and the sheet holds three hard filters
 * under a button that says exactly what you are about to see.
 *
 * It is a draft, not a chip: nothing moves in the list behind until the foot
 * button is pressed, so the count on it is a preview. That makes the close a
 * cancel, which puts back what was there on opening. The one behaviour here
 * that can be got subtly wrong, and the reason the sheet holds its own copy.
 *
 * One row opens at a time, in place, because a second sheet pushed over the
 * first is a place to get lost in on a phone at a kit. The foot never moves:
 * the rows scroll under it.
 */
export function LibraryFilterSheet({ open, filter, place, kinds, countFor, onApply, onCancel }: {
  open: boolean;
  /** The filter as the list is showing it now; the draft starts here every time the sheet opens. */
  filter: LibraryFilter;
  /** Where the drummer is standing, which decides whether every row can apply. */
  place: string;
  /** The kinds the charts on hand actually carry, so the row never offers an empty word. */
  kinds: string[];
  /** How many charts a draft would show, counted by the screen that owns the list. */
  countFor(draft: LibraryFilter): number;
  onApply(next: LibraryFilter): void;
  onCancel(): void;
}) {
  const [draft, setDraft] = useState<LibraryFilter>(filter);
  const [row, setRow] = useState<FilterRow | null>(null);
  const panel = useRef<HTMLDivElement>(null);
  // Every opening starts from what the list is showing, so a cancelled sheet leaves nothing behind.
  useEffect(() => {
    if (!open) return;
    setDraft(filter);
    setRow(null);
    panel.current?.focus();
  }, [open]);
  if (!open) return null;
  const count = countFor(draft);
  const pick = (next: Partial<LibraryFilter>) => setDraft((d) => ({ ...d, ...next }));
  const openRow = (id: FilterRow) => setRow((r) => (r === id ? null : id));
  return (
    <>
      {/* A tap outside is a cancel, the same as the close: both put back what was there. */}
      <div className="filters__scrim" onClick={onCancel} />
      <div
        className="filters"
        role="dialog"
        aria-modal="true"
        aria-labelledby="filters-title"
        ref={panel}
        tabIndex={-1}
        onKeyDown={(e) => { if (e.key === "Escape") onCancel(); }}
      >
        <div className="filters__grab" aria-hidden="true" />
        <div className="filters__head">
          <h2 id="filters-title" className="filters__title">{SHEET_TITLE}</h2>
          <button type="button" className="filters__close" aria-label="Close" onClick={onCancel}><CloseIcon /></button>
        </div>
        <div className="filters__scroll">
          <div className="filters__card">
            {/* Above the rows, because the drummer who needs it is the one who cannot answer them. */}
            <a className="filters__door" href={FINDER_HREF}>
              <span className="filters__door-label">{DOOR_LABEL}</span>
              <span className="filters__door-line">{DOOR_LINE}</span>
            </a>
          </div>
          <div className="filters__card">
            <Row id="levels" label="Level" value={levelValue(draft.levels)} open={row === "levels"} applies={rowApplies("levels", place)} onOpen={openRow}>
              <ul className="filters__checks">
                {LEVELS.map((l) => (
                  <li key={l.level}>
                    <button
                      type="button"
                      className={draft.levels.includes(l.level) ? "filters__check is-on" : "filters__check"}
                      role="checkbox"
                      aria-checked={draft.levels.includes(l.level)}
                      // Both lines, so a screen reader hears what the level is and not only its number.
                      aria-label={`Level ${l.level}, ${l.line.toLowerCase()}`}
                      onClick={() => pick({ levels: toggle(draft.levels, l.level) })}
                    >
                      <span className="filters__box" aria-hidden="true"><CheckIcon /></span>
                      <span className="filters__check-body">
                        <span className="filters__check-name">Level {l.level}</span>
                        <span className="filters__check-line">{l.line}</span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </Row>
            <Row id="kinds" label="What it is" value={labelsValue(kindOptions(kinds).filter((k) => draft.kinds.includes(k.value)).map((k) => k.label))} open={row === "kinds"} applies onOpen={openRow}>
              <Chips
                options={kindOptions(kinds)}
                chosen={draft.kinds}
                onPick={(v) => pick({ kinds: toggle(draft.kinds, v) })}
              />
            </Row>
            <Row id="music" label="Music" value={labelsValue(draft.music)} open={row === "music"} applies onOpen={openRow}>
              <Chips
                options={MUSIC_GROUPS.map((g) => ({ value: g.label, label: g.label }))}
                chosen={draft.music}
                onPick={(v) => pick({ music: toggle(draft.music, v) })}
              />
            </Row>
          </div>
        </div>
        <div className="filters__foot">
          <button type="button" className="btn filters__clear" disabled={!isFiltered(draft)} onClick={() => setDraft(NO_FILTER)}>{CLEAR_LABEL}</button>
          {/* The count is the preview: nothing behind has moved yet, and it never offers to show nothing. */}
          <button type="button" className="btn btn--primary filters__show" disabled={count === 0} onClick={() => onApply(draft)}>{showLabel(count)}</button>
        </div>
      </div>
    </>
  );
}

/** A row: the label, what is chosen on it, and its values underneath while it is open. */
function Row({ id, label, value, open, applies, onOpen, children }: {
  id: FilterRow; label: string; value: string; open: boolean; applies: boolean;
  onOpen(id: FilterRow): void; children: React.ReactNode;
}) {
  if (!applies) {
    // Inert, and saying why. A row that goes quiet here reads as a filter that broke.
    return (
      <p className="filters__row is-off">
        <span className="filters__row-label">{label}</span>
        <span className="filters__row-value">{LEVELS_NOT_HERE}</span>
      </p>
    );
  }
  return (
    <>
      <button type="button" className="filters__row" aria-expanded={open} onClick={() => onOpen(id)}>
        <span className="filters__row-label">{label}</span>
        <span className={value === "Any" ? "filters__row-value" : "filters__row-value is-set"}>{value}</span>
        <span className="filters__row-chevron" aria-hidden="true">{open ? <ChevronDownIcon /> : <ChevronRightIcon />}</span>
      </button>
      {open && children}
    </>
  );
}

/** Short labels with nothing to say underneath: chips, two or three to a line. */
function Chips({ options, chosen, onPick }: { options: { value: string; label: string }[]; chosen: string[]; onPick(value: string): void }) {
  return (
    <div className="filters__chips">
      {options.map((o) => (
        <button key={o.value} type="button" className="filters__chip" aria-pressed={chosen.includes(o.value)} onClick={() => onPick(o.value)}>{o.label}</button>
      ))}
    </div>
  );
}

/** The badge on the library's filter button, and what a screen reader hears from it. */
export const filterButtonLabel = (filter: LibraryFilter): string => {
  const set = filtersSet(filter);
  return set === 0 ? "Filter charts" : `Filter charts, ${set} set`;
};
