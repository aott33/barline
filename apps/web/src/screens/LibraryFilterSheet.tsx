import { useEffect, useRef, useState } from "react";
import { panelKeyDown } from "../nav/trapFocus";
import { FINDER_QUESTIONS } from "../finder";
import { BackIcon } from "../icons";
import { CheckIcon, ChevronDownIcon, ChevronRightIcon, CloseIcon } from "../icons";
import {
  LEVELS, LEVELS_NOT_HERE, MUSIC_GROUPS, NO_FILTER, answerChosen, answerToggle, filterIn, filtersSet,
  isFiltered, labelsValue, levelValue, PLACES, PLAYING_ON, placeLabel, rowApplies, sameFilter, toggle,
  workOnOptions, type FilterRow, type LibraryFilter,
} from "../libraryFilter";

export const SHEET_TITLE = "Filter";
export const QUESTIONS_TITLE = "Help me choose";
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
 * The screen mounts this only while it is open, the way the menu is mounted,
 * so the draft is seeded where state is seeded rather than in an effect that
 * runs after the first paint: seeded in an effect, every reopening drew one
 * frame of the draft the drummer had just cancelled.
 *
 * One row opens at a time, in place, because a second sheet pushed over the
 * first is a place to get lost in on a phone at a kit. The foot never moves:
 * the rows scroll under it.
 */
