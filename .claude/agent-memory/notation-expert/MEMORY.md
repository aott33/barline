# notation-expert memory

## How to review engrave changes
- Render: `cd packages/engrave && pnpm render ../chart-schema/fixtures/<f>.chart.json out.svg <w> --counts --labels [--numbers]`.
- No SVG rasteriser in this environment (no rsvg/cairosvg/inkscape). Verify geometry from the SVG text: SP = 9px,
  staff top y = first `<line x1=.. class staff>`; drum y = top + staffPosition*SP. PNGs handed over by the caller may be stale: `cmp` fresh SVG vs stored SVG first.
- Quarter rest path starts at cy-13 (cy = restY); whole rest rect y = restLine (hangs); half rest rect y = restLine-4.5 (sits).

## Conventions decided (2026-09-05 review of branch claude/add-zip-to-repo-fx71t4)
- Order at bar 1: clef, time signature, THEN start-repeat sign (Gould, Hal Leonard). Engraver currently draws repeat first (engrave.ts ~186-192, barPads ~95).
- Single voice: whole rest hangs from 4th line (top+SP), half rest SITS on middle line (top+2SP). Engraver uses one `restLine` for both -> half rest one space too high.
- Two voices (Gould): up voice whole hangs from top line, half sits on 4th line, quarter centred ~1.5SP; down voice whole hangs from 2nd line (top+3SP), half sits on bottom line (top+4SP), quarter centred ~4.5SP straddling the bottom line. Below-staff-on-ledger is an allowed alternative but not what drum publishers print.
- Flam grace: head must clear the main head by ~0.5 space; slur to main note is common (optional). Ghost parens need >=3px clearance from the next head.
- Tuplet number sits IN the bracket gap, centred on the bracket line, not above it.
- Counts: skip over simile bars; "+" only where an eighth-level onset exists (style, teacher-dependent).
- Bar numbers: never on bar 1; every-bar numbering acceptable for teaching material.

## Rendering issues found (see review of that date)
- 390px + labels: bar need (356px) exceeds bar width (292px); ghost ")" touches the next head. planSystems cannot go below 1 bar/system, so need is silently violated.
- Grace head at x-9 touches main head (gap 0.6px).
- Buzz "z" (11px italic) reads too small; flam not slurred; dynamic anchored at bar edge not first note.

## Catalogue review 2026-09-05 (20 charts, 390px, counts+labels)
- PNGs from the caller matched fresh renders (cmp SVGs first; still worth doing). Rasteriser: scratchpad/shot/svg2png.mjs (chromium).
- countLabels (rhythm.ts ~170-188) splits every group into equal fractions; wrong for any group not 2 units long (7/8 [2,2,3] puts "+" at 11/16 and "e + a" at 3/32 steps). Rule decided: syllables are per 1/den unit of the group, "+" only on a unit that is the midpoint of a 2-unit group; sixteenth level (e, +, a) only inside a group of exactly one quarter; groups of only quarters or longer get the beat number alone. Compound: one number per 1/den unit ("1..12" in 12/8) is the house rule; "1 + a" per dotted quarter is the drum-teaching alternative.
- beamGroups (rhythm.ts ~145-153) merges beat pairs in every non-compound meter: 3/4 gives 4+2 (wrong), 5/4 gives 4+4+2. Merge only when den=4 and num even. Fixture 2-three-four-beat uses beaming [1,1,1] as a workaround.
- Tempo: barContexts normalises to quarter bpm and tempoMark always draws a quarter. 12/8 shows quarter = 96 for dotted quarter = 64. Format needs tempo.dots (0-2) beside unit; keep quarter-normalised bpm for playback, add display fields.
- "xN" is printed for N=2 (engrave.ts ~230) and even on a bar that carries an ending; house rule says N > 2 only, and never with voltas.
- Count print form "t l" for trip/let (COUNT_PRINT, engrave.ts ~288) is not a syllable system any publisher uses.
- Sextuplet charts grow the page to 416/426 at 390 request because spacing is linear in time (slotPx * slots). Acceptable stopgap; real fix is per-onset minimum spacing with piecewise-linear xAt.
- A simile bar alone on its own system (every 2-bar chart at 390px) is legal but looks odd; publishers keep the simile beside its source bar.

