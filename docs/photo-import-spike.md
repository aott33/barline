# Photo import spike, first reading

A first check of whether a photo of a paper drum sheet can become a Bar Line
chart. Method: the owner photographed the teacher's beginner beats sheet, the
one the teacher-beats fixture was transcribed from. A model read the photo
cold into a per-bar list of kick and snare positions, with hi-hat eighths
throughout, before the fixture was opened. The list was then compared with
the fixture bar by bar. The photo itself is not in the repository.

## Result

| Bar | Kick on the sheet | Kick as read | Snare | Outcome |
| --- | --- | --- | --- | --- |
| 1 | 1, 3 | 1, 3 | 2, 4 both | exact |
| 2 | 1, 3, 3+ | 1, 3, 3+ | 2, 4 both | exact |
| 3 | 1, 1+, 3, 3+ | 1, 1+, 3, 3+ | 2, 4 both | exact |
| 4 | 1, 2+, 3 | 1, 2+, 3 | 2, 4 both | exact |
| 5 | 1, 2, 3, 4 | 1, 2+, 3+ | 2, 4 both | wrong |
| 6 | 1, 2+, 3+ | 1, 2+, 3+ | 2, 4 both | exact |

Eleven of twelve drum lines exact. Every hi-hat bar and every snare line was
right. The reader had marked bars 4 to 6 as low confidence before the check;
the one miss was inside that range.

## What this means for the feature

- Photo to draft, never photo to chart. A read this good saves most of the
  typing; a read saved without a person checking it would have shipped a
  wrong beat 5. The draft opens in the editor with the photo beside it and
  is confirmed bar by bar.
- Surface confidence per bar. Opening on the first uncertain bar turns six
  checks into three.
- The benchmark set for the real spike is the teacher's own sheets: same
  handwriting, staff spacing and row labels as the handouts students bring.
  Ten to fifteen sheets, scored by drum line as above; the go line is that
  a student confirms a sheet faster than typing it, which in practice means
  most bars right and the wrong ones flagged.
- Imported charts stay private and can never be published; the rights block
  in the chart format already says so and the database will enforce it.
- The model call runs server-side. This is the first real reason to host the
  validation service or an edge function.

Next: the private charts and editor milestone brief, which this feature
depends on.

## How the draft is checked, the coach's ruling

Ruled 11 September 2026 by the drum-coach agent, for the build in
`docs/2-0-paper-to-phone-brief.md`. The API design that follows it is in
`docs/photo-import-design.md`.

The correction pass:

1. The editor opens on the first uncertain bar, with every uncertain bar
   marked in the preview, so the teacher can see how many are left. With
   nothing marked, it opens on bar 1.
2. The check happens on the engraved preview with counts on, held next to the
   paper: "kick under 1 and 3, snare on 2 and 4" is one glance at notation
   and a slow read of a grid. The grid is where the fix happens. The editor's
   layout stays as it is.
3. The marked bars are the navigation: a tap on one opens it. One line under
   the saved line says how many are still marked ("3 bars still to check",
   "1 bar still to check", nothing when none). No per-bar Confirm button.
4. A mark clears when its bar is opened, edited or not, because opening it is
   the teacher looking. Undo does not bring a mark back. The marks are editor
   state seeded from `x.import.uncertainBars`; Save writes back the bars never
   opened, so a draft saved half-checked reopens showing what was not looked
   at. Only the editor draws the marks.
5. The uncertain mark and the open-bar box will often sit on the same bar and
   must read together on a phone. Ruled by the notation-expert on 11
   September 2026: a flat cool band behind the whole bar, the teacher's
   highlighter, which is the one "check this" mark a drummer already knows.
   It is a fill drawn under everything else, so the open bar's dashed amber
   box sits on top of it and neither hides the other; the grid's list carries
   a stripe and a To check tag on the same bars. The band prints, since a
   draft with its doubtful bars banded is a proof copy, and it never
   animates. One refinement to point 4 above came with it: the mark stays
   while its bar is open and clears when the teacher leaves it, edits it or
   saves, so a draft opening on its first doubted bar shows the mark there.
6. The photo is not shown beside the draft: a portrait phone has room for the
   preview and the grid, and at a lesson the paper is on the stand. At most a
   tap-to-peek, full screen from memory, which may ship after 2.0.0.
7. Play is not needed for the check; a teacher confirms a beginner bar by eye.

What the reader must never guess at, so the API refuses with a plain reason:
rolls, any tuplet, tied notes, first and second endings, D.S., D.C., coda and
segno, "fill ad lib" brackets, slash notation, notes finer than sixteenths, a
meter outside 4/4, 3/4, 2/4, 6/8 and 12/8, a meter change on one sheet, two
staves, tablature or a box grid, a drum with no row (cowbell, a second or third
rack tom, china, a second kick), half-open hi-hat, marcato, rimshot, rim, drag,
ruff, dead stroke, choke, bell, edge, and a photo too dark, blurred or cut off
to read.

Best effort, marked uncertain when in doubt: the editor's rows on eighths and
sixteenths, rests, the six marks the editor has, sticking, hands up and feet
down as two voices when the sheet writes them so, repeat barlines with a count
from 2 to 8, a one-bar repeat sign written out as a copy of the bar before it,
bar labels and exercise numbers as `section` (40 characters), two beats on one
staff line read as two labelled bars, and pencil corrections, always flagged.
Flagged rather than refused: a flam grace note that could be a sixteenth, an
x head on the top line that could be a hat or a crash, a kick stacked under a
snare on one stem, a dot that could be a smudge, and a bar with fewer notes
than the meter and no rests drawn, which the reader completes with rests and
flags. Ignored without a word: counts above the staff, dynamics, lyrics and
text under the staff, a word tempo. No sheet text goes into `notes`.

