import { useState } from "react";
import type { Chart } from "@barline/chart-schema";
import { GENRE_GROUPS } from "../finder";
import { OWN_KINDS, tagMyChart, type OwnKind, type SaveResult } from "../myCharts";
import type { StorageLike } from "../settings";

/**
 * The two questions the notation cannot answer, on a chart of your own
 * (M3-9.3): what it is, and what kind of music it belongs to. They are here
 * on the chart screen and not in the editor, on the owner's decision under
 * M3-58: tags describe a finished chart, the editor is where one is written,
 * and after a first save the editor already asks for a name. Both are
 * optional, neither is a sheet, and there is no Skip: the questions are
 * their own reason and "Not now" would imply something is waiting. Never a
 * level, since a self-rated chart must not sit among the catalogue's graded
 * ones. A tap saves through the ordinary save, so it syncs like an edit.
 *
 * The coach's words: the two questions as labels, the four kinds a teacher
 * writes as chips, and the finder's five music groups as chips rather than
 * fifteen genres, because the tap exists so Help me choose can answer, and a
 * genre the finder never asks about would be an answered tag that stays
 * invisible. Once either is answered the block arrives folded to one line
 * with Change, which reopens the chips with the answers lit, so a teacher
 * fixes one tap and never clears and starts again. While the screen is open
 * a tap does not fold the block, so the second question is still there
 * after the first is answered.
 */
export const OWN_KIND_QUESTION = "What is this?";
export const OWN_GENRE_QUESTION = "What kind of music?";
export const OWN_TAGS_CHANGE = "Change";

const KIND_CHIP: Record<OwnKind, string> = { groove: "Groove", fill: "Fill", rudiment: "Rudiment", exercise: "Exercise" };
const KIND_WORDS: Record<OwnKind, string> = { groove: "A groove", fill: "A fill", rudiment: "A rudiment", exercise: "An exercise" };
const isOwnKind = (k: unknown): k is OwnKind => typeof k === "string" && (OWN_KINDS as readonly string[]).includes(k);

/** A music group is chosen when every genre it writes is on the chart. */
export const groupChosen = (group: { genre: readonly string[] }, genre: readonly string[]): boolean => group.genre.every((g) => genre.includes(g));

/**
 * The folded line: "A groove." or "An exercise." for the kind, then the music
 * groups as a list, "Rock and pop, funk and soul." Genre words are lower case
 * after the first, since they are a list and not names. A genre outside every
 * group, which a chart kept from a link can carry, is named as it is.
 */
export function ownTagsLine(kind: string | undefined, genre: readonly string[]): string {
  const parts: string[] = [];
  if (isOwnKind(kind)) parts.push(`${KIND_WORDS[kind]}.`);
  const groups = GENRE_GROUPS.filter((g) => groupChosen(g, genre));
  const grouped = new Set(groups.flatMap((g) => g.genre));
  const words = [...groups.map((g) => g.label), ...genre.filter((g) => !grouped.has(g))];
  if (words.length) parts.push(words.map((w, i) => (i === 0 ? w.charAt(0).toUpperCase() + w.slice(1) : w.charAt(0).toLowerCase() + w.slice(1))).join(", ") + ".");
  return parts.join(" ");
}

export function OwnTags({ chart, storage }: { chart: Chart; storage: StorageLike | null }) {
  // Seeded from the chart once, on purpose: the parent re-reads the record after every tap and hands the chart back
  // under the same key, and re-keying on the record's stamp would fold the block after the first tap, which the
  // coach ruled against. The cost is that a change pulled from the account while this screen is open waits for
  // the next visit.
  const [kind, setKind] = useState<OwnKind | undefined>(() => (isOwnKind(chart.tags?.kind) ? chart.tags.kind : undefined));
  const [genre, setGenre] = useState<string[]>(() => [...(chart.tags?.genre ?? [])]);
  // Arrives folded once either is answered; a tap while open never folds, so both questions can be answered in one visit.
  const [open, setOpen] = useState(() => kind === undefined && genre.length === 0);

  // A chip lights only when the tag was written: a device that refuses the save keeps the chips as they were.
  const written = (r: SaveResult) => r === "saved" || r === "unchanged";
  const pickKind = (k: OwnKind) => {
    const next = kind === k ? null : k;
    if (written(tagMyChart(storage, chart.id, { kind: next }))) setKind(next ?? undefined);
  };
  const pickGroup = (group: { genre: readonly string[] }) => {
    const next = groupChosen(group, genre) ? genre.filter((g) => !group.genre.includes(g)) : [...genre, ...group.genre.filter((g) => !genre.includes(g))];
    if (written(tagMyChart(storage, chart.id, { genre: next }))) setGenre(next);
  };

  if (!open) {
    return (
      <div className="own-tags own-tags--folded">
        <p className="own-tags__line">{ownTagsLine(kind, genre)}</p>
        <button type="button" className="btn btn--quiet own-tags__change" onClick={() => setOpen(true)}>{OWN_TAGS_CHANGE}</button>
      </div>
    );
  }
  return (
    <div className="own-tags">
      <div className="own-tags__q" role="group" aria-labelledby="own-kind-title">
        <p id="own-kind-title" className="own-tags__label">{OWN_KIND_QUESTION}</p>
        <div className="segmented segmented--fill">
          {OWN_KINDS.map((k) => (
            <button key={k} type="button" className="segmented__item" aria-pressed={kind === k} onClick={() => pickKind(k)}>{KIND_CHIP[k]}</button>
          ))}
        </div>
      </div>
      <div className="own-tags__q" role="group" aria-labelledby="own-genre-title">
        <p id="own-genre-title" className="own-tags__label">{OWN_GENRE_QUESTION}</p>
        <div className="segmented segmented--fill">
          {GENRE_GROUPS.map((g) => (
            <button key={g.label} type="button" className="segmented__item" aria-pressed={groupChosen(g, genre)} onClick={() => pickGroup(g)}>{g.label}</button>
          ))}
        </div>
      </div>
    </div>
  );
}
