import { useEffect } from "react";
import taxonomy from "@barline/chart-schema/taxonomy";
import { AppBar } from "../nav/AppBar";
import { LIBRARY_HREF } from "../route";
import { TERMS, wordLabel, type Term } from "../words";

/**
 * Drum words (M3-48): every word the app uses, in one page, for the student
 * reading at nine at night with no teacher in the room.
 *
 * The drum-coach's ruling on 9 September 2026, which the owner took: a teacher
 * never hands a glossary over in a lesson, you say the word at the kit and
 * show it, but the app's student meets Straight and Eighths on the library row
 * before opening any chart. So the page is a backstop rather than the
 * teaching. It is grouped the way the words are met rather than
 * alphabetically, and there is no search at forty entries.
 *
 * The words themselves live in `taxonomy.json` beside the tags, so the finder
 * and the chart's Key say exactly the same thing this page does.
 */

interface Group { title: string; words: string[] }

/** The groups, in the order a beginner meets them. Every word written is in exactly one, which the tests hold. */
export const GROUPS: Group[] = [
  { title: "Counting", words: ["beat", "bar", "count", "the and", "quarter", "eighth", "sixteenth", "triplet", "sextuplet", "downbeat", "rest", "count-in", "pass", "tempo", "metronome", "tempo control", "odd meter"] },
  { title: "The beat", words: ["backbeat", "money beat", "four on the floor", "straight", "halfTime", "fill", "phrase", "crash placement", "syncopation", "displacement", "linear"] },
  { title: "Marks on the page", words: ["accents", "ghost notes", "flams", "open hi-hat", "cross-stick", "buzz roll", "sticking", "dynamics", "one stem", "dot", "tie", "repeat sign", "repeat bar", "endings"] },
  { title: "Hands and feet", words: ["single strokes", "double strokes", "paradiddle", "kick doubles", "hi-hat foot", "ride bell", "hand-foot combinations", "independence"] },
  { title: "Levels", words: ["level"] },
];

/**
 * One word the page does not print: the finder's own phrasing of one stem,
 * which says the same thing in the shape that line above the results needs.
 * Two entries for one idea would read as a mistake.
 */
export const NOT_ON_THE_PAGE = ["single-voice"];

interface Level { level: number; label: string; summary: string }
const LEVELS: Level[] = (taxonomy as { difficulty: Level[] }).difficulty;

export function WordsScreen() {
  useEffect(() => { document.title = "Drum words · Bar Line"; }, []);
  return (
    <main className="screen practice">
      <AppBar back={{ href: LIBRARY_HREF, label: "Library" }} here="words" />
      <section className="practice__card" aria-labelledby="words-title">
        <p className="practice__kicker">Drum words</p>
        <h1 id="words-title" className="practice__title">What the words mean</h1>
        <div className="words">
          {GROUPS.map((group) => (
            <section key={group.title} className="words__group" aria-labelledby={`words-${group.title}`}>
              <h2 id={`words-${group.title}`} className="words__group-title">{group.title}</h2>
              <ul className="words__list">
                {group.words.map((key) => {
                  const term: Term | undefined = TERMS[key];
                  return term ? (
                    <li key={key} className="words__word">
                      <span className="words__term">{wordLabel(key)}</span>
                      <p className="words__line">{term.line}</p>
                      {term.more && <p className="words__more">{term.more}</p>}
                    </li>
                  ) : null;
                })}
                {/* The five levels themselves, read from the same file the library's rows read, under the word. */}
                {group.title === "Levels" && LEVELS.map((l) => (
                  <li key={l.level} className="words__word words__word--level">
                    <span className="words__term">Level {l.level}, {l.label.toLowerCase()}</span>
                    <p className="words__line">{l.summary}.</p>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </section>
    </main>
  );
}
