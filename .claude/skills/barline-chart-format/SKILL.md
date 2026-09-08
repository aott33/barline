---
name: barline-chart-format
description: How to read and write a Barline chart JSON file, the nine validation rules, and how to validate and render one. Load whenever creating, editing or reviewing chart files or fixtures.
---

# Barline chart format 1.0

Schema: `packages/chart-schema/schema/barline-chart.schema.json`. Design notes: `docs/barline-chart-model.md`. Types: `packages/chart-schema/src/index.ts`. Fixtures: `packages/chart-schema/fixtures/`.

## Shape

```
chart: schemaVersion "1.0", id, title, tempo {bpm, unit?, dots?}, timeSignature {num, den}, bars[], tags, rights, playback, notes
bar: section?, text?, dynamic?, timeSignature?, tempo?, repeatStart?, repeatEnd?, ending?, simile?, voices[]
voice: stem "up" | "down", events[]
event: { dur "1/8", dots?, notes: [{drum, art?, sticking?}] } or { dur, rest: true }
tuplet: { tuplet: {actual, normal, base}, events: [event...] }
```

Durations are strings ("1/4", "1/8", "1/16") plus a dot count. Positions are never stored. A tempo is bpm counted in `unit` (default "1/4") with `dots`; 6/8 and 12/8 charts write `{ "bpm": 64, "unit": "1/4", "dots": 1 }` for dotted quarter = 64, and playback converts to quarters exactly. A tuplet's inner events sum to actual x base; the wrapper takes normal x base of real time.

Drum ids: kick, kick2, snare, tom1, tom2, tom3, floor, floor2, hihat, hhfoot, ride, crash, crash2, china, splash, cowbell, tambourine, clap, aux1, aux2.

Articulations: accent, marcato, ghost, flam, drag, ruff, rimshot, crossStick, rim, open, halfOpen, closed, bell, edge, choke, dead.

## The nine rules (implemented in both `packages/engrave/src/validate.ts` and `services/api/barline_api/chart/validate.py`)

1. Each voice's events sum exactly to the bar's time signature.
2. Tuplet inner sum equals actual x base.
3. No drum struck twice in one event.
4. Articulations fit the instrument: open/halfOpen/closed/bell/edge/choke only on cymbals; rimshot/crossStick/rim only on drums; ghost and accent never together.
5. Endings within a repeated passage run 1, 2, 3 in order.
6. repeatEnd needs an earlier repeatStart, or sits on the first bar (an implicit start). Playback expands repeats the same way.
7. Any drum id outside the standard list must be declared in `kit` (the schema accepts any lowercase id; this rule checks the declaration).
8. `rights.status = published` is not allowed when `rights.source = imported`.
9. Size: at most 200 bars, 64 events in a voice (tuplet members counted), and title 120, author 120, subtitle 200, notes 2000, section and text 40 characters. The schema carries the same bounds.

## Workflow

- Validate: `cd packages/engrave && pnpm test` (TypeScript) and `cd services/api && uv run pytest -q` (Python). Both read the same fixtures.
- Render: `cd packages/engrave && pnpm render <chart.json> out.svg 420 --counts --labels`, then read the SVG or rasterise it to check.
- Minimal beginner bar (single voice, money beat): eight events of `dur "1/8"`; hihat on all, snare on events 3 and 7, kick on events 1 and 5.
- Tags come only from `packages/chart-schema/taxonomy.json`. Difficulty follows the rubric in `docs/barline-catalogue-schema.md`.