## Conventions sheet (M1-5, 2026-09-06)
- Fixture `packages/chart-schema/fixtures/conventions-sheet.chart.json` (39 bars) plus `docs/conventions-sheet.md`; generator kept in scratchpad only. Every drawn mark verified visually at 1100 and 390 (rasterised with scratchpad/shot/svg2png.mjs and a clip.mjs slicer).
- Defects confirmed: tie on the last event of a bar draws nothing (engraveVoice keeps allGeo per bar); bar `text` is right-anchored at the bar end and reads as part of the next bar's section label; planSystems uses one bars-per-system for the whole chart so one sextuplet bar (need 356px) forces 2 bars/system at 1100px and grows a 390 page to 408; drum label column with 20 drums is 190px tall and only readable on the first system.
- Doc vs engraver: chart-model.md says dead stroke is a dot inside the head, SKILL.md and engrave.ts draw "+". Ask the teacher, then align the doc.
- Counts over a quarter triplet print "1 trip let 2 trip let"; over a sextuplet "1 +". Both defensible, both open questions for the teacher.

## Environment correction (2026-09-07)
- There IS a rasteriser: `<scratchpad>/venv/bin/cairosvg in.svg -o out.png -s 2.5`. Earlier note saying none exists is wrong.
- Fast trick for previewing a y-position fix without editing the repo: post-process the SVG, wrap the glyph elements in
  `<g transform="translate(0,-4.5)">`, re-rasterise. Used it to check the down-voice rest height.

## Two voices in the editor: ruling for M3-60 (2026-09-07)
Measured over the 40 fixtures: 19 carry a down voice; the down voice is exactly {kick, hhfoot} in all of them; no foot in
an up voice while a down voice exists; no drum in both voices of a bar; no [down, up] ordering.
- VOICING IS PER CHART in the editor (`Grid.voicing: "one" | "hands-feet"`), while the FORMAT stays per bar. 18/19 two-voice
  fixtures are uniform; the one mixed chart (conventions-sheet bars 22-24) is a specimen sheet, not a piece. Mixing makes
  rest heights jump between bars because `engrave.ts:375` computes `single` per bar. Editor refuses a mixed chart.
- IT IS A CONTROL, NOT INFERRED. 12 of the 19 two-voice charts are fully collapsible (every foot onset coincides with a
  hand onset), so the notes alone would have said "one voice" for charts a teacher deliberately wrote in two.
  Collapsing stays a display preference; never a save.
- DEFAULT SINGLE VOICE. Beginner charts survive it because the hats play every eighth, so every kick shares a stem.
  Trigger to suggest two voices: any slot where a foot row is on and no hand row is on. Only single-voice fixture that
  crosses it: catalogue/2-kick-doubles-groove (kick double on 3-e, beam implies the hands played the "e").
- DOWN VOICE USES THE SAME onset-to-duration rule as the up voice (grid.ts:15-30 boundary rule), plus rest consolidation:
  empty half bar -> one half rest, empty bar -> one whole rest, never straddling the middle of the bar.
  Kick on 1 and 3 in 4/4 = `1/4 kick, 1/4 rest, 1/4 kick, 1/4 rest`.
  Rejected alternatives, tested against the corpus: uncapped fill-to-next-note gives half notes (open noteheads on a kick);
  half-bar fill capped at a dotted quarter gives `1/4. + 1/8 rest` for kick on 1 and 3, which nobody prints.
  Cost of the ruling: 3 fixtures get respelled (3-bossa-cross-stick bars 1-2 dotted quarters, 3-sixteenth-hihat-open-hats
  bar 1, 4-linear-funk bars 1-2). Consolidation is what makes conventions-sheet bar 23 and ghost-groove bar 4 match.
- EMPTY VOICE: when the switch is on, every bar carries both voices, the silent one holding a whole rest (chart model
  line 48: a present voice must be complete). Feet-but-no-hands is the same the other way up. Do not store a chart whose
  down voice is empty in every bar: keep the switch unavailable until the chart has a foot note.