export function LibraryFilterSheet({ filter, askFirst, kindsFor, countFor, onApply, onCancel }: {
  /** The filter as the list is showing it now; the draft starts here, since a mount is an opening. */
  filter: LibraryFilter;
  /** Open on the questions rather than the rows, which is what `/find` and the empty states ask for. */
  askFirst?: boolean;
  /** The kinds the charts on the draft's shelf actually carry, so the row never offers an empty word. */
  kindsFor(draft: LibraryFilter): string[];
  /** How many charts a draft would show, counted by the screen that owns the list. */
  countFor(draft: LibraryFilter): number;
  onApply(next: LibraryFilter): void;
  onCancel(): void;
}) {
  const [draft, setDraft] = useState<LibraryFilter>(filter);
  const [row, setRow] = useState<FilterRow | null>(askFirst ? (FINDER_QUESTIONS[0]?.id as FilterRow ?? null) : null);
  /**
   * Two views, one sheet (M3-145). The rows, or the same choices asked as three
   * questions in a student's words. Answering writes the rows, so coming back
   * shows a drummer what they just asked for, which is the part that teaches.
   */
  const [asking, setAsking] = useState(askFirst === true);
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => { panel.current?.focus(); }, []);
  const count = countFor(draft);
  // Follows the draft, not the applied filter: choosing Mine and then opening the row has to offer
  // what your own charts carry, or it describes a shelf you are about to leave.
  const workOn = workOnOptions(kindsFor(draft));
  /**
   * Dead only when pressing it would do nothing at all: no charts to show and
   * nothing changed to apply. Any change goes through, even one that lands on
   * an empty list, because the list's own empty state says which of the search,
   * the place and the rows emptied it and offers the way out, where a dead
   * button leaves a drummer in the sheet guessing. That was twice a trap here:
   * Clear all going dead beside Show, and an empty Favourites being
   * unreachable, with the one written line that says what Favourites is for
   * behind it.
   */
  const stuck = count === 0 && sameFilter(draft, filter);
  const pick = (next: Partial<LibraryFilter>) => setDraft((d) => ({ ...d, ...next }));
  const openRow = (id: FilterRow) => setRow((r) => (r === id ? null : id));
  return (
    <>
      {/* A tap outside is a cancel, the same as the close: both put back what was there. */}
      <div className="filters__scrim" onClick={onCancel} aria-hidden="true" />
      <div
        className="filters"
        role="dialog"
        aria-modal="true"
        aria-labelledby="filters-title"
        ref={panel}
        tabIndex={-1}
        onKeyDown={panelKeyDown(panel, onCancel)}
      >
        <div className="filters__grab" aria-hidden="true" />
        <div className="filters__head">
          {asking && (
            <button type="button" className="filters__close filters__back" aria-label="Back to the filters"
              onClick={() => { setAsking(false); setRow(null); }}><BackIcon /></button>
          )}
          <h2 id="filters-title" className="filters__title">{asking ? QUESTIONS_TITLE : SHEET_TITLE}</h2>
          <button type="button" className="filters__close" aria-label="Close" onClick={onCancel}><CloseIcon /></button>
        </div>
        <div className="filters__scroll">
          {asking ? (
            <div className="picker">
              {FINDER_QUESTIONS.map((question) => (
                <Row key={question.id} id={question.id as FilterRow} label={question.short ?? SHORT_NAMES[question.id] ?? question.text}
                  value={askedValue(draft, question.id)} set={askedValue(draft, question.id) !== "Any"}
                  open={row === question.id} applies={rowApplies(question.id === "level" ? "levels" : "music", draft.place)}
                  onOpen={openRow}>
                  {/* The question itself, under the row that names it in one word. */}
                  <p className="picker__ask">{question.text}</p>
                  <div className="picker__options">
                    {/* Anything is left out, as it is on the filter row: the row already reads Any
                        with nothing chosen, and tapping the answer that is on takes it off. */}
                    {question.options.filter((o) => o.genre === undefined || o.genre.length > 0).map((option) => {
                      const on = answerChosen(draft, question.id, option.label);
                      // Its own count against everything else answered, so an empty answer is read
                      // rather than walked into. This is what replaced the ladder that used to drop
                      // your last answer behind your back to avoid showing you nothing.
                      const next = { ...draft, ...answerToggle(draft, question.id, option.label) };
                      const n = countFor(next);
                      // On zero, what is in the way rather than the number, in the words of the
                      // answers that caused it: the ladder used to drop one of them behind a
                      // drummer's back, and this is the diagnosis it never gave them.
                      const line = n === 0 ? blocking(next, question.id, countFor) : n === 1 ? "1 chart" : `${n} charts`;
                      const says = on ? "" : `, ${line.toLowerCase()}`;
                      return (
                        <button key={option.label} type="button"
                          className={on ? "picker__option is-one is-on" : "picker__option is-one"}
                          role="radio" aria-checked={on} aria-label={`${option.label}${says}`}
                          onClick={() => pick(answerToggle(draft, question.id, option.label))}>
                          <span className="picker__dot" aria-hidden="true" />
                          <span className="picker__option-body">
                            <span className="picker__option-name">{option.label}</span>
                            {option.hint && <span className="picker__option-line">{option.hint}</span>}
                            {!on && <span className="picker__option-count">{line}</span>}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </Row>
              ))}
            </div>
          ) : (
          <>
          <div className="picker">
            {/* Above the rows, because the drummer who needs it is the one who cannot answer them. */}
            <button type="button" className="filters__door" onClick={() => { setAsking(true); setRow(FINDER_QUESTIONS[0]?.id as FilterRow ?? null); }}>
              <span className="filters__door-label">{DOOR_LABEL}</span>
              <span className="filters__door-line">{DOOR_LINE}</span>
            </button>
          </div>
          <div className="picker">
            {/* Where a chart lives, first, because it picks the list the rows below then narrow.
                One at a time, so it is drawn as a choice rather than as boxes to tick. */}
            <Row id="place" label="Which charts" value={placeLabel(draft.place)} set={draft.place !== "all"} open={row === "place"} applies onOpen={openRow}>
              <div className="picker__options">
                {PLACES.map((pl) => {
                  const chosen = draft.place === pl.value;
                  // How many are on the shelf, said here rather than found after the tap. Never
                  // disabled on a count of nothing: an empty Favourites is exactly where the line
                  // saying what Favourites is for lives, and turning it off hides that line.
                  const n = countFor({ ...draft, place: pl.value });
                  return (
                    <button
                      key={pl.value}
                      type="button"
                      className={chosen ? "picker__option is-one is-on" : "picker__option is-one"}
                      role="radio"
                      aria-checked={chosen}
                      aria-label={`${pl.label}, ${n === 0 ? "nothing here yet" : n === 1 ? "1 chart" : `${n} charts`}`}
                      onClick={() => pick({ place: pl.value })}
                    >
                      <span className="picker__dot" aria-hidden="true" />
                      <span className="picker__option-body">
                        <span className="picker__option-name">{pl.label}</span>
                        <span className="picker__option-line">{n === 0 ? "Nothing here yet" : pl.line}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </Row>
            <Row id="levels" label="Level" value={levelValue(draft.levels)} set={draft.levels.length > 0} open={row === "levels"} applies={rowApplies("levels", draft.place)} onOpen={openRow}>
              <div className="picker__options">
                {LEVELS.map((l) => (
                  <button
                    key={l.level}
                    type="button"
                    className={draft.levels.includes(l.level) ? "picker__option is-on" : "picker__option"}
                    role="checkbox"
                    aria-checked={draft.levels.includes(l.level)}
                    // Both lines, so a screen reader hears what the level is and not only its number.
                    aria-label={`Level ${l.level}, ${l.line.toLowerCase()}`}
                    onClick={() => pick({ levels: toggle(draft.levels, l.level) })}
                  >
                    <span className="picker__box" aria-hidden="true"><CheckIcon /></span>
                    <span className="picker__option-body">
                      <span className="picker__option-name">Level {l.level}</span>
                      <span className="picker__option-line">{l.line}</span>
                    </span>
                  </button>
                ))}
              </div>
            </Row>
            {/* One row where there were two (M3-146): What it is asked a cataloguer's question, this
                asks a student's, and they reached the same charts. The finder's own question wins,
                because answering it in the questions view writes here and a drummer coming back has
                to find what they asked for in words they recognise. */}
            <Row id="focus" label="What to work on" value={labelsValue(draft.focus)} set={draft.focus.length > 0} open={row === "focus"} applies onOpen={openRow}>
              <div className="picker__options">
                {workOn.map((o) => (
                  <button key={o.label} type="button"
                    className={draft.focus.includes(o.label) ? "picker__option is-on" : "picker__option"}
                    role="checkbox" aria-checked={draft.focus.includes(o.label)}
                    aria-label={o.hint ? `${o.label}, ${o.hint}` : o.label}
                    onClick={() => pick({ focus: toggle(draft.focus, o.label) })}>
                    <span className="picker__box" aria-hidden="true"><CheckIcon /></span>
                    <span className="picker__option-body">
                      <span className="picker__option-name">{o.label}</span>
                      {o.hint && <span className="picker__option-line">{o.hint}</span>}
                    </span>
                  </button>
                ))}
              </div>
            </Row>
            <Row id="music" label="Music" value={labelsValue(draft.music)} set={draft.music.length > 0} open={row === "music"} applies onOpen={openRow}>
              <Chips
                options={MUSIC_GROUPS.map((g) => ({ value: g.label, label: g.label }))}
                chosen={draft.music}
                onPick={(v) => pick({ music: toggle(draft.music, v) })}
              />
            </Row>
            {/* Last, and one at a time. The highest consequence of any row here: the wrong music is
                a good evening, the wrong kit is a chart you cannot play a note of. */}
            <Row id="pad" label="Playing on" value={draft.pad ? "A pad" : "A kit"} set={draft.pad} open={row === "pad"} applies onOpen={openRow}>
              <div className="picker__options">
                {PLAYING_ON.map((o) => (
                  <button key={o.label} type="button"
                    className={draft.pad === o.pad ? "picker__option is-one is-on" : "picker__option is-one"}
                    role="radio" aria-checked={draft.pad === o.pad}
                    aria-label={`${o.label}, ${o.line.toLowerCase()}`}
                    onClick={() => pick({ pad: o.pad })}>
                    <span className="picker__dot" aria-hidden="true" />
                    <span className="picker__option-body">
                      <span className="picker__option-name">{o.label}</span>
                      <span className="picker__option-line">{o.line}</span>
                    </span>
                  </button>
                ))}
              </div>
            </Row>
          </div>
          </>
          )}
        </div>
        <div className="filters__foot">
          {/* Live on what is actually applying here: on Mine a level ticked for the catalogue is not this list's filter. */}
          <button type="button" className="btn filters__clear" disabled={!isFiltered(filterIn(draft))} onClick={() => setDraft(NO_FILTER)}>{CLEAR_LABEL}</button>
          {/* The count is the preview: nothing behind has moved yet, and it never offers to show nothing. */}
          <button type="button" className="btn btn--primary filters__show" disabled={stuck} onClick={() => onApply(draft)}>{showLabel(count)}</button>
        </div>
      </div>
    </>
  );
}

/** A row: the label, what is chosen on it, and its values underneath while it is open. */
function Row({ id, label, value, set, open, applies, onOpen, children }: {
  id: FilterRow; label: string; value: string; set: boolean; open: boolean; applies: boolean;
  onOpen(id: FilterRow): void; children: React.ReactNode;
}) {
  if (!applies) {
    // Inert, and saying why. A row that goes quiet here reads as a filter that broke.
    return (
      <p className="picker__row is-off">
        <span className="picker__row-label">{label}</span>
        <span className="picker__row-value">{LEVELS_NOT_HERE}</span>
      </p>
    );
  }
  return (
    <>
      <button type="button" className={open ? "picker__row is-open" : "picker__row"} aria-expanded={open} onClick={() => onOpen(id)}>
        <span className="picker__row-label">{label}</span>
        {/* Marked only when it is a choice: Catalogue is where the row starts, the way Any is. */}
        <span className={set ? "picker__row-value is-set" : "picker__row-value"}>{value}</span>
        <span className="picker__row-chevron" aria-hidden="true">{open ? <ChevronDownIcon /> : <ChevronRightIcon />}</span>
      </button>
      {open && children}
    </>
  );
}

/** Short labels with nothing to say underneath: chips, two or three to a line. */
function Chips({ options, chosen, onPick }: { options: { value: string; label: string }[]; chosen: string[]; onPick(value: string): void }) {
  return (
    <div className="picker__chips">
      {options.map((o) => (
        <button key={o.value} type="button" className="picker__chip" aria-pressed={chosen.includes(o.value)} onClick={() => onPick(o.value)}>{o.label}</button>
      ))}
    </div>
  );
}

/** The badge on the library's filter button, and what a screen reader hears from it. */
export const filterButtonLabel = (filter: LibraryFilter): string => {
  const set = filtersSet(filter);
  return set === 0 ? "Filter charts" : `Filter charts, ${set} set`;
};

/** The one word a question's row is labelled with, until the key lands in the taxonomy beside `text`. */
const SHORT_NAMES: Record<string, string> = { level: "Level", focus: "Work on", genre: "Music" };

/** What a question's row reads when it is shut: the answer given, or Any. */
function askedValue(filter: LibraryFilter, questionId: string): string {
  const question = FINDER_QUESTIONS.find((q) => q.id === questionId);
  const chosen = question?.options.find((o) => answerChosen(filter, questionId, o.label) && (o.genre?.length ?? 1) > 0);
  return chosen?.label ?? "Any";
}

/** How a question's answer reads inside "Nothing ...", when that answer is what is in the way. */
const IN_THE_WAY: Record<string, (label: string) => string> = {
  level: () => "at your level",
  focus: (label) => `with ${label.toLowerCase()}`,
  genre: (label) => `in ${label.toLowerCase()}`,
};

/**
 * What emptied this answer, said in the words of the answers that did it
 * (M3-145). An answer is in the way when taking it off alone would leave
 * something to practice, which is exactly the answer the old ladder used to
 * drop without saying so. At most two are named: a drummer loosening three
 * things at once is a drummer starting again, and the rows are one tap away.
 */
export function blocking(draft: LibraryFilter, asked: string, countFor: (d: LibraryFilter) => number): string {
  const others = FINDER_QUESTIONS.filter((q) => q.id !== asked);
  const culprits: string[] = [];
  for (const q of others) {
    const chosen = q.options.find((o) => answerChosen(draft, q.id, o.label) && (o.genre?.length ?? 1) > 0);
    if (!chosen) continue;
    const without = { ...draft, ...answerPatchOff(q.id) };
    if (countFor(without) > 0) culprits.push(IN_THE_WAY[q.id]?.(chosen.label) ?? chosen.label.toLowerCase());
  }
  if (culprits.length === 0) return "Nothing yet";
  return `Nothing ${culprits.slice(0, 2).join(" ")}`;
}

/** The row cleared, for asking what a question is holding back. */
const answerPatchOff = (questionId: string): Partial<LibraryFilter> =>
  questionId === "level" ? { levels: [] } : questionId === "focus" ? { focus: [] } : { music: [] };
