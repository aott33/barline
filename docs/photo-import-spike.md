# Photo import spike, first reading

**Photo import was cut from the product on 12 September 2026, on the owner's
decision. Chart import of any kind is out. This file is archive: it records what
was tried and what was learned, and it is not a plan for a second attempt. The
three findings that outlived the feature are filed as M3-122, M3-123 and M3-124.**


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
