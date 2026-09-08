# Conventions sheet

`packages/chart-schema/fixtures/conventions-sheet.chart.json` is a chart that draws every notehead, articulation, rhythm and structure the Barline engraver knows how to draw, one idea per bar, with a section label above each bar. It exists so the teacher can print it, mark it up with a pen, and tell us where our notation differs from what they would write. It is not catalogue content and it is not a practice chart.

Backlog story: M1-5. Review questions come from `docs/notation-review-brief-for-teacher.md`.

## How to render and print it

From the repository root:

```
cd packages/engrave
pnpm render ../chart-schema/fixtures/conventions-sheet.chart.json conventions-sheet.svg 1100 --counts --labels
```

Open the SVG in a browser and print it landscape, or rasterise it with the screenshot tool used for the other renders. Render at 390 without `--labels` to check it on a phone. The drum label column appears only on the first system, where the five Key bars are, so the labels line up with the key.

The committed render is `docs/renders/conventions-sheet.png`, made from the command above at 1100 wide with counts and labels and rasterised at 2x. Regenerate it whenever a change in `packages/engrave` moves anything on the sheet, and look at it before committing.

Both test suites walk the fixtures folder, so the sheet is validated against the schema and the eight semantic rules on every run of `pnpm test` and `uv run pytest -q`.

## What is on the sheet

Bar numbers are the position in the file. Section labels are printed above the bar.

| Bars | Section label | What it shows |
|---|---|---|
| 1 to 5 | Key: cymbals, Key: hats and ride, Key: toms and snare, Key: floor and kick, Key: percussion | Every standard drum id once, at its staff position, one quarter note each. Labels on the left. |
| 6, 7 | Noteheads 1, Noteheads 2 | x head (hi-hat), normal head (snare), diamond (ride bell), triangle (cowbell), slash (clap), x on the snare line (cross-stick). |
| 8 | Stroke marks | Accent, marcato, ghost note in parentheses, dead stroke. |
| 9 | Grace notes | Flam, drag, ruff. |
| 10 | Snare strokes | Rimshot, cross-stick, rim (circled head). |
| 11 | Hi-hat and bell | Open, half-open, closed hi-hat, ride bell. |
| 12 | Choke and rolls | Cymbal choke, buzz roll (z), single and double tremolo slashes. |
| 13 | Eighths | Eighths beamed across the half bar. |
| 14 | Sixteenths | Sixteenths beamed per beat, with partial beams on lone sixteenths. |
| 15 | Dotted eighth | Dotted eighth and sixteenth, both orders. |
| 16 | Eighth triplet | Beamed eighth-note triplets, number above the beam, no bracket. |
| 17 | Quarter triplet | Quarter-note triplet with a bracket and the number in the gap. |
| 18 | Sextuplet | Sixteenth-note sextuplets on beats 1 and 3. |
| 19 | Dotted rests | Dotted quarter rest, dotted eighth rest. |
| 20, 21 | Tie | A crash tied across a beat, and a crash tied across the barline into bar 21. |
| 22 | Two-voice rests | Hands up, feet down, each voice with its own quarter and eighth rests. |
| 23 | Half rests | Half rest in each voice. |
| 24 | Whole rest | Whole rest in the hands while the kick plays quarters. |
| 25 | Repeat x3 | One bar repeated three times with the x3 count. |
| 26, 27 | Simile | A groove bar followed by the one-bar repeat sign. |
| 28 to 30 | Endings | Repeated passage with a first and second ending. |
| 31 | Tempo change | Tempo mark at a change. |
| 32, 33 | Dynamic pp, Dynamic ff | Dynamics under the staff at the bar start. |
| 34 | Sticking | R and L under a paradiddle. |
| 35 | Text | A text direction ("let ring") above a crash. |
| 36 to 39 | 3/4, 6/8, 7/8 as 2+2+3, 12/8 | Time signature changes and their beaming. |

## Questions for the teacher, keyed to the section labels

The key (bars 1 to 5)

