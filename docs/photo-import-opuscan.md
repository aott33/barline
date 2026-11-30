# Photo import: should a recognition engine read the sheet instead?

**Photo import was cut from the product on 12 September 2026, on the owner's
decision. Chart import of any kind is out. This file is archive: it records what
was tried and what was learned, and it is not a plan for a second attempt. The
three findings that outlived the feature are filed as M3-122, M3-123 and M3-124.**


Written 12 September 2026, the same day photo import came out of the trunk
(PR 84) and the findings were written down. The owner asked whether to call
Opuscan, by Tutteo, instead of a general model, on the grounds that the model
had proved unreliable.

Read `docs/photo-import-findings.md` first. This answers the question that doc
ends on, corrects the premise the proposal came with, and corrects one thing
the findings doc itself got half wrong.

## The answer

No, not as a replacement. Opuscan states that it does not support handwritten
music, and the teacher's handwritten sheets are the whole benchmark set and the
whole reason the feature exists. Swapping readers also leaves two of the four
losses untouched, because two of them were never in the reading.

The proposal is still worth the morning it took, for two reasons that have
nothing to do with buying anything.

First, asking what a good engine answers settles the question the findings doc
ends on. A good engine answers MusicXML, which carries written note values, a
per-bar meter and a short first bar. It does not answer a fixed grid of eighth
or sixteenth slots. The reader should target the chart format, and the grid
should stay an editing convenience.

Second, the notation expert found the sharpest argument yet for that, and it is
not about expressiveness. A chart answer can be checked: rule 1 says each
voice's events sum exactly to the bar's time signature, so a reading that does
not add up is caught. A grid answer is arithmetically unfalsifiable, because
every bar is a fixed number of slots and any set of onsets fits. That is why
the first attempt's stretched values went through unnoticed.

## The premise, corrected

The model did not prove unreliable at reading. The findings doc records the
opposite, and it is the most important fact the first attempt produced: the
same photograph Bar Line refused was pasted into an ordinary chat window with
no schema and no special instructions, and came back almost perfect, missing
one note. The spike before it scored eleven of twelve drum lines exact.

What proved unreliable was everything between the model and the editor. Take
the four losses the findings doc lists and ask what a recognition engine does
to each:

1. The prompt never taught note values, so rhythm was inferred from how far
   along the paper a note was drawn. An engine that reads notation does not
   have this failure. Genuinely fixed by the swap.
2. A sentence licensed the wrong bar division, turning a beam break inside a
   4/4 bar into a barline. An engine reads drawn barlines. Also fixed by the
   swap.
3. A drum line written at the other note value was deleted because its length
   did not match the bar's stated resolution. This is our converter, reached
   after any reader has answered. Survives the swap.
4. Doubt refused whole sheets, which cannot work, because the bars a reader
   gets wrong without knowing it are the bars it marks confident. This is our
   policy. Survives the swap.

So the engine fixes the half that the workshop branch had already fixed by
hand, in commits `2f16685` and `197c090` among others, and leaves the half that
it also fixed and that did not save the feature. All four were fixed and the
sheet still did not read reliably, which is why it came out rather than being
patched a fifth time. A reader swap is a patch of the same kind.

## What Opuscan is, on the record

From the vendor's pages and Flat's, checked 12 September 2026. The pages
themselves are not reachable from this environment, so this is what search
returned and it should be confirmed with the vendor before any money is spent.

- Built by Tutteo, the team behind Flat, on their own optical music
  recognition model, trained in house rather than licensed. It powers Flat's
  PDF import.
- It reads rhythm, pitch and layout together in context rather than symbol by
  symbol, separates instruments and voices, and attaches lyrics, chords and
  text to the right notes.
- Apps on macOS, Windows, iOS and Android. The same recognition is sold as an
  API: send a PDF or image, get MusicXML back. The API is job based, with a
  call to create a job and further calls to add pages.
- Credit packs start at $9.99 for 30 pages. One credit converts one page,
  credits do not expire, and a conversion is charged only when it succeeds.
- It is built for standard Western notation that has been engraved, meaning
  typeset by notation software or professionally printed. Handwritten music,
  guitar and bass tablature, and pages without standard notation are not
  supported.