## Rendering issue found (2026-09-07, still open)
- engrave.ts:591 down-voice rest y = `top + 4.5*SP` = exactly hhfoot's staff position, so rests land in the hi-hat foot's
  space and read as rests for that one drum ("x, rest, x" down the foot line). The comment at 585-590 claims the down voice
  stays "around the bottom line"; the bottom line is 4*SP. Fix is `top + 4*SP`, which also lines the quarter rest up with
  the half rest (593) and the whole rest (592). Latent today (no fixture has hhfoot plus rests in one down voice), live as
  soon as a teacher can write a foot part. Earlier memory entry said 4.5SP "straddling the bottom line" was intended; on
  a drum staff it is not, because 4.5 is a drum position.

## Validator gaps noticed while ruling M3-60
- Two voices with the same `stem` is schema-legal; engrave.ts:378 keys a Map by stem so the second overwrites the first.
- The same drum in both voices of one bar is schema-legal and prints two heads at one staff position with opposed stems.
Neither blocks M3-60; both are worth rules 9 and 10 once the editor starts producing two-voice charts.

## Meters and repeats in the editor: ruling for M3-5 (2026-09-08)
- Probe harness: scratchpad/m35/ (vitest config aliasing barline-engrave and @barline/chart-schema to the package src, plus
  meters.probe.ts calling chartFromGrid directly). Run with `pnpm exec vitest run --root <scratch> --config <scratch>/vitest.config.ts`
  from apps/web. Chromium screenshots need --window-size taller than the SVG or they clip silently (the SVG was fine).
- Meters accepted: 2/4, 3/4, 6/8, 12/8. Refused for now: 5/4 (needs a grouping control before the dotted-quarter reach can be
  decided), 7/8 (grouping control, countLabels wrong for 3-unit groups).
- Confirmed defects in grid.ts for compound meter: limitFrom (315-321) halves a 3/8 group to 3/16, so a 6/8 bar of six hats
  writes `1/8 1/16 1/16r 1/8 ...`; 2/4 refuses the dotted quarter from beat 1 (mid protection, 358); halfRests consolidation
  gives a dotted half rest for half a 12/8 bar; addBar (719) builds 4/4 bars whatever the chart's meter; empty non-4/4 bar
  is written as per-beat rests instead of one rest of the bar's length.
- Compound rule decided: divisions are the three eighths; from a division a note runs to the next onset or the beat end
  (1/16, 1/8, 3/16, 1/4, 3/8 from the beat; 1/16, 1/8, 3/16, 1/4 from the 2nd eighth; 1/16, 1/8 from the 3rd); off-sixteenths
  write 1/16 only, except the beat midpoint (slot 3 of 6) may run to the beat end as a dotted eighth (the ♪. ♪. pair).
  Rests: dotted quarter for a whole beat, quarter allowed at the start or end of a beat, never a dotted eighth rest in
  compound, never across a beat. No cross-beat reach in compound. No half-bar rest consolidation in compound.
- Bar rest in any meter: one rest event of the bar's length (1/2 in 2/4, 1/2 dotted in 3/4 and 6/8, 1/1 dotted in 12/8);
  engrave.ts:601 already draws it as a centred whole rest with no dot (verified in render). Needs a doc line, no schema change.
- Counts: 6/8 prints "1 2 3 4 5 6", "+" only under an eighth that carries a sixteenth; 12/8 "1..12" (verified). Kept as the
  house rule; "1 + a" per dotted quarter is the coach's alternative and lives in rhythm.ts countUnit, not the editor.
- Repeats: editor always writes repeatStart explicitly (validate.ts:44 only tolerates an implicit start when repeatEnd is
  on bar 0 itself); count default 2, control 2..8, "xN" prints for N > 2 only; no nesting or overlap; deleting a start bar
  moves the start to the next bar of the passage, deleting an end bar moves the end back, a one-bar passage drops both.
  Endings out of scope (refuse charts with `ending`, only 3-triplet-fill and conventions-sheet carry one). Simile carried
  through untouched; editing a bar clears simile on it and on the simile run that follows it; the editor never writes simile.