- Is this the key you teach from? Anything you would move? In particular: crash on a ledger line above the staff, china above the crash, hi-hat in the space above the top line, ride on the top line, snare in the third space, kick in the bottom space, hi-hat foot below the staff.
- Bar 2 writes the hi-hat foot with the stem up because the whole sheet is written in the single-voice teaching style. Would you always put the foot on a stem down?
- Bar 5: do you ever write tambourine, cowbell or clap on a drum staff, and if so where?

Noteheads (bars 6, 7)

- Diamond for the ride bell, triangle for cowbell, slash for clap: are these the shapes you recognise, and are any of them ones you never use?
- Cross-stick as an x head on the snare line (bar 7, beat 2) against a circled head (bar 10, beat 3): which do you write?

Marks (bars 8 to 12)

- Bar 8: accent, marcato, ghost in parentheses, dead stroke as a plus sign. Is the plus sign what you would use for a dead stroke, or a dot inside the head? The engraver and the chart model doc both say a plus above the note for now; this is one of the questions where the teacher's answer decides, and the doc changes if the answer is the dot.
- Bar 9: flam with one slashed grace note, drag with two, ruff with three. Do you slur the grace note to the main note?
- Bar 11: o, half-open o with a slash, and plus for closed. Do you write the plus on every closed hi-hat note or only after an open one?
- Bar 12: choke as a small mark after the cymbal, buzz roll as a z on the stem, single and double tremolo slashes. What is missing that a beginner or intermediate student will run into? What is on this sheet that you never use?

Rhythm (bars 13 to 21)

- Bar 13: eighths beamed in fours across the half bar. Do you beam in twos for beginners?
- Bar 14: partial beams on a lone sixteenth point toward the note it belongs with. Is that how you write it?
- Bars 16 to 18: the eighth triplet has no bracket because the beam shows the group; the quarter triplet has a bracket. Would you bracket the beamed one as well for students?
- Bar 17: the counts row prints "1 trip let 2 trip let" over the quarter-note triplet. How do you count quarter-note triplets with a student?
- Bar 18: the counts row prints "1 +" over a sextuplet. What do you say when you count sextuplets?
- Bar 19: dotted rests rather than two rests. Would you write a quarter rest and an eighth rest instead?
- The kick on 1 held to the "and" of 2, written as a dotted quarter rather than a quarter and an eighth rest: is that what you write? The notation expert ruled for the dotted quarter on 7 September, on the grounds that it stays inside its own half bar and draws the long short bass figure as one gesture, and the app now writes it that way. The answer decides whether it stays.
- Bar 20: a tie between two crash notes to mean let the cymbal ring, and a tie from the last crash across the barline into bar 21. A tie whose next bar does not strike the cymbal is drawn to the barline and stops. Do you use ties, or write "let ring" (bar 35), or a tie into nothing?

Two voices and rests (bars 22 to 24)

- Hands stems up, kick and foot stems down, each voice with its own rests. Do you write it that way, or drop the lower-voice rests when the hands are busy?
- Where do you put the rests for each voice? Here the hand rests sit in the top half of the staff and the foot rests sit around the bottom line.

Structure (bars 25 to 35)

- Bar 25: "x3" above the closing repeat. Do you write the count, and where?
- Bars 26 to 27: the one-bar repeat sign. Do you use it with beginners?
- Bars 28 to 30: first and second ending brackets. Anything you would change about how they are drawn?
- Bar 31: tempo mark at a change, written as quarter note = 120.
- Bars 32, 33: dynamics under the staff at the start of the bar. Do you put them under the first note or under the barline?
- Bar 34: R and L under the notes. Above or below the staff?
- Bar 35: "let ring" is printed on the header row over the first beat, after the section label. Is that where you would put it, or closer to the note itself?

Meters (bars 36 to 39)

- 3/4 beamed in twos, 6/8 and 12/8 in threes, 7/8 as 2+2+3. Is this how you would write these for students?
- The counts row numbers every eighth in 6/8, 7/8 and 12/8 ("1 2 3 4 5 6"). Do you count 12/8 that way, or "1 + a 2 + a"?

And the question that matters most: if you could fix one thing about how apps write drum parts, what would it be?