The last line decides this. It is stated as an unsupported input, not as
reduced accuracy.

## Why handwriting is the whole question

The spike set the benchmark as the teacher's own sheets, with the same
handwriting, staff spacing and row labels as the handouts students bring. The
go line is that a student confirms a sheet faster than typing it. Against that
benchmark, an engine that does not accept handwriting does not score badly. It
does not score.

The notation expert ruled that handwritten drum notation differs from an
engraved page in kind, not in image quality, which matters because image
quality is the sort of problem a vendor fixes and this is not:

- Instrument identity rides on notehead shape (x, diamond, triangle, slash,
  circled) and on half-space staff positions: hi-hat at -0.5, ride at 0, high
  tom at 0.5, kick at 3.5, second auxiliary at 4, hi-hat foot at 4.5. Notehead
  shape and half-space placement are exactly what recognition built for
  pitched music treats as noise.
- Note value rides on hand-drawn beam count and sixteenth stubs, which is the
  one thing the first attempt's model could not infer either.
- Crash and china live on ledger lines above the staff.
- The teacher's key is a hand-drawn row label, and non-standard positions are
  what the chart format's `kit` overrides exist for. A reader with no key has
  to guess the map.

The drum coach, asked what paper a student actually has in front of them, ruled
that a reader perfect on engraved pages and useless on handwritten ones reads
the shelf rather than the assignment:

- The teacher's handwritten page is essentially the whole week's assignment for
  a first-year student, and the only paper that is both practiced daily and not
  already a digital file.
- Method book pages are engraved and there are many by page count, but a book
  page is a shelf rather than a week's work, students work out of the open
  book, and those pages are someone's copyright. A feature whose best-supported
  input is a published method book page is aimed at copying books.
- A downloaded PDF is already a file. Someone holding one needs a PDF import,
  which the spec has as out of scope, not a camera. Photographing your own
  printout to get back what you already have is worse than the path that was
  skipped.

The coach also warned against taking "supports engraved notation" at face value
for drums. Drum notation is the weakest corner of optical music recognition.
Engines built for piano and lead sheets commonly return noteheads at the right
staff heights with no drum mapping at all, which arrives as a chart where every
drum is wrong. Read the vendor's claim as a claim about pitched music until a
drum page proves otherwise.

## MusicXML is not a drum-faithful carrier

This matters whether or not Bar Line ever calls Opuscan, because MusicXML is
what any bought reader answers and it is the obvious thing to reach for.

The notation expert ruled it faithful for a good deal: written values through
`<type>`, `<dot>` and `<time-modification>`, tuplets, ties, beams, voices and
stems, repeats with `times`, voltas, a metronome mark through `<metronome>`
with `<beat-unit-dot>` which maps exactly onto the chart's tempo unit and dots,
a pickup through `<measure implicit="yes">`, and a per-measure `<time>`.

Two traps inside that, both of which would silently lose exactness:

- Read written values, never `<duration>` and divisions. Those are integer
  ticks and are inexact for five- and seven-note tuplets, which is the float
  problem in another costume.
- Read `<metronome>`, never `<sound tempo>`. The latter is a decimal
  normalised to the quarter, so a compound-meter chart comes back as quarter
  96 instead of dotted quarter 64.

What MusicXML cannot carry without a per-file guess is the part Bar Line cares
about most, which drum the notehead means. It is encoded three ways and none is
required: `<unpitched>` display step and octave, an `<instrument>` reference
into a free-text instrument name, and `<midi-unpitched>`, which is the General
MIDI number plus one. A reading from a photograph has no instrument list at
all, so the position-to-drum table is the vendor's default kit rather than Bar
Line's key, and the mapping is a guess on every file.

Technique marks are worse. Rimshot, cross-stick and rim are noteheads plus
words with no semantic element. Open, half-open and closed have proper elements
since version 3.1, but exporters also write them as text. A dead stroke shares
its element with closed. A choke has no carrier at all. A ghost note is only
parentheses round the notehead, which is graphical. Sticking arrives as lyrics
or words. Swing has no carrier of any kind.

