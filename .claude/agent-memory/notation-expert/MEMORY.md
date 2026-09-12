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

## Photo import: the "still to check" mark in the editor preview (decision 3 of docs/2-0-paper-to-phone-brief.md, 2026-09-12)
- Ruled: a flat tint on the bar box (`.bar-check`, fill only, rx 4, same extent as `.bar-current`), no glyph, bar number unchanged.
  Fill under, the dashed amber `.bar-selected` stroke over: two channels, so both show on one bar. Verified on a dark composite
  of teacher-beats at 390 (scratchpad d3/composite.mjs + cairosvg in scratchpad/venv): blue 0.14 countable, 0.20 heavy, teal reads "ok".
- Colour role is new: `--check: #7CC0EE`, `--check-tint: rgba(124,192,238,0.16)`; print `#1F6FA8` / 0.12. Blue because amber is the
  loop, the open bar and the playhead, red is error, and blue vs amber is the safest pair for colour-blind readers. Not hidden in print
  (a printed draft is a proof copy); no animation, so reduced motion needs nothing.
- Timing refinement of the coach's rule 4: the mark stays while its bar is open and clears when the teacher leaves it, edits it or
  saves; otherwise open and marked could never coexist and the draft opening on its first uncertain bar would show no mark there.
- Accessibility: the preview SVG is one role="img"; no per-bar stop. The count goes on its aria-label ("..., 3 bars still to check");
  the per-bar name is the grid's collapsed header button ("Open bar 4, Beat 4, still to check"), with a visible "To check" tag
  (aria-hidden) and a 3px inset `--check` stripe on `.pad__bar.is-check`.
- Convention: the teacher's highlighter band is the mark a drummer knows; the proofreader's pencil "?" above the bar is the
  monochrome alternative; a boxed number is a rehearsal mark and must never be used for this; editorial brackets and "sic" are
  for critical editions, not drum charts.
- ChartView gains `marked?: readonly number[]` (default empty); the chart screen and the shared view never pass it.

## Photo reader: drawn values against bar length (2026-09-12)
- Ruled: drawn note values are never rewritten to fill a bar. An undrawn barline is an inference and may not
  override a drawn beam, so divide the bars to make the drawn values fill the meter before concluding a bar is
  short. Editorial practice is to supply what is absent (a rest, a barline) and mark it, never to renotate what
  is present.
- The case: a handwritten 4/4 sheet, four beamed groups of four eighths, two groups per system, no barlines
  drawn. Correct reading is two bars of eight eighths, the standard half-bar beam break between the groups.
  The reader split each system at the gap and then stretched the eighths to quarters so each half added up,
  silently and with no bar flagged. The grid has no duration field, so a promoted value is structurally
  unreportable downstream: this is the reader's most serious failure mode because the output looks clean.
- Flagging: no flag when merging groups contradicts nothing on the page. Flag every bar left short under drawn
  barlines. `GO_LINE = Fraction(1, 2)` (reader.py) then refuses a sheet whose bars are mostly short, which is
  the intended outcome; flagging the merge case would wrongly refuse a clean sheet.
- No schema change needed: unstruck slots carry the silence and `confident: false` carries the doubt. Verified
  by running the literal short-bar reading through `chartFromGrid` (apps/web/src/editor/grid.ts): a half-struck
  4/4 bar at eighths draws as four beamed eighths then two quarter rests, so the honest fallback is always
  readable back.
- Root cause was the prompt, which taught the staff key and the slot count but never how to read a note value
  from beams, flags or stems, leaving the model to infer slots from horizontal position on handwritten paper.
- The prompt sentence that licensed the split, "Two beats written on one staff line are two bars", was protecting
  a real case with the wrong words: "beats" there was the drummer's word for a groove, from the spike's line
  about a staff line holding two labelled exercises (the teacher-beats fixture, six one-bar exercises two to a
  line). Replaced by "A staff line often holds more than one bar, and a label or an exercise number above a group
  is a bar of its own", placed before the metrical rule so labels are the first test and arithmetic the fallback.
  Order in the paragraph is load-bearing: values, then labels beat arithmetic, then arithmetic.
- Edit 2 restored documented intent rather than setting new policy: docs/photo-import-spike.md already ruled that
  a bar short of the meter with no rests drawn is completed with rests and flagged.
