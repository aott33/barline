# M3 brief: private charts and the editor

Goal: a teacher writes a two-bar beat on a phone in a lesson, plays it and sends the student a link; the student has it before they get home. Each account sees only its own charts. ~~Photo import gets a go or no-go.~~ It got a no-go: built, taken out in PR 84, and cut on 12 September 2026. Local-first: a chart is written locally and syncs like settings; the editor works signed out. See `docs/photo-import-spike.md`. Supersedes M2-3, M2-5, M2-30 and M2-31. Brought in line with what shipped on 8 September 2026: every story below is marked with what happened to it, and the questions at the end carry their answers.

## Stories in build order

- [x] M3-1 Private charts table and RLS | done | backend dev then tech-lead
  As a learner, I want a chart I write stored under my account and nobody else's, so that it follows me between devices.
  - Migration 0004: `public.charts` on the 0002 pattern with a client-generated id, owner, rights columns, chart JSON and `deleted_at`; owner-only select and delete; insert and update only for the API's role.
  - Constraints: never `published` with `source = 'imported'`; `status = 'private'` for now; 64 KB per chart, 200 per account. Catalogue charts stay in the repo.
  - pgTAP: two users, anon, cascade, both constraints refuse, schema guard passes.

- [x] M3-2 Validated write path | done (client seam only; the UI and queue wiring are M3-3) | backend dev then tech-lead
  As a learner, I want a chart saved to my account only when it is valid, so that every device can render and play it.
  - M2-19 first. `PUT` and `DELETE /charts/{id}` on FastAPI as Vercel Python functions run the schema and the rules (eight then; nine since rule 9, the size bound, came with the second security review); 422 names the rule and bar; owner from the token; tests for valid, invalid, wrong owner, expired token.
  - Recommendation: FastAPI on Vercel over a Supabase Edge Function, because the Python service already holds the generated models, validator and JWT design; an Edge Function is a second runtime. The photo model call was a fourth reason at the time and is gone with the feature.
  - Server secrets in Vercel server env, never `VITE_` (CLAUDE.md amended in the PR); `pushCharts` calls the API, pulls read Supabase, the client validates first.

- [x] M3-3 My charts in the library | done | frontend dev then tech-lead
  As a learner, I want my own charts beside the catalogue, so that I practice them with the same tools.
  - `barline.charts.v1` local store, validated on read, works signed out; a My charts section with New chart; opens in ChartScreen with the full dock.
  - Syncs like favourites: one queue slot per chart, latest write wins, deletion as `deleted_at`; two-device test both orders. Download as JSON.

- [x] M3-4 Editor, first cut: a 4/4 beat on a phone | done | frontend dev then drum-coach then notation-expert
  As a teacher, I want to write a beginner beat on my phone in a minute, so that a student leaves with the chart in their pocket.
  - Title, tempo, a row per drum, a grid of eighths or sixteenths per bar (D1); tap toggles a hit; long-press sets accent, ghost, open hi-hat, flam or cross-stick; add and delete bar; undo and redo.
  - Grid to chart by the gap-to-next rule, single voice; live preview is ChartView, the same engraver; Play is the same transport; Save writes a private chart (`source: original`) locally.
  - Every tested action sequence passes `validate`; tapping in the teacher's sheet reproduces `teacher-beats.chart.json` bar for bar (test).

- [x] M3-5 Editor, second cut: meters, repeats, and copy a catalogue chart | done 8 September 2026, on the drum-coach's and the notation expert's rulings | frontend dev then notation-expert. Shipped as 4/4, 3/4, 6/8 and 12/8 (one choice for the chart, dotted quarter tempo in six and twelve), repeats from bar to bar with a count of 2 to 8, and Edit a copy on any catalogue chart the editor can hold. Opening your own chart already worked from M3-4, so that half was retitled out on 7 September. 39 of 48 charts round-trip identically.
  As a teacher, I want 3/4 and 12/8, repeats and a catalogue beat to start from, so that a lesson sheet fits without workarounds.
  - 4/4, 3/4 or 12/8 (dotted quarter tempo mark); repeat from bar to bar with a count, drawn and played.
  - Make a copy of a catalogue chart inside the subset; outside it, "This chart uses notation the editor cannot edit yet" (tested with the sextuplet chart).
  - Chart to grid to chart is identical for every editable fixture (test).

- [x] M3-6 Share a chart with one link | done 7 September 2026, with a different design from the one proposed | frontend dev then tech-lead
  As a teacher, I want a link that puts my chart in a student's library, so that the beat from the lesson is on their phone tonight.
  - What shipped: the chart travels in the link itself, compressed (deflate-raw, then base64url, with a version character) in the URL fragment at `#/s/<payload>` (`apps/web/src/route.ts`, `share.ts`, `screens/SharedScreen.tsx`), with the tempo and the loop it was set at (M3-16). Nothing is fetched and nothing is stored: a fragment never reaches a server, so a chart handed to a student does not pass through ours, there is no share table, no token to expire and nothing to take down. Measured on the fixtures, the teacher's six bar sheet is under 800 characters and the 39 bar conventions sheet under 2,000, inside a message.
  - Keeping it (M3-51) copies the chart into My charts under a new id, on the device signed out or the account signed in, as `source: imported`, which rule 8 and the database check stop from ever being published; copies are independent and nothing carries `x.sharedFrom`. Sending uses the phone's share sheet where there is one, the clipboard next, and shows the link itself when neither is allowed.
  - Why the change: the proposal below needed a backend dev, a migration, a token store and an expiry, all to move a document a few hundred characters long. Putting the chart in the fragment removed the backend from the story entirely, and with it the trigger refusing a share of an imported chart: a kept chart can be sent on, because the link is the grant and there is no relationship to police. The security review covered the link as input from anyone: a length cap, a bound on what decompression may produce, and the same validator that guards localStorage.
  - As proposed: ~~Share only on an owned chart with `source = original`; a trigger refuses a share for an imported chart. Migration 0005: `chart_shares` (token, chart, owner, thirty-day expiry) on the RLS pattern; anon reads only the chart for a live token. `#/share/<token>` shows the chart read-only; Save to my charts copies it under a new id, carrying `x.sharedFrom.chartId` and no names.~~

