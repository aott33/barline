---
name: barline-notation
description: Drum-set notation conventions Barline follows (key, voices, beaming, rests, articulations, repeats). Preloaded into the notation and drumming agents; load it whenever a task touches how a chart looks.
---

# Barline notation conventions

The full document is `docs/barline-chart-model.md`. This is the working summary.

## Key (staff spaces from the top line; integers on lines, halves in spaces, negatives above)

china -1.5, crash -1 (ledger line), splash -1, hihat -0.5, ride 0, tom1 0.5, tom2 1, snare 1.5, tom3 2, floor 2.5, floor2 3, kick 3.5, hhfoot 4.5. Cymbals x heads, drums normal heads, ride bell diamond, cross-stick x head at the snare position, cowbell triangle, tambourine diamond, clap slash. Percussion clef, no key signature.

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

## Articulations

accent > and marcato ^ above the stem end (below for down stems); ghost in parentheses; flam one grace note with a slash, drag two beamed grace notes, ruff three; rimshot a slash through the head; cross-stick x head on the snare line; rim a circled head; open hi-hat o, half-open ø, closed +; ride bell diamond; choke a small apostrophe after the note; dead stroke + above the note (same mark as the closed hi-hat); buzz roll z on the stem; single or double tremolo slashes; sticking R and L below the staff; dynamics pp to ff below the staff at the bar start.

## Structure

Section labels italic above the bar. Tempo mark at the first bar and at changes, in the unit the chart names: quarter = bpm for simple meters, dotted quarter = bpm for 6/8 and 12/8 (the format stores `tempo.unit` and `tempo.dots`; never write a compound meter as quarter = 96 when the teacher would write dotted quarter = 64). Time signature at bar 1 and at changes. Repeat barlines with dots; "xN" above the closing repeat when N is more than 2; first and second endings with brackets; one-bar repeat sign for `simile` bars, which still carry their full content; the sign sits beside the bar it repeats whenever the width allows, never opening a system on its own if it can be avoided. Counts above the staff are optional and derived: "1 + 2 +" for eighths, "1 e + a" for sixteenths; a beat that mixes sixteenths with a triplet or sextuplet gets its number, and a plus only where a voice plays.

## Time

Every position and duration is an exact fraction of a whole note. Tuplets are explicit wrappers: 3:2 over 1/8 is the eighth-note triplet. No floats, no tick resolution.
