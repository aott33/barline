---
name: barline-notation
description: Drum-set notation conventions Bar Line follows (key, voices, beaming, rests, articulations, repeats). Preloaded into the notation and drumming agents; load it whenever a task touches how a chart looks.
---

# Bar Line notation conventions

The full document is `docs/barline-chart-model.md`. This is the working summary.

## Key (staff spaces from the top line; integers on lines, halves in spaces, negatives above)

china -1.5, crash -1 (ledger line), crash2 -1, splash -1, cowbell -1, tambourine -1, aux1 -1, hihat -0.5, ride 0, tom1 0.5, tom2 1, snare 1.5, clap 1.5, tom3 2, floor 2.5, floor2 3, kick 3.5, kick2 3.5, aux2 4, hhfoot 4.5. Cymbals and hhfoot x heads, drums normal heads, ride bell diamond, cross-stick x head at the snare position, cowbell, aux1 and aux2 triangle, tambourine diamond, clap slash. Percussion clef, no key signature. The table is `KEY` in `packages/engrave/src/rhythm.ts`; `kit` overrides move or relabel a drum.

- Two heads on one stem under a space apart (crash over hi-hat, snare over low tom) are set as a second: the head nearer the stem's tip crosses the stem, zigzag for a cluster, stem and marks unmoved, one ledger line per row across the chord. The engraver derives it; nothing is stored.

## Voices

- Single-voice teaching style: one voice, stems up, every hit in a beat on one stem, rests only when nothing is played. Used for beginner material. Reference: `docs/renders/teacher-beats.png`.
- Two-voice: `up` for hands, `down` for kick and hi-hat foot, each with its own rests. Used when kick and hands diverge.
- The chart stores what the author wrote. Rendering may collapse two voices into one when every feet event coincides with a hands event. It never splits one voice into two.

## Beaming (derived, never stored)

- Even quarter meters (2/4, 4/4): eighths beam across the half bar when the half bar has only plain eighths (4/4: 1-and-2-and, 3-and-4-and). Any sixteenth, rest, dot or tuplet in that half bar breaks it into per-beat groups. Odd quarter meters (3/4, 5/4) beam per beat: 2+2+2 in 3/4.
- Sixteenths always beam per beat. Secondary beams break at the beat; a lone sixteenth gets a stub toward the note it belongs with.
- Compound meters beam per dotted-quarter group. `timeSignature.beaming` overrides for irregular meters, e.g. 5/4 as [3,2].

## Rests

- Whole-bar silence in a voice is a whole rest centred in the bar. Otherwise rests are written at their positions: quarter, eighth, sixteenth, dotted as needed.
- Dotted notes rather than ties or a note plus a rest, whenever the dotted value stays inside its own half bar and does not obscure the middle of the bar. A dotted quarter from beat 1 or beat 3 of 4/4 is ordinary; from beat 2 it would swallow beat 3, so that one is a note plus a rest. This holds for the feet voice as much as for the hands.
- Rests are stricter than notes: a dotted rest inside a beat is ordinary, a dotted rest reaching across a beat is not.
- Ties only for sustained cymbals across a beat or barline.
- Compound meters (6/8, 12/8), as the editor writes them: a beat has no half. Its divisions are the three eighths, and from a division a note or rest runs to the next onset or to the end of the beat (from the beat 1/16, 1/8, 3/16, 1/4 or 3/8; from the second eighth up to 1/4; from the third 1/16 or 1/8). An off-division sixteenth writes 1/16 only, except the beat midpoint, which may run to the beat end as the dotted eighth pair. Rests: a dotted quarter for a whole beat, a quarter at the start or end of a beat, never a dotted eighth rest in compound, never a rest across a beat, and no half-bar rest consolidation (an empty half of 12/8 is two dotted quarter rests). No cross-beat reach in compound.
- An empty bar in any meter is one rest of the bar's length (1/2 in 2/4, a dotted 1/2 in 3/4 and 6/8, a dotted 1/1 in 12/8), drawn as a centred whole rest.

## Articulations

accent > and marcato ^ above the stem end (below for down stems); ghost in parentheses; flam one grace note with a slash, drag two beamed grace notes, ruff three; rimshot a slash through the head; cross-stick x head on the snare line; rim a circled head; open hi-hat o, half-open ø, closed +; ride bell diamond; choke a small apostrophe after the note; dead stroke + above the note (same mark as the closed hi-hat); buzz roll z on the stem; single or double tremolo slashes; sticking R and L below the staff; dynamics pp to ff below the staff at the bar start.

## Structure

Section labels italic above the bar. Tempo mark at the first bar and at changes, in the unit the chart names: quarter = bpm for simple meters, dotted quarter = bpm for 6/8 and 12/8 (the format stores `tempo.unit` and `tempo.dots`; never write a compound meter as quarter = 96 when the teacher would write dotted quarter = 64). Time signature at bar 1 and at changes. Repeat barlines with dots; "xN" above the closing repeat when N is more than 2; first and second endings with brackets; one-bar repeat sign for `simile` bars, which still carry their full content; the sign sits beside the bar it repeats whenever the width allows, never opening a system on its own if it can be avoided. The editor's repeat rulings (`apps/web/src/editor/grid.ts`): the count runs 2 to 8 (`REPEAT_MIN`, `REPEAT_MAX`), passages never nest or overlap, the editor always writes an explicit `repeatStart` (rule 6 only tolerates a missing start when `repeatEnd` sits on bar 1 itself, and the editor writes the start on bar 1 in that case too), endings are not written by the editor and a chart carrying one is refused, and `simile` is carried through untouched but never written; editing a bar clears simile on it and on the simile run after it. Counts above the staff are optional and derived: "1 + 2 +" for eighths, "1 e + a" for sixteenths; a beat that mixes sixteenths with a triplet or sextuplet gets its number, and a plus only where a voice plays.

## Time

Every position and duration is an exact fraction of a whole note. Tuplets are explicit wrappers: 3:2 over 1/8 is the eighth-note triplet. No floats, no tick resolution.

## Tags worked out from the notes

`tags.limbs` and `tags.subdivision` are derived on save for a chart written in the editor, never asked. The subdivision is the finest onset grid, floored at the meter's unit (x/8 meters count in eighths), a tuplet winning as triplet or sextuplet, and sixteenths beside a tuplet are mixed. The rule is in `docs/briefs/M3-9.md` and agrees with every catalogue chart.
