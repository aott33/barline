# Photo import: what the first attempt learned

**Photo import was cut from the product on 12 September 2026, on the owner's
decision. Chart import of any kind is out. This file is archive: it records what
was tried and what was learned, and it is not a plan for a second attempt. The
three findings that outlived the feature are filed as M3-122, M3-123 and M3-124.**


Written 12 September 2026, the day photo import was taken back out of the
trunk (PR 84). The code was on the branch `photo-import-workshop`, deleted on 15
September 2026, and is in main's history before that revert; this is what
was learned from it, so the second attempt starts from the findings rather
than from the diff.

Read `docs/photo-import-spike.md` for the original research and
`docs/barline-chart-model.md` for the format the reader has to produce.

## The finding that matters most

The owner photographed a real drum sheet. Bar Line refused it outright. The
same photograph pasted into an ordinary chat window, with no schema and no
special instructions, came back almost perfect, missing one note.

So the model can read the sheet. Everything between the model and the editor
is what turned a good reading into nothing at all. Any second attempt that
starts by improving the prompt is starting in the wrong place.

## What the pipeline was, and where it leaked

One model call answered a closed JSON schema: a meter for the sheet, and per
bar a resolution of `1/8` or `1/16`, one string per drum with one character
per slot, and a `confident` flag. Then the API turned that into the editor's
grid, and refused the sheet if too many bars were doubtful.

Four separate losses were found in one morning, each hidden behind the last:

1. **The prompt never said how to read a note value.** It taught where a
   notehead sits on the staff and how many slots a bar holds, and nothing
   anywhere mapped beams, flags or stems to time. The model inferred rhythm
   from how far along the paper a note was drawn, which on handwritten paper
   is noise.
2. **A sentence licensed the wrong bar division.** "Two beats written on one
   staff line are two bars" was meant for a line holding two labelled
   exercises, which is what the beginner fixture is. Read literally it turns
   the ordinary beam break in the middle of a 4/4 bar into a barline, so a
   correctly written bar of eight beamed eighths became two bars, and the
   values were then stretched to quarters so each half would add up.
3. **A drum line written at the other note value was thrown away.** A row
   whose length did not match the bar's stated resolution was deleted and the
   bar flagged. The two say the same thing note for note, and the benchmark
   scorer has always treated them as the same reading. Only the reader
   disagreed, by discarding one.
4. **Doubt refused sheets.** Fewer than half the bars confident refused the
   whole sheet. That gate cannot do the job it looks like it is doing: the
   bars a reader gets wrong without knowing it are exactly the bars it marks
   confident. It refuses sheets that are mostly right and waves through
   sheets that are half confident with two silent mistakes.

All four were fixed on the branch. The sheet was still not read reliably,
which is why the feature came out rather than being patched again.

## The rulings worth keeping

From the notation expert:

- Drawn note values are never rewritten to make a bar add up. An undrawn
  barline is an inference and may not override a drawn beam, so divide the
  bars to make the drawn values fill the meter before concluding a bar is
  short. Editorial practice is to supply what is absent and mark it, never to
  renotate what is present.
- A short bar, kept short with its last slots empty, is readable back: a half
  struck 4/4 bar at eighths draws as four beamed eighths and two quarter
  rests. So "keep it short and flag it" is always a safe fallback.

From the drum coach:

- The axis is not mistakes against refusal. It is visible wrongness against
  invisible loss. A wrong note sits on the paper beside the screen and is
  spotted in a glance, which is what the editor and the banding are for. A
  dropped drum line draws as silence, and a drummer does not proofread a page
  for what is not on it. Hand over anything that is a wrong copy of the sheet;
  refuse only what is a copy of a different sheet.
- Refuse on wrong barlines, or on a drum line lost across the whole sheet.
  Not on doubt.
- Do not band every bar. Banding is per bar doubt and its job is navigation:
  which bar do I look at first. When most bars are banded the navigation job
  is dead and the highlighter teaches people to ignore highlighters. Above
  about two thirds, draw no bands and say it in one line above the draft
  instead.
- A pickup bar is the second most ordinary thing on a teacher's sheet after
  the barline. It is short on purpose and must never be counted as a fault.

## The question the second attempt should answer first

The grid the reader has to produce is fixed slot counts per bar, two note
values, and no way to say a bar is a pickup. Every loss above is a
consequence of squeezing a page of music through that shape, and the ordinary
chat window did better precisely because nothing made it.

So the first question is not how to read better. It is whether that grid is
the right thing to read into, and what the reader should be allowed to answer
when the page does not fit it. Settle that before building another reader
against it.

## The pickup, specifically

A one beat pickup arrives as a full bar with the notes at the front and
silence after. Play always loops, so a student hears the pickup land three
beats early on every pass, and the phrasing of the whole chart is wrong in a
way you catch by listening rather than by looking. The workshop branch has an
interim fix that writes a short first bar at the end of its bar instead. The
proper fix is a meter on the pickup bar, which the chart format already
supports and the editor's rule against a meter change within a chart forbids.
That needs the notation expert and the editor together.

## The database

Migrations 0006 (`photo_calls`) and 0007 (`entitlements`) were written and may
have been applied to a real Supabase project. They are not on main any more.
If those tables exist, the next migration must not reuse 0006 or 0007.