The refusal lines, one sentence each, never the model's own words:

- "This sheet has a roll the editor cannot hold yet. Type that bar instead."
- "This sheet has triplets, which the editor cannot hold yet."
- "This sheet has tied notes, which the editor cannot hold yet."
- "This sheet has first and second endings, which the editor cannot hold yet."
- "This sheet has notes finer than sixteenths, which the editor cannot hold yet."
- "This sheet is in 5/4, which the editor cannot hold yet." (the meter substituted)
- "This sheet changes time signature. Photograph each part on its own."
- "This sheet has two staves. Photograph one at a time."
- "This sheet has a cowbell part, and the editor has no row for it yet." (the drum substituted)
- "Part of that sheet did not come through. Photograph one line of music at a time."
- "The reader could not find the barlines on that sheet. Photograph one line of music at a time."
- "One drum line did not come through on that sheet. Photograph it again a little closer."
- "That looks like tab or a grid, not a drum staff."
- "That does not look like a drum sheet."
- "The photo is too dark or cut off to read. Lay the sheet flat in good light and try again."

Title and tempo: the sheet's heading becomes the title, prefilled and not
focused, only when it is a heading at the top of the page; with none, the auto
title, so the naming ask fires on Save as for a new chart. A tempo written as
a number is used in the unit the meter wants (quarter for simple meters, dotted
quarter for 6/8 and 12/8), a range takes its low end, a number outside 30 to
300 is a misread. With no tempo: 80 for the simple meters, dotted quarter 60
for the compound ones, written into the draft explicitly.

The line under the draft: "Read from a photo of your sheet. Check each bar
against the paper before Save. Marked bars are the doubtful ones." With
nothing marked: "Read from your photo. Nothing marked unsure, but check each
bar against the paper before Save."

What the first reading teaches the build: the bar 5 miss was a reader with a
pattern in its head, reading the sheet's habit rather than the bar. The prompt
must say to read each bar on its own and never infer a bar from its
neighbours, and that one stem can carry hi-hat, snare and kick together, with
a head on the bottom space under a snare being a kick. The benchmark set must
include a sheet whose last bar breaks the pattern of the ones before it, and
scoring is per drum line so the owner can see which line drifts.

## The go line, proposed

Proposed by the drum-coach on 11 September 2026 for the owner to rule on
before M3-7.3. The set: at least ten of the teacher's sheets, including two in
sixteenths, one in 6/8 or 12/8, one with a tom fill, one with a dotted eighth
and sixteenth kick figure, and one with rests drawn.

| Measure | Line |
| --- | --- |
| Bars exact by drum line, across the set | 4 in 5 |
| Bars exact, on any one sheet | at least 3 in 5 |
| Hi-hat and snare lines exact | 19 in 20 |
| Wrong bars flagged uncertain | 4 in 5 |
| Wrong bars not flagged | at most 1 in 25 bars read |
| Bars flagged, of all bars read | at most 1 in 3 |
| Seconds to read a sheet | under 30 |
| Wrong bars per sheet | at most 2, on 8 of 10 sheets |

Confirming a draft faster than typing it cannot be measured until the editor
side exists, so it moves to the testing record (M3-121.7): three sheets with
the built editor, faster on all three.

The API's own go line, per call, was the coarse form of the first two rows:
a reading with fewer than half its bars confident was refused rather than
handed over. **Withdrawn on 12 September 2026**, on the coach's ruling, after
it refused a real sheet that the same model read almost perfectly in an
ordinary chat window.

It could never do the job it looked like it was doing. The bars a reader gets
wrong without knowing it are exactly the bars it marks confident, so a per
call gate on confidence refuses sheets that are mostly right and waves through
sheets that are half confident with two silent mistakes. The doubt numbers
belong in the benchmark above, over ten sheets, where they measure quality;
per call they could only produce false refusals.

What refuses a sheet now is loss, not doubt, because a wrong note sits on the
paper next to the screen and a missing drum line draws as silence. After the
repair of a row written at the other note value: more than a quarter of the
bars with something dropped, more than half the bars ending early, which is
the reader having missed the barlines, or a drum the reader wrote somewhere
and kept nowhere. The first bar is excluded from both counts, because it is
the one bar on a sheet that is short on purpose.

## First reads on real sheets, 12 September 2026

The owner's, on a phone, against the hosted API. The first numbers anybody
has; everything before this was arithmetic.

- At `BARLINE_PHOTO_EFFORT=low`, a read takes **about ten seconds**, and the
  first sheet came back right. That settles the shape of the problem: this is
  a ten second feature, not a forty second one, and the forty second deadline
  that the first attempt at medium effort died on was never the real cost of
  reading a sheet.
- Later reads at low effort made **big mistakes**. So low is fast and not
  reliable, on this sample, and the speed it buys is not the thing that was
  scarce. Medium is being retested.
- A read at medium effort ran past forty seconds and was cut off, which is
  what sent the reader to streaming.

What this does not say yet: how long medium takes when it works, or how often
either level is right. Those need the benchmark over ten sheets, not one
person's afternoon. What it does say is that the effort level is the lever
that matters, and that it trades accuracy for time in the direction you would
expect.

The first sheet also found the worst bug of the day, which is not about the
reader at all: a correct read was lost to a stray tap on the way back, because
a photographed sheet lives in memory until Save. The editor now asks before
leaving with work nothing has stored.