- Playback (not engraver): playback.ts:45-47 and transport.ts:364-365 click every 1/den, so a 12/8 chart gets a 12-click
  count-in at eighth speed. Should follow beatGroups.
- 12/8 time signature at 420px: "12" sits 4px from the start-repeat thick bar (padL treats every signature as 28px). Style only.

## Photo import second attempt: reader target and the pickup (2026-09-12)
Photo import was cut from the product later the same day. What stands without a reader: the pickup ruling (filed as M3-122), the buzz collision (M3-123), the two-bar simile (M3-124), and the MusicXML traps if an importer is ever built again. The reader-target ruling is archive unless one is.
Asked to rule on MusicXML vs the chart format as the thing a photo reader answers, plus the pickup bar.
- MUSICXML IS NOT A DRUM-FAITHFUL CARRIER. It is faithful for written values (`<type>`+`<dot>`+`<time-modification>`,
  never `<duration>`/divisions, which are integer ticks and inexact for 5- and 7-tuplets), tuplets, ties, beams (explicit,
  which Bar Line discards and re-derives), voices and stems, repeats with `times`, voltas, `<metronome>` with
  `<beat-unit-dot>` (maps exactly to tempo.unit/dots; never read `<sound tempo>`, a quarter-normalised decimal),
  `<measure implicit="yes">` for a pickup, per-measure `<time>`.
  It needs a PER-FILE MAPPING GUESS for: which drum (triple-encoded and no leg required - `<unpitched>` display-step/octave,
  `<instrument>`->`<score-instrument><instrument-name>` free text, `<midi-unpitched>` = GM+1; a photo source has no
  instrument list at all, so the position->drum table is the vendor's default kit, not Bar Line's KEY); every technique mark
  (rimshot/crossStick/rim are noteheads circle-x/x/slash plus words, no semantic element; open/halfOpen/closed have
  `<technical><open/>/<half-muted/>/<stopped/>` since 3.1 but exporters also use `<words>o</words>`; dead stroke shares
  `<stopped/>` with closed; choke has no carrier); ghost (only `<notehead parentheses="yes">`, graphical); sticking
  (`<lyric>`/`<words>`). No carrier at all for `swing`.
- CHART-FORMAT COLLISION FOUND: `event.tremolo` 1..3 conflates a measured 3-slash tremolo with the buzz (z). MusicXML
  distinguishes them (`<tremolo type="single">3` vs `type="unmeasured"`). Smallest fix: add `art: "buzz"`, keep tremolo measured.
- `simile` is one bar only; the 2-bar repeat sign is standard in drum charts and MusicXML carries it
  (`<measure-repeat slashes="2">2`). Smallest fix: `simile: true | 2 | 4` on the first bar of the group.
- RULING: the reader answers the CHART FORMAT, restricted to a profile, not the editor grid and not MusicXML. The grid
  holds onsets only and no written values, no tuplets, nothing finer than 1/16, no ties/tremolo/endings, no short bar and no
  per-bar meter; `GridBar.uniform` exists precisely because the grid rule could not reproduce what an author wrote.
  A chart answer is checkable (rule 1, voices sum to the meter); a grid answer is arithmetically unfalsifiable, which is why
  the first attempt's stretched values went through. Per-bar doubt goes in `x.import` (the engraver never reads `x`).
  Keep reading and spelling separate: normalise through the grid rule afterwards and report where the spelling differs.
- PICKUP: the findings doc is HALF WRONG. A meter on the pickup bar is the right internal length but the wrong engraving.
  Gould (Behind Bars, upbeats): an upbeat bar carries NO time signature of its own, is not bar-numbered (bar 1 is the first
  complete bar), carries no rests before its notes, and the last bar is conventionally shortened by the upbeat's value.
  Verified with a probe (scratchpad/pickup.chart.json, 1/4 then 4/4): validateChart returns [] (so the format accepts it
  today) but engrave.ts:162 and :313 print "1/4" at bar 1 and "4/4" at bar 2, and engrave.ts:347 numbers the pickup 1.
  RULING: add `bar.pickup?: true`; the bar's length is the sum of its voices, must be < the meter and equal across voices;
  no signature drawn, no bar number, spacing by need only, playback plays it once and the loop point is the next bar.
  Editor keeps "no meter change within a chart" (grid.ts:420) and allows `pickup` on bar 1 only.
