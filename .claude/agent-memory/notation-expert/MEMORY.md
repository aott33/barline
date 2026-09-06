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
