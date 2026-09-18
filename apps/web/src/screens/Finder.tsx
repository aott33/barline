import { Fragment, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import type { Chart } from "@barline/chart-schema";
import {
  FINDER_QUESTIONS,
  LEVEL_QUESTION,
  PAD_ANSWER,
  chosenAnswers,
  ownCountLine,
  ownResults,
  rankCharts,
  resultsLine,
  withOwnCount,
  type FinderQuestion,
} from "../finder";
import { FINDER_HREF, LIBRARY_HREF, chartHref, listHref, navigate } from "../route";
import { FIRST_MONTH_NAME, FIRST_MONTH_START } from "../firstMonth";
import { FIRST_MONTH_LIST_ID } from "../lists";
import {
  clearFinderAnswers,
  readFinderAnswers,
  readFinderPad,
  safeStorage,
  saveFinderAnswers,
  saveFinderPad,
} from "../settings";
import { AppBar } from "../nav/AppBar";
import { CheckIcon, ChevronDownIcon, ChevronRightIcon } from "../icons";
import { ChartRow, useFavourites } from "./ChartRow";
import { useMyCharts } from "./MyCharts";

/**
 * The practice finder: three questions and the list they lead to, on one
 * screen, on the matching engine in `finder.ts`. The questions are
 * independent and every answer is one tap, so this is a filter rather than a
 * form, and the whole point is that changing an answer is one tap from the
 * results.
 *
 * Selecting and moving on are two separate taps, and that split is the rule
 * the screen is built on. Tapping an option changes the amber card and the
 * results under it and moves nothing: the card you touched stays where you
 * left it. The footer row at the end of an open question is always there, at
 * one row high whatever it holds, and its right hand button is the only
 * control that folds this question and opens the next one. So a tap either
 * changes the results or changes the layout, never both, and the tap that
 * changes the layout is on a button whose words say what will appear.
 *
 * One question is open at a time and an answered one folds to a single row,
 * so the screen stays about as short as one wizard step used to be and
 * coming back is a glance. The count and the results line sit under the
 * questions and update on every tap; the bar at the bottom of the viewport
 * carries the same count and the shortest way between the list and the form.
 *
 * Asking for the list ends the pass: every question folds to its row, so the
 * form above the results is a stack of three rows rather than an open
 * question, and the list gets the screen. Both controls that ask for it do
 * exactly this, because they are one intention said twice.
 *
 * The answers and the pad toggle live on the device (`barline.device.v1`,
 * never synced) and are written on every tap, so the screen holds nothing
 * that a chart and a Back can lose.
 *
 * The results are the library's rows, so a chart opens with the dock, the
 * loop, the saved tempo and the practice history exactly as it does from the
 * library. The charts the drummer wrote are their own short section under the
 * catalogue's list (M3-9.2), answered from their notes alone and exempt from
 * the level question, never mixed into the catalogue's list, its count or
 * its ladder: under, because Help me choose is the app recommending and your
 * own chart is not a recommendation, and the bar says once that the section
 * is there so it is not lost under forty rows.
 */
export function Finder({ charts }: { charts: Chart[] }) {
  const storage = useMemo(() => safeStorage(), []);
  const [answers, setAnswers] = useState<Record<string, string[]>>(() => readFinderAnswers(storage));
  const [pad, setPad] = useState(() => readFinderPad(storage));
  // Nothing answered yet: the first question is open and the rest are one row each. Answers already
  // stored: nothing is open, so the results sit near the top and coming back is a glance.
  const [open, setOpen] = useState<string | null>(() => (answeredCount(answers) ? null : FINDER_QUESTIONS[0]?.id ?? null));
  // The line that says how long this is. It goes on the first tap that moves the page rather than on
  // the first answer, because an answer is not allowed to move anything: losing it under the finger
  // would shift the whole form up by its height at the most important tap of the pass.
  const [intro, setIntro] = useState(() => answeredCount(answers) === 0);
  const [wanted, setWanted] = useState<FocusTarget | null>(null);
  const favourites = useFavourites();
  const headings = useRef<Record<string, HTMLHeadingElement | null>>({});
  const summaries = useRef<Record<string, HTMLButtonElement | null>>({});
  const feet = useRef<Record<string, HTMLButtonElement | null>>({});
  const questions = useRef<HTMLDivElement>(null);
  const results = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    // One screen, so this is the whole finder's title, in the words on the button people tapped.
    document.title = "Help me choose · Bar Line";
    // The wizard's four routes are aliases now. Landing on one replaces the path so Back does not
    // bounce between the old route and this one. An old hash link is read before the router settles it.
    const here = /^#\//.test(location.hash) ? location.hash.slice(1) : location.pathname;
    if (here.startsWith("/find") && here.replace(/\/$/, "") !== FINDER_HREF) navigate(FINDER_HREF, { replace: true });
  }, []);

  const ranking = useMemo(() => rankCharts(charts, answers, pad ? [PAD_ANSWER] : []), [charts, answers, pad]);
  const count = ranking.charts.length;
  const countLabel = count === 1 ? "1 chart" : `${count} charts`;
  const line = resultsLine(answers, ranking, pad);
  // Your charts, newest change first as My charts lists them, against the same answers less the level.
  const mine = useMyCharts();
  const own = useMemo(() => ownResults(mine.map((r) => r.chart), answers, pad ? [PAD_ANSWER] : []), [mine, answers, pad]);
  const savedAt = useMemo(() => new Map(mine.map((r) => [r.id, r.updatedAt])), [mine]);
  const levelKept = chosenAnswers(answers, LEVEL_QUESTION).length > 0 && !ranking.dropped.includes(LEVEL_QUESTION);
  const spoken = withOwnCount(countLabel, own.length);
  const matched = ranking.charts.slice(0, ranking.genreMatches);
  const rest = ranking.charts.slice(ranking.genreMatches);
  // Just starting, and nothing narrower asked: the answer is the first chart of Your first month, above the list.
  const startHere = !pad && startingOnly(answers);

  const record = (next: Record<string, string[]>) => {
    setAnswers(next);
    saveFinderAnswers(storage, next);
  };

  /**
   * Every tap is written: one answer on a single question, and a toggle within the list on a
   * question that takes more than one. Nothing else happens. The question stays open, the card
   * stays under the finger with its amber state on it, and the only thing that moves is the list.
   */
  const choose = (question: FinderQuestion, label: string) => {
    const chosen = answers[question.id] ?? [];
    const picked = question.multi
      ? (chosen.includes(label) ? chosen.filter((l) => l !== label) : [...chosen, label])
      : (chosen.includes(label) ? [] : [label]);
    const next = { ...answers, [question.id]: picked };
    if (!picked.length) delete next[question.id];
    record(next);
  };

  /**
   * The list, asked for: `See the charts` at the end of the last question and `See them` on the
   * bar are one intention said twice, so they do one thing. Every question folds to its row and
   * focus goes to the count heading.
   *
   * This is the one large layout change the screen makes, and two things make it safe where a tap
   * on an answer would not be. The person asked to leave the form, so the movement is the one they
   * asked for and they are looking at the list rather than the questions. And nothing in flight is
   * lost: an open question keeps its answer, folds to the row it would have folded to on `Next`,
   * and one tap on that row opens it again with the answer still on it and the page still.
   *
   * The fold is what gives the list the screen, so the page itself usually does not move at all,
   * which is why the scroll below is written as an exception rather than a step. Measured at
   * 390x844 with the page at the top, the form goes from 523px to 148px, the count heading from
   * y=719 to y=343 and the first chart from y=808 to y=433, on a scroll that stays at 0.
   *
   * A chart row lands under the finger, and it cannot be otherwise: filling the screen with the
   * list is what the tap is for. The screen brief measures which part of a row, for every set of
   * answers and for a page that was already scrolled.
   */
  const showList = () => {
    setIntro(false);
    setOpen(null);
    setWanted({ kind: "results" });
  };

  /**
   * The footer's right hand button, and the only tap that moves the page: this question folds to
   * its row and the one after it opens, answered or not. On the last question there is nothing to
   * open, so it asks for the list instead.
   */
  const advance = (question: FinderQuestion) => {
    const next = nextQuestion(question.id);
    if (!next) {
      showList();
      return;
    }
    setIntro(false);
    setOpen(next.id);
    setWanted({ kind: "heading", id: next.id });
  };

  /** Back to no answer on this question, which the block stays open for: the row it folds to will read Any. */
  const clear = (question: FinderQuestion) => {
    const next = { ...answers };
    delete next[question.id];
    record(next);
    // Clear is destroyed by its own tap, so focus goes to the button beside it, which is where the
    // finger already is and now reads Skip this question.
    setWanted({ kind: "foot", id: question.id });
  };

  const show = (id: string | null) => {
    setIntro(false);
    setOpen(id);
    // Shutting the open row leaves nothing to move to, so nothing is asked for; the row keeps focus.
    setWanted(id === null ? null : { kind: "heading", id });
  };

  const showPad = (on: boolean) => {
    setPad(on);
    saveFinderPad(storage, on);
  };

  const startOver = () => {
    const first = FINDER_QUESTIONS[0]?.id ?? null;
    setAnswers({});
    setPad(false);
    clearFinderAnswers(storage);
    setIntro(true);
    setOpen(first);
    if (first) setWanted({ kind: "heading", id: first });
  };

  // Opening a question, moving on from one and clearing an answer all destroy the button that was
  // tapped, so focus is moved by hand or it lands on the body. Every move is `preventScroll`:
  // without it the browser scrolls the target into view, and a tap taken with the page scrolled
  // throws the whole screen back to the top. The page is scrolled only where the words on the
  // button promised it, and only far enough to put the target under the app bar.
  useEffect(() => {
    if (!wanted) return;
    setWanted(null);
    if (wanted.kind === "foot") {
      feet.current[wanted.id ?? ""]?.focus({ preventScroll: true });
      return;
    }
    if (wanted.kind === "results") {
      results.current?.focus({ preventScroll: true });
      // Folding is usually the whole move. Three rows is 148px whatever is in them, so the count
      // heading comes up on to the screen on its own and the page can stay exactly where it is,
      // which is the quietest thing it can do. It moves in two cases. On a short viewport the
      // heading can still be below the fold, and then it comes up under the app bar, which is what
      // the words on the button promised. And folding can shorten the page under a screen that was
      // scrolled far enough that the browser has to move it; that can leave the folded rows half
      // behind the app bar with the top one out of reach, so when any of them is on screen they
      // are all put back below it.
      const form = questions.current?.getBoundingClientRect();
      const count = results.current?.getBoundingClientRect();
      if (form && form.top < UNDER_APP_BAR && form.bottom > 0) scrollUnderAppBar(questions.current);
      else if (count && count.top > window.innerHeight - UNDER_APP_BAR) scrollUnderAppBar(results.current);
      return;
    }
    const heading = headings.current[wanted.id ?? ""];
    heading?.focus({ preventScroll: true });
    // The question that opens takes the space the one above it left, so it is almost always in
    // view already. Only when it is not is the page moved, and then only under the app bar.
    const top = heading?.getBoundingClientRect().top;
    if (top !== undefined && (top < UNDER_APP_BAR || top > window.innerHeight - UNDER_APP_BAR)) scrollUnderAppBar(heading);
  }, [wanted]);

  return (
    <main className="screen finder">
      <AppBar back={{ href: LIBRARY_HREF, label: "Library" }} />
      <h1 className="finder__title">Help me choose</h1>
      {intro && (
        <p className="finder__intro">Three questions, tap what fits. Skip any of them.</p>
      )}
      {/* One card, three rows, the one you are answering opened in place: the library's filter sheet,
          class for class (M3-144). Three loose cards of equal weight was what made the questions
          hard to tell from one another, and the question you are on hard to find among them. */}
      <div className="finder__questions picker" ref={questions}>
        {FINDER_QUESTIONS.map((question) => {
          const chosen = answers[question.id] ?? [];
          const headingId = `finder-question-${question.id}`;
          const isOpen = open === question.id;
          // The row: the same shape shut or open, so opening one moves nothing but what is under it.
          const row = (
            <button type="button" className={isOpen ? "finder__answered picker__row is-open" : "finder__answered picker__row"}
              aria-expanded={isOpen}
              aria-label={`${shortName(question)}, ${summaryValue(chosen)}, ${chosen.length ? "Change" : "Choose"}`}
              ref={(el) => { summaries.current[question.id] = el; }}
              onClick={() => show(isOpen ? null : question.id)}>
              <span className="picker__row-label">{shortName(question)}</span>
              <span className={chosen.length ? "picker__row-value is-set" : "picker__row-value"}>{summaryValue(chosen)}</span>
              <span className="picker__row-chevron" aria-hidden="true">{isOpen ? <ChevronDownIcon /> : <ChevronRightIcon />}</span>
            </button>
          );
          if (!isOpen) return <Fragment key={question.id}>{row}</Fragment>;
          return (
            <section key={question.id} className="finder__q" aria-labelledby={headingId}>
              {row}
              {/* The question in a student's words, under the row that names it in one. */}
              <h2 className="picker__ask" id={headingId} tabIndex={-1}
                ref={(el) => { headings.current[question.id] = el; }}>{question.text}</h2>
              <div className="picker__options" role="group" aria-labelledby={headingId}>
                {question.options.map((option, i) => {
                  const labelId = `finder-option-${question.id}-${i}`;
                  const hintId = `${labelId}-hint`;
                  const on = chosen.includes(option.label);
                  return (
                    // A dot where one answer is taken and a box where several are, the way the
                    // sheet marks the difference: the shape says it before a tap has to prove it.
                    <button key={option.label} type="button" className={on ? `picker__option ${question.multi ? "" : "is-one "}is-on` : `picker__option ${question.multi ? "" : "is-one"}`}
                        aria-pressed={on}
                        aria-labelledby={labelId} aria-describedby={option.hint ? hintId : undefined}
                        onClick={() => choose(question, option.label)}>
                        <span className={question.multi ? "picker__box" : "picker__dot"} aria-hidden="true">{question.multi ? <CheckIcon /> : null}</span>
                        <span className="picker__option-body">
                          <span className="picker__option-name" id={labelId}>{option.label}</span>
                          {option.hint && <span className="picker__option-line" id={hintId}>{option.hint}</span>}
                        </span>
                    </button>
                  );
                })}
              </div>
              {/* Always one row high, so choosing an answer never moves the list under it. */}
              <div className="finder__foot">
                {chosen.length > 0 && (
                  <button type="button" className="btn btn--quiet finder__clear" onClick={() => clear(question)}>Clear</button>
                )}
                <button type="button" className="btn finder__next"
                  ref={(el) => { feet.current[question.id] = el; }}
                  onClick={() => advance(question)}>{nextLabel(question, chosen.length > 0)}</button>
              </div>
            </section>
          );
        })}
      </div>
      <button type="button" className="toggle finder__pad" aria-pressed={pad} onClick={() => showPad(!pad)}>
        <span>Pad only, no kit</span>
      </button>
      <ResultsAnnouncement text={`${spoken}. ${line}`} />
      <h2 className="finder__count" tabIndex={-1} ref={results}>{countLabel}</h2>
      <p className="finder__line">{line}</p>
      {count === 0 ? (
        <div className="empty">
          {pad ? (
            <>
              <p>Nothing in the library for a pad yet.</p>
              <button type="button" className="btn" onClick={() => showPad(false)}>Show every chart</button>
            </>
          ) : (
            <>
              <p>No charts to practice yet.</p>
              <a className="btn" href={LIBRARY_HREF}>Go to the library</a>
            </>
          )}
        </div>
      ) : (
        <>
          {startHere && (
            <div className="finder__start">
              <p>{FIRST_MONTH_NAME}: twelve charts in the order a teacher hands them over, one leading to the next.</p>
              <div className="finder__start-actions">
                <a className="btn btn--primary" href={chartHref(FIRST_MONTH_START)}>Start here</a>
                <a className="finder__all" href={listHref(FIRST_MONTH_LIST_ID)}>See all twelve</a>
              </div>
            </div>
          )}
          <ul className="list" aria-label="Charts">
            {matched.map((c) => <ChartRow key={c.id} chart={c} favourite={favourites.has(c.id)} />)}
            {ranking.genreMatches === 0 && rest.map((c) => <ChartRow key={c.id} chart={c} favourite={favourites.has(c.id)} />)}
          </ul>
          {ranking.genreMatches > 0 && rest.length > 0 && (
            <>
              <h2 className="finder__more">Other styles</h2>
              <ul className="list" aria-label="Other styles">
                {rest.map((c) => <ChartRow key={c.id} chart={c} favourite={favourites.has(c.id)} />)}
              </ul>
            </>
          )}
        </>
      )}
      {own.length > 0 && (
        <section className="finder__own" aria-labelledby="finder-own-title">
          <h2 id="finder-own-title" className="finder__more">Your charts</h2>
          <p className="finder__line">{ownCountLine(own.length, levelKept)}</p>
          {/* The region carries the name; the list inside it is not named again, so a screen reader hears it once. */}
          <ul className="list">
            {own.map((c) => <ChartRow key={c.id} chart={c} favourite={favourites.has(c.id)} savedAt={savedAt.get(c.id)} />)}
          </ul>
        </section>
      )}
      <div className="finder__actions">
        <button type="button" className="btn btn--quiet" onClick={startOver}>Start over</button>
      </div>
      <ResultsBar countLabel={spoken} layout={`${open ?? ""}:${pad}:${count}:${own.length}`} questions={questions} results={results} showList={showList} />
    </main>
  );
}