- A READER SEEING A SHORT FIRST BAR may answer only: pickup (bar 1, notes flush to the barline, no rests drawn before them,
  and/or a final bar short by the complementary value), or short-and-flagged. It may never stretch the drawn values and may
  never answer a time signature.
- HANDWRITTEN VS ENGRAVED is a difference in kind, not image quality: drum notation loads instrument identity onto notehead
  SHAPE (x, diamond, triangle, slash, circled) and on half-space positions (hihat -0.5, ride 0, tom1 0.5; kick 3.5, aux2 4,
  hhfoot 4.5), which is exactly what pitched-notation OMR treats as noise; note VALUE rides on hand-drawn beam count and
  sixteenth stubs; crash/china live on ledger lines above the staff; the teacher's key is a hand-drawn row label, and
  non-standard positions are what `kit` overrides are for.

## Print sheet ruling for M3-125 (2026-09-15)
- Page: 680 CSS px = 179.9 mm at 96 dpi (A4 inside 15 mm margins; Letter gets 3 mm more each side). Engrave at 680, scale 1:1, never scale the SVG up or down. SP 9 px = 2.38 mm, staff 9.5 mm: top of the method-book range (Hal Leonard/Alfred beginner staves 8 to 9.5 mm; Gould part size 7 to 7.5 mm). Stroke weights are already Bravura defaults (staff 1 px = 0.13 SP, thin barline 1.4 px = 0.16 SP), so print them black, not grey.
- Bars per system at 680: eighth-note beginner bars 2 per system (need ~220 px, avail 582 with labels); sixteenth bars 2; simple quarters 4. systemH 124 to 168 px, SYS_GAP 16.
- Page budget: design to Letter (the shorter page): 279.4 - 30 = 249 mm = 941 px; A4 gives 1009 px. Header ~110 px, paragraph ~100 px, so 4 to 5 systems on page 1. Never shrink to fit; flow at system boundaries; header stays with the first system; paragraph stays with the last system.
- Page content order: title, subtitle, staff (tempo and time signature live on the staff only, not repeated as text), teacher's line, practice paragraph, small footer (app name, page x of y). Counts and labels follow the chart's on-screen setting; when labels are off print a one-line drum key. Bar numbers for charts over 8 bars only, at system starts.
- Ink on paper: everything #000000; labels and bar numbers may be #444444 at most; staff lines never grey.

## Subdivision tag ruling for M3-9.4 (2026-09-15)
- tags.subdivision is the counting grid: the one grid a student can count the whole chart in. Straight grids nest (eighths beside sixteenths is sixteenth, never mixed); mixed is two grids that do not nest (straight sixteenths beside a triplet/sextuplet) or a ratio the enum has no word for.
- Rule: every struck note counts, rests never; a note in a tuplet takes the tuplet's grid (real inner length 1/6 or 1/12 triplet, 1/24 sextuplet, else mixed); a note outside takes its onset grid (quarter, eighth, sixteenth, finer is mixed), the written value never matters; floor per meter is the meter's unit (x/8 meters count in eighths, x/16 in sixteenths, x/4 can be quarters); join: mixed if any mixed, tuplet plus sixteenths is mixed, tuplet plus coarser is the finer tuplet grid, else finest straight grid; nothing struck means no tag; no recurrence threshold.
- Retagged on the ruling: 2-four-bar-groove-snare-floor-fill, 2-four-sixteenths-snare-fill-on-beat-4, 2-single-stroke-roll-quarters-eighths-sixteenths, 3-pad-double-strokes (mixed to sixteenth), 4-seven-eight-groove (eighth to sixteenth), example-ghost-groove (sixteenth to mixed). 5-gospel-fill-hihat-foot stays mixed.
- Implemented as subdivisionOf in apps/web/src/editor/grid.ts, written by withDerivedTags on save; a catalogue-wide test in grid.test.ts holds the agreement. The measurement script was scratchpad/subdiv2.py, not in the repo.