In one place MusicXML is richer than Bar Line rather than poorer. Flams, drags
and ruffs are faithful as grace-note groups, while the chart format collapses
them to one mark and cannot hold a grace note on a different drum, which the
chart model already records as out of scope. Rhythm-slash regions, beat repeats
and multi-bar rests have no equivalent at all, and a reader should refuse them
out loud rather than drop them quietly.

One hazard belongs to the reader rather than to the format, and it would bite a
bought engine harder than it bit the model. An engine that assumes the kick is a
second voice with a down stem manufactures a voice that is not on the page. The
teacher's own sheet, which the beginner fixture was transcribed from, writes the
kick on the same up stem as the hats. A manufactured second voice then hits the
editor's voicing refusal at `grid.ts:420` onward, so the sheet is rejected for a
reason that was invented on the way in. The reader reports one voice unless it
sees drawn down stems.

So MusicXML is a good intermediate for a pitched score and a lossy one for a
drum chart, and every loss in that list is an invisible one by the drum coach's
test, because it arrives as a note in the wrong place rather than as an error.

## The ruling on what the reader should answer

The notation expert's ruling: the reader answers the chart format, restricted
to a profile. Not the editor's grid, and not MusicXML.

The grid holds onsets only, with no written values, no tuplets, nothing finer
than a sixteenth, no ties, no tremolo, no endings, no short bar and no per-bar
meter. `GridBar.uniform` exists precisely because the grid rule could not
reproduce what an author had written, which is the grid admitting in its own
source that it is a lossy view. Compare what each can say:

| Can it say | The page | Chart format | Editor's grid |
| --- | --- | --- | --- |
| A short first bar that is a pickup | yes | yes, see below | no |
| A note value finer than a sixteenth | yes | yes | no, refused |
| A triplet | yes | yes | no, refused |
| Two voices, hands and feet | yes | yes | two, but not mixed with one |
| A tie across a barline | yes | yes | no, refused |
| First and second endings | yes | yes | no, refused |
| A bar kept short with empty slots | yes | yes | yes |
| Which drum a notehead means | yes | yes, `kit` | yes |

The grid's refusals are not a bug list. They are a deliberate first cut for an
editing surface, recorded in `apps/web/src/editor/grid.ts`: a resolution of
`1/8` or `1/16` only, a slot count computed from the meter and that resolution,
the meters 4/4, 3/4, 6/8, 12/8 and 2/4, and refusals for a meter change within
the chart (line 420), anything finer than sixteenths (line 461), tuplets, ties,
tremolo, sticking, endings, more than two voices, and a chart that mixes
one-voice and two-voice bars. One meter for the whole chart, never per bar, is
stated in the comment above `setTimeSignature`.

That is a reasonable shape for a drummer tapping cells to edit a groove. It is
the wrong shape for a page of music arriving from outside. Two further parts of
the ruling, worth writing into whatever gets built:

- Per-bar doubt goes in `x.import.warnings`, which the chart model already
  documents as the home for what an importer was unsure about, and which the
  engraver never reads. This needs no schema change.
- Keep reading and spelling separate. Read the page, then normalise through the
  grid rule afterwards, and report where the spelling had to differ. Do not let
  the destination's spelling rules reach back into the reading, which is
  exactly what loss 3 was.

## The pickup bar, where the findings doc is half wrong

The findings doc says the proper fix is a meter on the pickup bar. The notation
expert ruled that half right: it gives the bar the correct internal length and
the wrong engraving.

By standard practice an upbeat bar carries no time signature of its own, is not
bar-numbered, so bar 1 is the first complete bar, carries no rests before its
notes, and is conventionally balanced by shortening the final bar. The expert
probed the current code with a chart in 1/4 followed by 4/4. The validator
accepts it today, so the format does allow the shape, but the engraver prints
"1/4" at bar 1 and "4/4" at bar 2 and numbers the pickup as bar 1. All three
are wrong for an upbeat.

The ruling is to add `bar.pickup?: true` instead. The bar's length is the sum
of its voices, it must be shorter than the meter and equal across voices, no
signature is drawn, no bar number is given, spacing is by need only, and
playback plays it once with the loop point set to the next bar. It is the one
exception to rule 1, which becomes "sums to the meter, or to the common short
length of a pickup bar", and it is permitted on bar 1 only, because a short bar
anywhere else is a real meter change and keeps `bar.timeSignature`. That leaves
`bar.timeSignature` meaning what it says, a printed meter change, rather than
carrying a silent one. That last part
is the bug the findings doc describes, where a student hears the pickup land
three beats early on every pass. The editor keeps its rule against a meter
change within a chart and allows `pickup` on bar 1 only.