/** Where focus goes after a question opens, an answer is cleared, or the list is asked for. */
interface FocusTarget { kind: "heading" | "foot" | "results"; id?: string }

/** Where the app bar ends, which is where anything the screen scrolls to is parked. */
const UNDER_APP_BAR = 88;

/** The sticky bar's own height, from `--finder-bar-h`, so it can tell when it would cover the count it repeats. */
const BAR_H = 56;

/** True when this device asks for as little movement as possible. */
const reducedMotion = (): boolean =>
  typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Park an element just under the app bar, which its `scroll-margin-top` takes care of. Jumps when motion is not wanted. */
function scrollUnderAppBar(el: Element | null | undefined): void {
  el?.scrollIntoView?.({ behavior: reducedMotion() ? "auto" : "smooth", block: "start" });
}

/** How many questions carry an answer. An empty list is no answer, whatever the state holds between a tap and a save. */
const answeredCount = (answers: Record<string, readonly string[]>): number =>
  FINDER_QUESTIONS.filter((q) => (answers[q.id]?.length ?? 0) > 0).length;

/**
 * The one word a folded question is labelled with. It is content, so it comes
 * from the taxonomy when it is there; these are the fallbacks until the key
 * lands beside `text`.
 */
const SHORT_NAMES: Record<string, string> = { level: "Level", focus: "Focus", genre: "Music" };
const shortName = (question: FinderQuestion): string => question.short ?? SHORT_NAMES[question.id] ?? question.text;