## Triplets in the editor: ruling for M3-59 (2026-09-15)
- Whole-bar third resolution "1/12", simple meters only (three cells a beat); refused in 6/8 and 12/8, where the beat already is three eighths. The 4/4 shuffle is cells 1 and 3 of each beat.
- Write per beat: none struck is a rest by the ordinary rule (never a wrapper of rests); cell 1 only is a plain 1/4, no wrapper; else one {tuplet: {actual 3, normal 2, base 1/8}} with each note running to the next struck cell or the beat end and an explicit 1/8 rest per empty cell before a note. 1+3 = [1/4, 1/8], 1+2 = [1/8, 1/4], 2 = [r, 1/4], 3 = [r, r, 1/8]. No bracket key (default true; the engraver hides it under a full beam, Gould). No ties, no dots.
- Read: accept only 3:2 over 1/8 in a simple meter, starting on the beat, inner events 1/8 or 1/4 with no dots, tie or tremolo; a bar with one is a 1/12 bar and any onset not a twelfth is refused as mixing. Everything else stays refused as "tuplet". 2-shuffle-hihat-backbeat, 3-jazz-swing-ride-hihat-foot and 4-half-time-shuffle-ghost-notes round-trip unchanged.
- Switching: 8ths to Trips maps beat to cell 1 and "and" to cell 3 (swing it); Trips to 8ths drops cell 2; 16ths to Trips keeps beat and "+"; Trips to 16ths drops cell 2.
- Nothing changes in the engraver or playback; counts already read "1 trip let". Per-beat mixing and the 1/24 sextuplet grid are M3-131.

## The Key's rest rows (M3-132, 16 September 2026)

- Rests in Notation help are drawn directly with the engraver's glyphs at the single-voice heights (whole hanging from the second line, half on the middle line, the rest glyphs centred on it, one dot in the space above), one row per value, longest first, no clef. Never through `excerpt`: a lone rest that fills its excerpt bar prints as a whole rest whatever it is called (engrave.ts, the whole-bar test). A test in legend.test.ts holds the key's heights to the engraver's.
- Classify a rest the way the engraver draws it: a voice that is one rest of its bar's length is a whole rest whatever its written value, and so is a written 1/1; a rest inside a tuplet is the plain rest of its written value.
- Note values, ties and tuplets, if drawn (M3-133), go through `excerpt` with a meter per item: 3/8 for a dotted quarter and for an eighth tied to a quarter, 2/4 for a half note and a quarter triplet, 4/4 for a whole note. A tie on the last event of a bar draws nothing.

## Seconds on one stem (M3-134, 16 September 2026)

- Every neighbour in KEY is half a space from the next, so any adjacent pair on one stem is a second. Rule, shipped in `chordOffsets` (engrave.ts): sort heads from the stem's base (up: lowest first; down: highest first), first head on the normal side, each next head crosses the stem when it is under a space (zero included) from the previous and the previous is on the normal side (Gould's zigzag). Displaced x = x plus or minus 9.2. Stem, beams, marks, counts stay; the head's own dots, parentheses, circle, slash, choke and tie end follow it; grace notes stay at chord x minus 12. One ledger per chord per row spanning the chord's x and every head on the row, plus 8 each side (so a down-stem second runs from the displaced head to the chord's x). `planBar` adds the shift to `after` (up) or `before` (down) for a displaced onset.
- Labels unchanged: they name rows, not heads. Census 16 September 2026: no fixture has such a pair, so no golden moved.
- Rejected: drawing the crash only (the engraver never drops a written note; playback sounds it) and an editor refusal (the editor's own rows produce ride with high tom; snare with low tom is the commonest real pair). The coach's "a crash on the beat replaces the hat" is an editor hint, not filed.