A reader that sees a short first bar may answer one of exactly two things:
pickup, when the notes sit flush to the barline with no rests drawn before
them, or when the final bar is short by the complementary value; or short and
flagged. It may never stretch the drawn values, and it may never answer a time
signature. That keeps the earlier ruling that drawn values are not rewritten to
make a bar add up.

This is the first concrete thing the chart format and the editor have to grow,
and it does not depend on the reader choice at all.

## Format and documentation defects found on the way

All three are separable from photo import and none is urgent. Recording them
here so they are not found a third time.

- `event.tremolo`, an integer from 1 to 3, conflates a measured three-slash
  tremolo with a buzz, which the schema admits in its own description. MusicXML
  keeps them apart as a single tremolo of three slashes against an unmeasured
  one. The smallest fix is an `art` value of `buzz`, leaving `tremolo`
  measured.
- `simile` is one bar only, while the two-bar repeat sign is standard in drum
  charts and MusicXML carries it as a measure repeat with a slash count. The
  smallest fix is `simile: true | 2 | 4` on the first bar of the group.

One documentation defect belongs with them. The chart model's importer section
says percussion parts map by instrument name and notehead and that the rest maps
directly. For unpitched writing that oversells it, for all the reasons above,
and a photographed page has no instrument list to map by at all. Correct it
whenever someone next touches that section.

Either of the two format gaps would be a change to the chart contract, so it
touches the schema, the TypeScript types, the generated Pydantic models, both
validators, the chart model doc, the two skills and the fixtures in one pull
request. Worth a backlog line each rather than a detour on this branch.

## What a good draft is, so it can be measured

The findings doc asks for this, since a chart with two wrong notes and a chart
with a missing drum line are not the same thing. The drum coach's ruling: a
draft is good when you can confirm it by playing it, not by proofreading it. If
the student has to read the page bar by bar against the screen to find out
whether the draft is right, they have done the reading half of typing it and
still owe the tapping.

Three conditions, all required, per sheet:

1. Every drum row drawn on the page has at least one note in the draft.
2. Meter matches, bar count matches, and bar N of the draft is bar N of the
   page. A pickup kept short counts as aligned; a pickup padded out to a full
   bar does not, because the phrasing is then wrong on every loop.
3. At most about a quarter of the note-carrying cells need changing, and no
   structural edit is needed. A structural edit means re-reading.

The coach also generalised the earlier visible-wrongness ruling into a test
that works for any reader, which matters because a recognition engine fails
differently from a model. Put the draft beside the paper and read one bar. If
the difference shows up inside that bar, hand it over. If it is only findable
by comparing the whole page, or by noticing something that is not there, refuse.
Wrongness is a presence and loss is an absence, and drummers proofread
presences.

Applied to the ways a recognition engine typically fails:

- A dropped voice is invisible loss and a refusal. It survives the listening
  check too, because hands without the kick plays back as a coherent
  hands-only pattern.
- Two drums collapsed onto one line is the worst case and also a refusal. Every
  note is present, every bar sums, it grooves, and the student learns the wrong
  limb going to the wrong place. The reverse, one row read as two drums, is
  visible, because you see a tom note you did not write, so that one is handed
  over.
- A rhythmically valid bar that is not the bar on the page is visible
  wrongness, so hand it over and band it. A student checks a bar by the shape
  of the groove against the paper and hears it on the first loop.
- A wrong meter, or a barline cut in the wrong place, stays a refusal, and now
  there is a reason: each bar looks fine on its own and the error lives in
  where the bars were cut, which you can only see across the page.

There is a cheap absence check that needs no correct reading. The teacher's
sheets carry drawn row labels, so count the rows on the page against the
distinct drums in the draft. A row on the paper with no note anywhere in the
draft is a refusal with a plain reason.

## How to measure it