/** What a question asks, in the middle of a sentence, for the button that opens it. */
const ASK_WORDS: Record<string, string> = { level: "your level", focus: "what to work on", genre: "what music" };

/**
 * The words on the footer's right hand button, which name what the tap will
 * put on the screen: the next question by what it asks, or the list itself
 * when there is no question after this one. With nothing chosen the same
 * button is the way past a question, which is why there is no separate Skip.
 */
function nextLabel(question: FinderQuestion, chosen: boolean): string {
  const next = nextQuestion(question.id);
  if (!next) return "See the charts";
  if (!chosen) return "Skip this question";
  return `Next: ${ASK_WORDS[next.id] ?? shortName(next).toLowerCase()}`;
}

/**
 * What a folded question reads as. No answer is `Any`, which is the honest
 * word: an unanswered question filters nothing. A question that takes more
 * than one answer shows two and counts the rest, so the row stays one line at
 * 390 wide.
 */
function summaryValue(chosen: readonly string[]): string {
  if (chosen.length === 0) return "Any";
  const [first, second, ...more] = chosen;
  const shown = second ? `${first}, ${second.toLowerCase()}` : first!;
  return more.length ? `${shown} +${more.length}` : shown;
}

/** The question after this one, answered or not, or none when this is the last. */
function nextQuestion(afterId: string): FinderQuestion | null {
  const index = FINDER_QUESTIONS.findIndex((q) => q.id === afterId);
  return FINDER_QUESTIONS[index + 1] ?? null;
}

