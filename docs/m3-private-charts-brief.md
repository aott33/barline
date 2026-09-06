# M3 brief: private charts and the editor

Goal: a teacher writes a two-bar beat on a phone in a lesson, plays it and sends the student a link; the student has it before they get home. Each account sees only its own charts; photo import gets a go or no-go. Local-first: a chart is written locally and syncs like settings; the editor works signed out. See `docs/photo-import-spike.md`. Supersedes M2-3, M2-5, M2-30 and M2-31.

## Stories in build order

- [x] M3-1 Private charts table and RLS | done | backend dev then tech-lead
  As a learner, I want a chart I write stored under my account and nobody else's, so that it follows me between devices.
  - Migration 0004: `public.charts` on the 0002 pattern with a client-generated id, owner, rights columns, chart JSON and `deleted_at`; owner-only select and delete; insert and update only for the API's role.
  - Constraints: never `published` with `source = 'imported'`; `status = 'private'` for now; 64 KB per chart, 200 per account. Catalogue charts stay in the repo.
  - pgTAP: two users, anon, cascade, both constraints refuse, schema guard passes.

- [x] M3-2 Validated write path | done (client seam only; the UI and queue wiring are M3-3) | backend dev then tech-lead
  As a learner, I want a chart saved to my account only when it is valid, so that every device can render and play it.
  - M2-19 first. `PUT` and `DELETE /charts/{id}` on FastAPI as Vercel Python functions run the schema and eight rules; 422 names the rule and bar; owner from the token; tests for valid, invalid, wrong owner, expired token.
  - Recommendation: FastAPI on Vercel over a Supabase Edge Function, because the Python service already holds the generated models, validator and JWT design, and the photo model call is Python; an Edge Function is a second runtime.
  - Server secrets in Vercel server env, never `VITE_` (CLAUDE.md amended in the PR); `pushCharts` calls the API, pulls read Supabase, the client validates first.

- [ ] M3-3 My charts in the library | todo | frontend dev then tech-lead
  As a learner, I want my own charts beside the catalogue, so that I practise them with the same tools.
  - `barline.charts.v1` local store, validated on read, works signed out; a My charts section with New chart; opens in ChartScreen with the full dock.
  - Syncs like favourites: one queue slot per chart, latest write wins, deletion as `deleted_at`; two-device test both orders. Download as JSON.

- [ ] M3-4 Editor, first cut: a 4/4 beat on a phone | todo | frontend dev then drum-coach then notation-expert
  As a teacher, I want to write a beginner beat on my phone in a minute, so that a student leaves with the chart in their pocket.
  - Title, tempo, a row per drum, a grid of eighths or sixteenths per bar (D1); tap toggles a hit; long-press sets accent, ghost, open hi-hat, flam or cross-stick; add and delete bar; undo and redo.
  - Grid to chart by the gap-to-next rule, single voice; live preview is ChartView, the same engraver; Play is the same transport; Save writes a private chart (`source: original`) locally.
  - Every tested action sequence passes `validate`; tapping in the teacher's sheet reproduces `teacher-beats.chart.json` bar for bar (test).

- [ ] M3-5 Editor, second cut: meters, repeats, open existing | todo | frontend dev then notation-expert
  As a teacher, I want 3/4 and 12/8, repeats and a catalogue beat to start from, so that a lesson sheet fits without workarounds.
  - 4/4, 3/4 or 12/8 (dotted quarter tempo mark); repeat from bar to bar with a count, drawn and played.
  - Make a copy of a catalogue chart inside the subset; outside it, "This chart uses notation the editor cannot edit yet" (tested with the sextuplet chart).
  - Chart to grid to chart is identical for every editable fixture (test).

- [ ] M3-6 Share a chart with one link | todo | backend dev then frontend dev then tech-lead
  As a teacher, I want a link that puts my chart in a student's library, so that the beat from the lesson is on their phone tonight.
  - Share only on an owned chart with `source = original`; a trigger refuses a share for an imported chart (tested).
  - Migration 0005: `chart_shares` (token, chart, owner, thirty-day expiry) on the RLS pattern; anon reads only the chart for a live token.
  - `#/share/<token>` shows the chart read-only; Save to my charts copies it under a new id to the account (or the device, signed out), carrying `x.sharedFrom.chartId` and no names; copies are independent (tested); no live collaboration.

- [ ] M3-7 Photo import spike | todo | backend dev then drum-coach then owner
  As a teacher, I want to photograph the sheet I handed out, so that it becomes a draft the student confirms rather than retypes.
  - Benchmark: the teacher's own sheets (ten to fifteen) plus five Barline prints, some in poor light, never in the repo; a `services/api` script scores lines exact, wrong lines flagged, bar count, seconds, cost.
  - Go line: 80 percent of lines exact on the sheets, 95 on prints, bar count always right, every wrong line flagged, under 30 seconds and the owner's cost cap; otherwise the slot goes to MIDI and MusicXML import. Decider: owner with the drum-coach.
  - On go: the API keeps the photo only for the request; the editor opens on the first uncertain bar with the photo above the grid; Save waits until every bar is confirmed by tap; the chart is `source: imported`, `importedFrom: photo` (enum addition, full contract PR), never shared or published.

## Explicitly out

- Free-form notation editing of arbitrary music: no tuplets, ties, two voices, dynamics, kit overrides or other meters; such charts open read-only.
- MIDI import or input, audio recognition, a marketplace or public gallery, comments.
- Publishing user charts to the catalogue (D2).

## Questions for the drum-coach

- A beginner's first months: which drums first, eighths or sixteenths, accents and ghosts, open hi-hat, how many bars, repeats or written out, counts in the header, toms for fills?
- Does the teacher write at the kit, portrait or landscape?
- The teacher's own sheets: notation, paper, bars per sheet, handwriting conventions, mix of beats, fills and rudiments, and whether any copies a published book, which must never be saved.

## Questions for the notation-expert

- The version one subset: single voice stem up only, or two voices when the kick falls alone; which articulations.
- Gap-to-next on a sixteenth grid gives a dotted eighth for a hit on the beat followed by the "a": right, or an eighth and a sixteenth rest? Rests at an empty beat?
- The 3/4 and 12/8 grids; which fixtures must round-trip; whether `importedFrom: photo` is right.

## Owner decisions, proposed defaults

- D1 Grid resolution: per bar, eighths by default with a sixteenths switch; cells never under 36 px, scrolling sideways in portrait. After the drum-coach answers.
- D2 Publishing user charts to the catalogue: no in M3, no path planned.
- D3 Editor for signed-out users: yes; the chart lives on the device and uploads on sign-in via the handover flow.
