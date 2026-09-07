import { useEffect, useMemo, useState } from "react";
import type { Chart } from "@barline/chart-schema";
import {
  FINDER_QUESTIONS,
  PAD_ANSWER,
  rankCharts,
  resultsLine,
  type FinderQuestion,
} from "../finder";
import { FINDER_RESULTS_STEP, LIBRARY_HREF, finderStepHref } from "../route";
import { clearFinderAnswers, readFinderAnswers, safeStorage, saveFinderAnswers } from "../settings";
import { AppBar } from "../nav/AppBar";
import { ChartRow, useFavourites } from "./ChartRow";

/**
 * The practice finder: three questions, one per screen, on the matching
 * engine in `finder.ts`. Level first, because it is the only answer that
 * decides whether a chart is playable at all; genre last, because on a small
 * catalogue it is the answer most likely to empty the list, so it ranks the
 * results rather than filtering them.
 *
 * The answers live on the device (`barline.device.v1`, never synced) and are
 * written on every tap, so a step screen keeps nothing of its own and coming
 * back to `#/find` opens the results. Every step carries the live count and a
 * Skip, so stopping early and answering nothing are both normal.
 *
 * The results are the library's rows, so a chart opens with the dock, the
 * loop, the saved tempo and the practice history exactly as it does from the
 * library. Catalogue only: the charts a drummer writes carry no tags, so
 * every finder filter would either drop all of them or pass all of them.
 */
export function Finder({ charts, step }: { charts: Chart[]; step: string }) {
  const storage = useMemo(() => safeStorage(), []);
  const [answers, setAnswers] = useState<Record<string, string[]>>(() => readFinderAnswers(storage));
  // The pad toggle belongs to the results screen, not to the answers: it says what is under the sticks today.
  const [pad, setPad] = useState(false);
  useEffect(() => { document.title = "Help me choose · Barline"; }, []);

  const answered = Object.keys(answers).length > 0;
  // Bare #/find opens the results when this device has answers already, and question 1 when it does not.
  const resolved = step === "" ? (answered ? FINDER_RESULTS_STEP : FINDER_QUESTIONS[0]?.id ?? FINDER_RESULTS_STEP) : step;

  const record = (next: Record<string, string[]>) => {
    setAnswers(next);
    saveFinderAnswers(storage, next);
  };

  const startOver = () => {
    setAnswers({});
    setPad(false);
    clearFinderAnswers(storage);
    location.hash = finderStepHref(FINDER_QUESTIONS[0]?.id ?? "");
  };

  const question = FINDER_QUESTIONS.find((q) => q.id === resolved);
  if (!question) {
    return (
      <Results charts={charts} answers={answers} pad={pad} onPad={setPad} onStartOver={startOver} />
    );
  }
  return <Step charts={charts} question={question} answers={answers} onRecord={record} />;
}

/** One question: its answers, the live count over them, and the two ways on. */
function Step({ charts, question, answers, onRecord }: {
  charts: Chart[];
  question: FinderQuestion;
  answers: Record<string, string[]>;
  onRecord(next: Record<string, string[]>): void;
}) {
  const index = FINDER_QUESTIONS.findIndex((q) => q.id === question.id);
  const next = FINDER_QUESTIONS[index + 1];
  const onwards = next ? finderStepHref(next.id) : finderStepHref(FINDER_RESULTS_STEP);
  const chosen = answers[question.id] ?? [];
  const count = rankCharts(charts, answers).charts.length;

  /** Every tap is written: one answer on a single question, and a toggle within the list on a question that takes more than one. */
  const choose = (label: string) => {
    const picked = question.multi
      ? (chosen.includes(label) ? chosen.filter((l) => l !== label) : [...chosen, label])
      : (chosen.includes(label) ? [] : [label]);
    const rest = { ...answers };
    delete rest[question.id];
    onRecord(picked.length ? { ...rest, [question.id]: picked } : rest);
  };

  /** Skip records nothing for this question and moves on, so a partial set of answers is a normal outcome. */
  const skip = () => {
    const rest = { ...answers };
    delete rest[question.id];
    onRecord(rest);
    location.hash = onwards;
  };

  return (
    <main className="screen finder">
      <AppBar back={{ href: LIBRARY_HREF, label: "Library" }} here="finder" />
      <h1 className="finder__question" id="finder-question">{question.text}</h1>
      <p className="finder__step">Question {index + 1} of {FINDER_QUESTIONS.length}</p>
      <a className="finder__count" href={finderStepHref(FINDER_RESULTS_STEP)}>
        See {count} {count === 1 ? "chart" : "charts"} now
      </a>
      <div className="finder__options" role={question.multi ? "group" : "radiogroup"} aria-labelledby="finder-question">
        {question.options.map((option, i) => {
          const on = chosen.includes(option.label);
          const labelId = `finder-option-${question.id}-${i}`;
          const hintId = `${labelId}-hint`;
          return (
            <button key={option.label} type="button" className="finder__option"
              role={question.multi ? undefined : "radio"}
              aria-checked={question.multi ? undefined : on}
              aria-pressed={question.multi ? on : undefined}
              aria-labelledby={labelId} aria-describedby={option.hint ? hintId : undefined}
              onClick={() => choose(option.label)}>
              <span className="finder__option-label" id={labelId}>{option.label}</span>
              {option.hint && <span className="finder__option-hint" id={hintId}>{option.hint}</span>}
            </button>
          );
        })}
      </div>
      <div className="finder__actions">
        <button type="button" className="btn btn--quiet" onClick={skip}>Skip</button>
        <button type="button" className="btn btn--primary finder__next" onClick={() => { location.hash = onwards; }}>Next</button>
      </div>
    </main>
  );
}

/**
 * The short list. Genre matches come first and the rest follow under a
 * heading, because being shown a good beat in the wrong style is no harm.
 * The list is never empty for a set of answers: `rankCharts` drops them in a
 * fixed order until charts are left, and the line above says what went.
 */
function Results({ charts, answers, pad, onPad, onStartOver }: {
  charts: Chart[];
  answers: Record<string, string[]>;
  pad: boolean;
  onPad(on: boolean): void;
  onStartOver(): void;
}) {
  const favourites = useFavourites();
  const ranking = useMemo(() => rankCharts(charts, answers, pad ? [PAD_ANSWER] : []), [charts, answers, pad]);
  const matched = ranking.charts.slice(0, ranking.genreMatches);
  const rest = ranking.charts.slice(ranking.genreMatches);
  const first = FINDER_QUESTIONS[0]?.id ?? "";

  return (
    <main className="screen finder finder--results">
      <AppBar back={{ href: LIBRARY_HREF, label: "Library" }} here="finder" />
      <h1 className="finder__title">Your short list</h1>
      <p className="finder__line">{resultsLine(answers, ranking, pad)}</p>
      <button type="button" className="toggle finder__pad" aria-pressed={pad} onClick={() => onPad(!pad)}>
        <span>Pad only, hands</span>
      </button>
      {ranking.charts.length === 0 ? (
        <div className="empty">
          <p>Nothing in the library for a pad yet.</p>
          <button type="button" className="btn" onClick={() => onPad(false)}>Show every chart</button>
        </div>
      ) : (
        <>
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
      <div className="finder__actions finder__actions--results">
        <a className="btn" href={finderStepHref(first)}>Change answers</a>
        <button type="button" className="btn btn--quiet" onClick={onStartOver}>Start over</button>
      </div>
    </main>
  );
}