Per drum line, which is what the spike used, is the wrong unit for deciding
whether a draft saved anyone time. It averages absences in with errors, so
eleven of twelve reads the same whether the twelfth is a wrong kick in bar 5 or
the whole hi-hat row gone, and those are different products.

Score per sheet instead, keeping per-line accuracy as a debugging number that
never appears in the go line. Per sheet, record a verdict of Keep, Bin or
Refused, corrections as cells added, removed and moved with structural edits
counted separately, absences in their own column, whether a sheet was handed
over that should have been refused, and seconds both ways against typing the
sheet from scratch.

Go line: Keep on at least 12 of 15, zero absences, zero sheets handed over that
should have been refused, and the photo path faster on the sheets it kept. One
silently wrong sheet sinks it on its own.

Choose the 15 to cover what the teacher writes rather than to be uniformly
easy: two with a pickup, two with more than two labelled rows, two carrying
handwritten margin text, one in 6/8 or 12/8, one with a triplet or shuffle
bracket, one with two labelled exercises on a single staff line, which is the
shape that caused the wrong-barline loss the first time, and two photographed
the way a photo really happens, at an angle under kitchen light on lined paper.

Do not rebuild a per-call confidence gate. The findings doc explains why it was
withdrawn, and an engine makes it worse rather than better, because an engine's
failures are systematic where a model's are scattered. You find the absences
once, in the benchmark, and decide about the reader then.

One more thing the coach said that belongs in the go line. Typing a sheet in is
itself reading practice, and for a beginner that is not waste. The time this
feature saves is the teacher's, on sheets they wrote and already know. Measure
it on the teacher.

## The test that would settle the engine question cheaply

If the owner wants the Opuscan option closed or kept on evidence rather than on
a vendor's support page, there is a morning's work that needs no integration
and no code, because the apps exist on macOS, Windows, iOS and Android.

1. Send two engraved drum pages, clean printed drum set notation with two
   voices and x heads. Check the MusicXML for a real drum mapping, not just
   noteheads at the right staff heights. If it cannot map drums on engraved
   input, the handwriting question never has to be asked and the proposal
   closes for the cost of two pages.
2. If it can, send three of the teacher's handwritten sheets anyway, because an
   unsupported input is not always a refused one, and score them per sheet as
   above. Keep the two engraved pages in the benchmark afterwards as a control,
   so a failure on handwriting can be told apart from a failure on drums.

A credit pack is $9.99 for 30 pages and only successful conversions are
charged, so the whole test costs one pack and an afternoon. Do that before
anyone writes a line of integration.

## One small point in the engine's favour

If a reading ever does arrive as MusicXML, the chart format records its
provenance with no schema change: `rights.importedFrom` already has a
`musicxml` value, alongside `midi`, `guitarpro` and `manual`. A chart read
straight from a photograph has no honest value in that list, so the direct
route needs a schema change, with everything the ground rules attach to one.

That is a real cost on the direct route and worth naming. It is also one pull
request, against a bought reader that does not work on the sheets the feature
is for.

## Open questions for the owner

The first is from the workshop brief rather than from this evaluation.

- Are the free tier and the paid flag still part of this at all? The
  entitlements work came out with everything else.
- What does the Supabase project actually hold? Migrations 0006 (`photo_calls`)
  and 0007 (`entitlements`) were written by the first attempt and may have been
  applied, so those tables can exist while the migrations do not. No new
  migration gets written, and no number chosen, before this is answered.
- Of the ten to fifteen benchmark sheets, how many are handwritten and how many
  are engraved? Everything above assumes nearly all handwritten, which is what
  the spike says.
- Is a printed-page importer wanted as a separate thing? It is a different
  feature for a different person. Note that rule 8 already refuses a published
  status on an imported chart, and the repository rule against transcriptions of
  copyrighted parts still applies, so an importer aimed at printed method book
  pages needs that settled before it exists. Not a decision for this branch.

## Sources

- Opuscan, the product and its recognition: `https://www.opuscan.com/` and
  `https://www.opuscan.com/omr/`
- Flat on the scanner and the model behind it:
  `https://blog.flat.io/scan-sheet-music-flat-own-model/` and
  `https://help.flat.io/en/music-notation-software/omr/`
- Flat's PDF import, which the same model powers: `https://flat.io/pdf-import`