- [x] M3-7 Photo import spike | CUT 12 September 2026 on the owner's decision. The spike ran, the build shipped behind an allow list, the owner tested it on real sheets and it was taken back out (PR 84). The workshop that followed is in `docs/photo-import-findings.md` and `docs/photo-import-opuscan.md`. Chart import of any kind is out. The story below is kept as history
  As a teacher, I want to photograph the sheet I handed out, so that it becomes a draft the student confirms rather than retypes.
  - Benchmark: the teacher's own sheets (ten to fifteen) plus five Bar Line prints, some in poor light, never in the repo; a `services/api` script scores lines exact, wrong lines flagged, bar count, seconds, cost.
  - Go line: 80 percent of lines exact on the sheets, 95 on prints, bar count always right, every wrong line flagged, under 30 seconds and the owner's cost cap; otherwise the slot goes to MIDI and MusicXML import. Decider: owner with the drum-coach.
  - On go: the API keeps the photo only for the request; the editor opens on the first uncertain bar with the photo above the grid; Save waits until every bar is confirmed by tap; the chart is `source: imported`, `importedFrom: photo` (enum addition, full contract PR), never shared or published.

## Explicitly out

- Free-form notation editing of arbitrary music. Revised 8 September 2026: two voices (M3-60, hands on up stems and feet on their own) and 3/4, 6/8 and 12/8 (M3-5) are features now. Triplets (M3-59, in Later), ties, dynamics, kit overrides, endings, 5/4 and 7/8 remain out, and a chart that uses them opens read-only with the editor's refusal line where the Edit button would be.
- MIDI import or input, audio recognition, a marketplace or public gallery, comments.
- Publishing user charts to the catalogue (D2).

## Questions for the drum-coach

All answered; the rulings are in `.claude/agent-memory/drum-coach/MEMORY.md`.

- A beginner's first months: which drums first, eighths or sixteenths, accents and ghosts, open hi-hat, how many bars, repeats or written out, counts in the header, toms for fills? Answered in the difficulty calibrations and the teaching sequence: hi-hat, kick and snare on an eighth grid first, sixteenths at level 2, one new thing per chart, two-bar grooves with the dots and no number, fills starting with two notes on beat 4, and the eight-bar phrase written out with the crash on 1.
- Does the teacher write at the kit, portrait or landscape? Answered by using it: the coach reviewed the editor at the kit on a phone at 390 wide in portrait, and found landscape the best reading of a chart the app has.
- The teacher's own sheets: notation, paper, bars per sheet, handwriting conventions, mix of beats, fills and rudiments, and whether any copies a published book, which must never be saved. Answered in part: the memory records how the sheets are written (dots with no number on a two-bar beat, a whole-sheet line of instruction on nearly every one, endings never on a first-year sheet), which shaped M3-5 and M3-14. The benchmark set itself waits on M3-7.

## Questions for the notation-expert

All answered; the rulings are in `.claude/agent-memory/notation-expert/MEMORY.md`.

- The version one subset: single voice stem up only, or two voices when the kick falls alone; which articulations. Answered: single voice by default, two voices as a per-chart control rather than inferred (M3-60), and the marks are accent, ghost, flam, cross-stick, open and closed hi-hat (`KEPT_ART` in `grid.ts`).
- Gap-to-next on a sixteenth grid gives a dotted eighth for a hit on the beat followed by the "a": right, or an eighth and a sixteenth rest? Rests at an empty beat? Answered, and written at the top of `grid.ts`: a hit on the beat followed by a hit on the "a" is a dotted eighth; a hit on the "e" followed by nothing is a sixteenth plus an eighth rest; an empty beat is one quarter rest, never a half rest joining two beats.
- The 3/4 and 12/8 grids; which fixtures must round-trip; whether `importedFrom: photo` is right. Answered for the meters (M3-5 ruling: 2/4, 3/4, 6/8 and 12/8 accepted with the compound rule, 5/4 and 7/8 refused until there is a grouping control) and for the fixtures (every chart the editor can hold round-trips identically, 39 of 48 on 8 September). `importedFrom: photo` was never ruled on and is moot: M3-7 is cut and no enum addition is needed.

## Owner decisions, proposed defaults

- D1 Grid resolution: per bar, eighths by default with a sixteenths switch; cells never under 36 px, scrolling sideways in portrait. Built as proposed: `GridBar.resolution` in `grid.ts` is per bar, eighths unless the bar's notes need sixteenths.
- D2 Publishing user charts to the catalogue: no in M3, no path planned. Stands: nothing publishes a user chart, and rule 8 plus the database check refuse `published` on an imported one. The M3-5 close raised one question for the owner: a copy of a catalogue chart is saved as `source: original`, so it could one day be published as the drummer's own.
- D3 Editor for signed-out users: yes; the chart lives on the device and uploads on sign-in via the handover flow. Built: the editor works signed out, the chart lives in `barline.charts.v1` (`myCharts.ts`) and the handover flow offers it on sign-in.