/**
 * The list changed under the form, said once, politely. The whole line
 * matters more than the count: when the ladder drops an answer, the line is
 * the only place that says so. Held back by a moment so two quick taps are
 * one announcement and so it does not cut across the button's own state.
 */
function ResultsAnnouncement({ text }: { text: string }) {
  const [said, setSaid] = useState(text);
  useEffect(() => {
    const timer = setTimeout(() => setSaid(text), 300);
    return () => clearTimeout(timer);
  }, [text]);
  return <p className="visually-hidden" role="status" aria-live="polite" aria-atomic="true">{said}</p>;
}

/**
 * The bar at the bottom of the viewport: the live count, and one tap between
 * the list and the form from anywhere on the screen. It is last in the DOM
 * because it is a shortcut past the content above it, so tab order ends on it
 * rather than starting there. It is not rendered when the page does not scroll,
 * nor while the results heading is on screen, because in both of those the bar
 * would show the same count a few pixels under the heading that already says it.
 */
function ResultsBar({ countLabel, layout, questions, results, showList }: {
  countLabel: string;
  /** Whatever changes the height of the page: the open question, the pad toggle and the count. */
  layout: string;
  questions: RefObject<HTMLDivElement>;
  results: RefObject<HTMLHeadingElement>;
  /** The way to the list, which is the same one the last question's footer button uses. */
  showList: () => void;
}) {
  const [scrolls, setScrolls] = useState(false);
  const [arrived, setArrived] = useState(false);
  const [showing, setShowing] = useState(false);

  useEffect(() => {
    const measure = () => {
      setScrolls(document.documentElement.scrollHeight - window.innerHeight > 24);
      const top = results.current?.getBoundingClientRect().top;
      setArrived(top !== undefined && top <= UNDER_APP_BAR);
      // The bar is a way to the part of the page you cannot see. While the count
      // in the heading is on screen the bar would say the same number twice, so
      // it stands down until the heading is above the app bar or below the bar.
      setShowing(top === undefined || top <= UNDER_APP_BAR || top >= window.innerHeight - BAR_H);
    };
    measure();
    window.addEventListener("scroll", measure, { passive: true });
    window.addEventListener("resize", measure);
    return () => {
      window.removeEventListener("scroll", measure);
      window.removeEventListener("resize", measure);
    };
    // The page grows and shrinks as questions open and the list changes, so it is measured again then.
  }, [results, layout]);

  if (!scrolls || !showing) return null;
  // Going to the list is asking for the list, so it is the screen's one way of doing that, fold and
  // all. Coming back is only a scroll: the form is already three rows and nothing about it changes.
  const jump = () => { if (arrived) scrollUnderAppBar(questions.current); else showList(); };
  return (
    <div className="finder__bar">
      <span className="finder__bar-count">{countLabel}</span>
      <button type="button" className="btn finder__bar-action" onClick={jump}>{arrived ? "Change answers" : "See them"}</button>
    </div>
  );
}

/** Whether the only answer given is the level's first one, "Just starting". A focus or a genre added is a narrower question, and the list answers it. */
export function startingOnly(answers: Record<string, string[]>): boolean {
  const first = FINDER_QUESTIONS.find((q) => q.id === LEVEL_QUESTION)?.options[0]?.label;
  const given = Object.entries(answers).filter(([, labels]) => labels.length > 0);
  return given.length === 1 && given[0]![0] === LEVEL_QUESTION && given[0]![1].length === 1 && given[0]![1][0] === first;
}
