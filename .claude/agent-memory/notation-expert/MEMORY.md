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
