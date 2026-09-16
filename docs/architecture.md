# Bar Line architecture

A developer's map of the repository. It says what the pieces are, how they fit, and where each decision was made. Read `docs/barline-product-spec.md` for the product and `docs/barline-chart-model.md` for the chart format itself; this note points at both rather than repeating them.

## What Bar Line is

Bar Line is a drum practice app that renders proper drum-set notation, the way a teacher writes it, and wraps it in the loop, slow-down, count-in and click tools a learner needs. It ships with an original catalogue of grooves and fills organised by musical content (feel, subdivision, technique, level) rather than by song. It is local-first: signed out is the complete product, and an optional account syncs loops, tempos, favourites and practice history between devices.

## System diagram

```
                     +---------------------------------------------+
   phone / laptop    |  Web app (Vite + React, PWA)  on Vercel     |
   browser --------->|  apps/web                                   |
                     |   engraver  playback  settings  sync        |
                     +-----|-----------------------|---------------+
                           | private chart writes  | lazy, signed in only:
                           | (bearer token)        | reads and every other write
                           v                       v
      +---------------------------+     +------------------------------+
      |  FastAPI  services/api    |     |  Supabase                    |
      |  on Vercel (Python fns)   |     |   auth (email code + link)   |
      |  verifies the token,      |---->|   Postgres + RLS             |
      |  validates, writes charts |     |   supabase/migrations        |
      |  as the service role      |     +--------------|---------------+
      +---------------------------+                    | custom SMTP
                                                       v
   shared contract:                              +-------------+
   packages/chart-schema/schema/                 |  Resend     |  sign-in emails
   barline-chart.schema.json (bundled into       +-------------+
   the API at build)

   GitHub Actions: ci (TypeScript, Python), db (pgTAP), api-image (Docker)
```

The browser talks to Supabase directly over its REST layer for everything it owns outright: settings, favourites, practice, and reading its own private charts. The one thing it cannot write directly is a private chart, because a chart has to pass the schema and the nine rules before any device is asked to render it: those writes go to the FastAPI service, deployed as Vercel Python functions, which verifies the Supabase token, validates, and writes the row as the service role with the owner taken from the token.

## Monorepo layout

pnpm workspaces for TypeScript, uv for Python. One line per package:

- `packages/chart-schema`: the JSON Schema, the hand-maintained TypeScript types, the tag taxonomy and every fixture chart, including the catalogue. Depends on nothing.
- `packages/engrave` (published name `barline-engrave`, MIT): chart in, shapes or SVG out, plus the playback timeline and the TypeScript validator. Depends on `chart-schema` only; no framework.
- `apps/web`: the Vite + React app. Depends on `chart-schema`, `engrave`, React and, lazily, the Supabase client.
- `services/api`: FastAPI, Pydantic models generated from the schema, the Python validator, token verification and the private chart write path. Reads the schema file from `packages/chart-schema`, from the copy `scripts/bundle_schema.py` puts inside the package at build (Vercel), or from `BARLINE_SCHEMA_PATH` (the container).
- `supabase`: migrations, pgTAP tests and the local stack config. Nothing imports it; the web app's adapter mirrors its tables.
- `docs`: specs, briefs, review notes, rendered fixtures and the original prototype.
- `.claude`: the agent team and skills (see `docs/agent-team.md`).

## The chart format is the contract

`packages/chart-schema/schema/barline-chart.schema.json` says what a chart is. The TypeScript types in `packages/chart-schema/src/index.ts` are maintained by hand beside it; the Pydantic models in `services/api/barline_api/chart/models.py` are generated from it with `datamodel-codegen` (command in `README.md`). A change to the format touches the schema, both type sets, both validators, the fixtures, the chart model doc and the two skills under `.claude/skills` in one pull request; `docs/contributing.md` has the checklist.

Nine semantic rules the schema cannot express on its own are implemented twice, in `packages/engrave/src/validate.ts` and `services/api/barline_api/chart/validate.py`, and both suites walk the same fixtures folder: every voice sums to its bar; tuplet inner sums match; no drum twice in one event; articulations fit the instrument; endings run 1, 2, 3; a `repeatEnd` has a start; unknown drums are declared in `kit`; an imported chart is never published; and a chart stays inside its bounds, at most 200 bars, 64 events in a voice counting tuplet members, and a title of 120, an author of 120, a subtitle of 200, notes of 2000 and a section or text of 40 characters. The schema carries the same bounds; rule 9 repeats them because the engraver's cost per bar is worse than quadratic, a chart arrives by link, by file and from the account as well as from the editor, and the client applies the rules without running the schema.

Time is exact. Durations are strings naming a fraction of a whole note; positions are never stored and are computed by summing written lengths with rational arithmetic (`Frac` in TypeScript, `Fraction` in Python). No floats appear in musical time, because a triplet is 1/12 and a float is not, and because two renderers and a playback engine must agree to the last onset. Layout is never stored either: no coordinates, beams, counts or spacing in the file, so one chart renders on a phone, a laptop and later a PDF.

## The engraver pipeline

From chart JSON to pixels, in `packages/engrave/src`:

1. `rational.ts`: `Frac`, the exact fraction, and `F(n, d)` to make one.
2. `rhythm.ts`: `barContexts` walks the bars and carries the time signature and tempo in force (a tempo is a metronome mark, bpm counting a unit with dots; `quarterBpm` converts exactly). `placeVoice` flattens a voice into events with exact positions and tuplet scaling. `beamGroups` derives beams from the meter (half-bar eighths in 4/4, per beat otherwise, per dotted quarter in compound meters). `countLabels` derives the counts row, and the spoken counts come from the same function so they can never disagree.
3. `engrave.ts`: `planBar` measures each bar's need with proportional spacing: the onsets of all voices are merged, every gap takes a minimum width from a publisher table indexed by its length (interpolated in log2 time for tuplets), and ghosts, grace notes and dots add room. `planSystems` chooses bars per system, balancing widths and keeping a simile bar beside the bar it repeats; slack is shared in proportion to need. `barMap` turns the plan into `xAt(pos)` and `xAtNumber(frac)`, the piecewise-linear maps the loop handles and the playhead use. `engraveSystem` and `engraveVoice` draw everything else.
4. `glyphs.ts`: the primitive `Shape` union (line, rect, ellipse, circle, path, text) and the notehead, rest, clef and time signature drawings. Every shape may carry a `ShapeKind` (`staff`, `barline`, `count`, `number`, `label`, `header`, `note`) so a host can theme ink by role.
5. `svg.ts`: `toSvg` serialises shapes for the CLI (`scripts/render.ts`) and for the golden snapshots.

The web app does not use `toSvg`. `apps/web/src/chart/ChartView.tsx` measures its host, calls `engrave` at that width, and renders each shape as a React SVG element through `ShapeEl.tsx`, which maps `ShapeKind` to CSS tokens (`--ink-staff`, `--ink-barline`, `--ink-muted`) for the dark theme. If a bar cannot fit at legible spacing the engraver returns a wider page and the view scrolls sideways; glyphs never shrink and drum labels are never dropped.

The reference render rule: `docs/renders/teacher-beats.png` is the engraver's target for beginner notation. Two fixtures have golden SVG snapshots in `packages/engrave/test/__snapshots__`; a change that moves them is reviewed by eye before it is committed.

## Playback

`packages/engrave/src/playback.ts` has `expandRepeats` (the linear bar order, following repeats and endings) and `buildTimeline` (absolute seconds for every hit and beat at the chart's own tempo). Everything else is under `apps/web/src/playback/`:

- `transport.ts` is a look-ahead scheduler. Every `TICK_MS` (25 ms) it schedules everything due within `LOOKAHEAD` (0.15 s, or 1.5 s while the tab is hidden, because hidden tabs get one timer a second) against the audio clock, and a frame loop publishes state as the clock reaches each cue. It builds a program from the loop range (bars and beat groups), plays the count-in, and bumps a pass counter at every wrap; Stop resets it and a loop change mid-play starts pass 1 again.
- `kit.ts` is the `Kit` interface: `hit`, `click`, `say`, `setGuideLevel`, `setDrumLevel`, `setDrumLevels`, `dispose`. `sampleKit.ts` is the kit you hear: recorded drums (Naked Drums by Wilkinson Audio, CC BY 4.0, credited on `#/credits`), one mono MP3 per drum per velocity layer per round robin under `apps/web/public/kit/`, built by `scripts/build_kit.py` from the library's own SFZ tables into `nakedDrums.json`; three layers chosen by velocity, two round robins alternated, chokes (a closed hat stops an open one, a choke stops its crash), and each sample's onset measured at decode so the hit lands on the beat whatever the decoder pads. MP3 rather than Opus because an iPhone will not decode Ogg Opus through `decodeAudioData`. It wraps `synthKit.ts`, the placeholder Web Audio kit, which still plays the click, the five drums the library lacks (cowbell, tambourine, clap, aux) and any hit before its sample lands, so a slow network never silences a beat; two buses (drums and guide) each with its own level; `voiceKit.ts` layers the recorded count words (`apps/web/public/counts/*.wav`) on top, clicking until a clip has loaded, starting each word ahead of its beat by the measured point where its vowel opens (a click is heard at its first sample, a word is not) and fading the sounding word out the moment the next begins so sixteenths never smear; the transport takes the audio context's output latency so the bar on screen and the count word move when the sound reaches the ear rather than when it was scheduled; `noopKit.ts` records calls for tests, and `fakeClock.ts` makes the whole thing testable without audio.
- Count modes: `off`, `click`, `beats` (spoken beat numbers) and `counts` (the written counts spoken: "1 e + a", "2 trip let"). The count-in clicks even in `off`.
- `useTransport.ts` creates the AudioContext inside `play()`, under the user gesture, and runs the transport at `bpm / chartBpm`.

The rule: nothing under `apps/web/src/playback/` imports the sync module, and no await sits between the tap and the first sound. `apps/web/src/sync/boundary.test.ts` greps for it. Practice passes are recorded by a React effect (`screens/usePracticeRecorder.ts`) that watches the published pass counter; nothing runs in the scheduler.

## The web app shell

- Routing: a path router in `route.ts` (a hash router until 1.1.16; an old `#/` link is read and replaced with its path on arrival). `/` is the library, or the landing page on a first visit (`App.tsx` asks `firstRun.ts`, described below); `#/about` is the landing page from anywhere, `#/roadmap` the public roadmap, `#/find` the practice finder (the four routes of the old wizard, `#/find/level`, `#/find/focus`, `#/find/genre` and `#/find/results`, are aliases for it and the screen replaces the hash on arrival), `#/my-charts` the library with its Mine filter pressed, `#/chart/<id>` a chart, `#/chart/<id>/practice` its practice history, `#/chart/<id>/edit` the editor for one of your own charts, `#/s/<payload>` a chart that arrived in a link, `#/account` the account screen. A chart id is looked up in the catalogue first and then in the drummer's own charts, so both open on the same screen with the same tools. `main.tsx` completes a sign-in link before the router runs so tokens never reach it.
- Screens in `screens/`: `Library` (the Continue card, then one filter block, a list header and one list: search and New chart on one row, one chip row reading Catalogue, Mine, Favourites, Practicing and then the kinds, then a header saying which list this is and how many charts it holds with the order flip beside it; the finder is reached from the first run card, the empty states and the menu). Each list carries the one order that is right for it, the catalogue, the kinds and Favourites by level (the first chart, then easiest, slowest, shortest, title), Practicing by the latest practice day, Mine by the newest change; the only choice a person makes about order is which end of a by-level list to start from, a text button at the head of that list reading Easiest first or Hardest first, which forgets on reload. Every catalogue row says its level in a word with the dots beside it, every row of your own says where the chart lives (`screens/chartHome.ts`: on this device only, saving to your account, or in your account, read from the account state and the outbox), and a polite live region names the list, the count and the order when it changes. `ChartScreen` (the engraved chart, loop handles, the practice dock, keyboard shortcuts, notation help, Share and Edit or Edit a copy), `PracticeScreen` (days, passes, tempo range), `Finder` (the three questions and their results), `Landing` and `Roadmap` (the two pages about the app), `SharedScreen` (a chart that arrived in a link), `HomeScreenHint` (the add to home screen offer) and `Account`. The bar at the top of every screen and the menu behind it are `nav/AppBar.tsx` and `nav/Menu.tsx`; the control strip under a chart is `dock/PracticeDock.tsx`; the key for one chart is `key/NotationHelp.tsx`. The editor is its own folder, `editor/`, described below; it is also where a chart of your own is renamed and deleted. The drummer's own charts are not a screen or a section of one: `MyCharts.ts` is the store as a hook, and Mine is the filter value that swaps the list's source, the way Favourites and Practicing do.
- The catalogue is `charts.ts`: every `*.chart.json` under `packages/chart-schema/fixtures` is picked up at build time with `import.meta.glob`, and the library is the ones that carry tags (`inLibrary`). Tags are what every filter and the finder read, so a fixture without them is reference material rather than practice material; that is how the conventions sheet stays out and the teacher's sheet stays in.
- Settings live in `settings.ts` as small validated stores over localStorage. Account records, which sync: `barline.settings.v2` (per chart: bpm, loop, count mode, count-in, counts, bar numbers), `barline.prefs.v2` (guide level), `barline.lastchart.v1`, `barline.favourites.v1`, `barline.practice.v1`. The device record, which never leaves the device: `barline.device.v1` (drum labels, play side, keep awake, the drum level, the device id, the last account, Not now on the home screen hint, and the finder's answers and pad toggle). Every read goes through a validator that drops bad fields one by one and never throws, and the same validators check rows arriving from the account.
- The charts a drummer writes live in `myCharts.ts` over `barline.charts.v1`, one entry per chart id, on the same pattern: validated on read (the shape and the engraver's nine rules), stamped only on a content change, deleted softly by `deletedAt`, capped at 200 like the account, and working signed out.
- Every save fires a `SettingsChange` event with a `source` of `local`, `remote` or `import`. Screens re-read on remote changes (a chart screen waits until playback stops); the sync queue sends local and import changes.

## The editor

The chart editor (`apps/web/src/editor/`, stories M3-4, M3-5, M3-17 and M3-60)
is a grid of taps that writes a chart. It splits in two: a pure model with no
React in it, and the screen around it.

- `grid.ts` is the model. A `Grid` is `rows` (drum ids, top to bottom in staff
  order), `bars`, and a `voicing`: `one` for the beginner style, everything on
  up stems, or `hands-feet` for the hands on up stems and the feet (`kick` and
  `hhfoot`) on their own down stems. The choice is one per chart, never per
  bar, on the notation expert's ruling, and a chart that mixes the two is
  refused. Each `GridBar` carries `resolution` (`1/8` or `1/16`), an optional
  `label` (the chart's `bar.section`), `cells` (one `GridCell` per row per
  slot, holding `on`, the marks in `art` and an optional `sticking`), `extra`
  (the bar fields the editor has no control for, carried through), `order`
  (a note order a chart wrote that is not staff order, kept by slot) and
  `uniform` (the voices the bar wrote at one plain value, written back that
  way). `GridMeta` is everything in a chart that is not its bars.
  `gridFromChart(chart)` reads a chart in or says why it cannot;
  `chartFromGrid(grid, meta)` writes one back. Every position and length
  inside is a `Frac` from the engraver, so nothing in musical time is a float.
- The rows a beginner needs are crash, hi-hat, high tom, snare, floor tom and
  kick (`EDITOR_ROWS`), six rows in portrait at a 36px cell. The hi-hat row
  switches between hi-hat and ride, since a beginner plays one or the other,
  and hands-feet writing adds the hi-hat foot as a seventh row (`editorRows`).
  A chart that already carries another drum gets an extra row in staff order,
  so reading one in never drops a note.
- Meters: `METER_OPTIONS` offers 4/4, 3/4, 6/8 and 12/8, in that order, on the
  drum-coach's ruling, and `ACCEPTED_METERS` also reads 2/4, so a chart that
  arrives in it opens although the control never offers it. One meter for the
  whole chart: `setTimeSignature` re-slots every bar and moves the tempo
  between the plain and the dotted quarter, keeping the number. 5/4 and 7/8
  are refused until there is a control for their grouping.
- Marks and hands: a long press offers `PALETTE_ART` (accent, ghost, flam,
  cross-stick, open, closed) filtered per row by `paletteFor`: open and closed
  on a cymbal row, ghost and flam on a drum row, cross-stick on the snare
  only. Sticking is R or L (`STICKING`) on any row; it is what lets the pad
  and paradiddle sheets open at all.
- Repeats: a passage is one line on the screen, "Repeat bars 1 to 8, play 2
  times", with steppers on the two bar numbers and the count. `passages` reads
  the marks off the bars, `setPassage` rewrites one passage clamped inside the
  chart and outside its neighbours (or removes it) and `addPassage` adds one
  over the bars not yet in a passage; the count is held between `REPEAT_MIN`
  (2) and `REPEAT_MAX` (8). `setRepeatStart`, `setRepeatEnd` and
  `repeatAllowed` remain as the per-bar model underneath, and an end always
  gets a start, so what is stored always passes rule 6. `deleteBar` moves a
  start to the next bar of its passage and an end back to the previous one,
  and a one-bar passage goes with its bar. Endings are not offered.
- One bar at a time: the screen keeps one bar's grid open (`openBar` in
  `EditorScreen.tsx`); the others collapse to their header line and open on a
  tap, a tap on a bar in the preview opens it too, and a new bar opens as it is
  added. The preview keeps to a phone's worth of height and scrolls to the open
  bar. The tempo stepper is in the dock beside Play. Delete is not here: it is on
  the chart screen, in the row under the notation (Edit, Send, Delete), and
  asks in that row's place before anything goes.
- Bars: `MAX_BARS` (8) is as far as Add bar will go; the model itself has no
  cap of its own beyond rule 9.
- Refusals: `gridFromChart` answers a `GridRefusal` carrying a `RefusalReason`
  (`bars`, `voices`, `voicing`, `stem`, `tuplet`, `tie`, `tremolo`,
  `sticking`, `articulation`, `meter`, `resolution` or `ending`) and one
  line, "This chart uses notation the editor cannot edit yet", naming the
  reason. What is still refused today: no bars, more than two voices, a down
  voice that is not only the feet, a foot on up stems beside a down voice, a
  stem-down single voice, a chart that mixes one voice and two, tuplets,
  ties, tremolo, a mark outside the kept set, a meter outside the accepted
  five or a change of meter inside the chart, notes finer than sixteenths,
  and first and second endings.
- `EditorScreen.tsx` holds the document (the grid and the chart's own fields)
  in an undo stack fifty deep (`history.ts`), rebuilds the chart on every tap,
  and draws it with the same `ChartView` the chart screen uses. Play is the
  same transport. Save goes through `saveMyChart`, so the editor writes
  exactly what the store validates: the shape and the engraver's nine rules.
  Under the grid sits one notes field, "How to practice this", which is the
  chart's `notes` capped at `CHART_NOTES_MAX` (200) characters on writing; an
  empty line drops the key. A catalogue chart is never edited in place: the
  chart screen offers Edit a copy, `copyMyChart` saves one through
  `copyChartDocument` (the title, the bars with their labels, text, simile and
  repeats, the tempo and the meter kept; the notes, tags, subtitle and author
  dropped; the rights the drummer's own, still `imported` if the source was),
  and the editor, told by `takeCopied` that the chart was just copied, opens
  asking for a name with the title selected so one tap replaces it.
- `GridPad.tsx` is the pad: a block per bar, cells never under 36px, a bar of
  sixteenths scrolling sideways rather than shrinking, a tap to toggle and a
  400ms long press (`LONG_PRESS_MS`) for the marks menu. Undo, Redo, Play and
  Save are pinned in the bottom third, under the thumb.

### The grid to chart rule

This is the whole of how a grid of taps becomes written durations. The
notation expert settled it, and the rulings are recorded in
`.claude/agent-memory/notation-expert/MEMORY.md`; the top comment of `grid.ts`
states the rule and the tests in `grid.test.ts` are the table.

Take the bar's onsets as exact rationals. A note runs to the next onset, but
never past the end of its own beat, and never past the next half-beat boundary
unless it starts on the beat or on the half beat. A note that starts on a beat
may reach one step further, to the half beat after the next beat, when a note
is there to meet it and the reach stays inside its own half bar (`noteEnd`):
a kick on 1 held to the "and" of 2 is a dotted quarter, which is the shape of
the long short bass figure on the page, while the same figure from beat 2
would swallow beat 3 and is refused. Rests never get that step. So on a
sixteenth grid, from the beat you may write a sixteenth, an eighth, a dotted
eighth, a quarter or a dotted quarter; from the "e" or the "a" only a
sixteenth; from the "+" only a sixteenth or an eighth. A hit on the beat
followed by a hit on the "a" is a dotted eighth. A hit on the "e" followed by
nothing until beat 2 is a sixteenth plus an eighth rest, not a dotted eighth.

In a compound meter the beat has no half. Its boundaries are its three eighth
divisions: from a division a note runs to the next onset or to the end of the
beat, from anywhere else only to the next division, except that the midpoint
of the beat may run to the beat's end as a dotted eighth, the dotted eighth
pair. A rest in compound meter is never a dotted eighth and never crosses a
beat.

What is left over is filled with the fewest rests obeying the same boundaries,
largest first, left to right: an empty beat is one quarter rest, never a half
rest joining two beats; in the feet voice a wholly empty half of a four-beat
simple bar is one half rest; a wholly empty bar is a single rest of the bar's
length, which the engraver draws as a centred whole rest in any meter. On an
eighth grid the same rule yields eighths, quarters and eighth or quarter rests
only.

The rule is the default, not the law. Where a voice was written at one
uniform value, the bar's own unit with no dots, that is what the author chose
and `uniform` writes it back rather than re-deriving it: a linear groove
prints every attack at the subdivision so the reader follows one unbroken
line between the limbs. The rule fills in only where there is nothing to
reproduce, which is every chart a drummer starts here.

Reading a chart in and writing it back out is the identity for everything the
editor can hold. `grid.test.ts` pins the round trip to
`teacher-beats.chart.json` and some twenty catalogue charts: the ten in
`ROUND_TRIP`, the five sticking sheets, the five two-voice charts, and the 3/4
and 12/8 charts. Every chart the editor produces passes `validateChart`. Bar
fields the editor has no control for (the text above a bar, a dynamic, a bar's
own tempo) travel through `extra` untouched, and a note order a chart wrote
that is not staff order is kept as it was. Repeats have controls now, and a
simile mark is cleared by `revealed` on the bar that is edited and on the
simile run after it, since the editor never writes simile.

## Sharing by link

A chart is given to someone as a link (`share.ts`, `screens/SharedScreen.tsx`,
stories M3-6, M3-16 and M3-51). The chart travels in the URL fragment,
deflated and base64url-encoded, with the tempo and the loop it was practised
at, so nothing is fetched and nothing is stored: a fragment never reaches a
server, a chart handed to a student does not pass through ours, and there is
no share table, no share id to expire and nothing to take down. A link is
input from anyone, so decoding is bounded: at most `SHARE_MAX_CHARS`
(100,000) encoded characters before decoding, at most `SHARE_MAX_BYTES`
(262,144) out of decompression, and the document goes through
`validatePrivateChartRecord`, the same validator that guards localStorage and
the account, the nine rules included. `#/s/<payload>` opens `SharedScreen`, the one route kept in the fragment so the chart never reaches a server;
which is a doorway rather than a second chart screen: it shows the chart, and
Keep this chart saves it into My charts on the device with the tempo and loop
as its settings and opens it in the ordinary chart screen. Nothing here needs
an account.

## The practice finder

`finder.ts` is the matching engine and `screens/Finder.tsx` the screen
(`/find`, stories M2-15 and M3-8). The three questions, level, focus and
genre, and their answers come from `taxonomy.json` under `finder`, so tuning
an answer is a content change. Each answer is a set of filters over a chart's
tags (difficulty, kind, techniques, limbs, notation style) or over the
document itself (`drumsWithin` reads the drums a chart actually sounds); a
chart is a result when it passes every filter of every answer given. Genre is
the one soft filter: `rankCharts` puts the genre matches first and shows the
rest under them, and a chart with no genre, a pad rudiment say, suits any
genre answer. The pad toggle is `PAD_ANSWER`, hands only and the snare only.
The screen is one page: one question open at a time, an answered question
folded to a row, and the results under them, so changing an answer is one tap
from the list. The answers and the pad toggle are remembered in the device
record (`settings.ts`) and never synced.

## The landing page, the roadmap and the first visit

`screens/Landing.tsx` is the landing page: the first bar of the teacher's
sheet as the hero, what the app does, Open Bar Line, and structured data for
search engines. `firstRun.ts` decides who sees it at `/`: a device with no
`barline.*` key in storage and no stored session (`isFirstVisit`); both
checks read localStorage only, so first paint never loads the Supabase
client. Open Bar Line writes the device record (`touchDevice`) so the next
visit lands in the library, and `/about` reaches the page from anywhere. On a
phone that has not installed the app the page and the menu offer the home
screen hint (`screens/HomeScreenHint.tsx`); Not now is remembered in the
device record. `screens/ReportScreen.tsx` is `/report`, Report a problem: one choice, one box, Send, posted to the API's feedback route with the facts `diagnostics.ts` kept (the screen before, the catalogue chart's title, the last error the crash screen caught) and filed as an issue in the repository; no account needed, and a hidden field a person never fills marks a bot. `screens/Roadmap.tsx` is `#/roadmap`, the public roadmap built
from `docs/releases.md`: three buckets since 1.0 shipped (shipped, building,
later; there was a next while 1.0 was being written), no dates, and the internal
work kept off the page.

## Notation help

`key/` draws the key for one chart. `legend.ts` finds the drums, the rests, the
marks and the structural signs the chart uses and lays each out on a staff with
the engraver's own glyphs (`drumKeyRow`, `restRows`, `markRows`, `signRows`;
a rest is drawn directly at its single-voice height, never engraved, since a
lone rest that fills a bar prints as a whole rest);
`NotationHelp.tsx` is the bottom sheet on the chart screen that shows them,
so a learner reads what a ghost note or a repeat sign means beside the chart
that uses it, and never a sign the chart does not.

## Navigation

`nav/AppBar.tsx` is the one row at the top of every screen: the wordmark on
the library, a Back link elsewhere, and the Menu button, which carries a mark
saying whether the account is synced. `nav/Menu.tsx` is the slide-in menu:
the account card, the places to go (the library, the finder, My charts,
about, the roadmap, the account), the home screen offer and the line saying
nothing is stored on our servers unless you sign in. It is a dialog above every other layer: focus moves in on open, stays
inside, and returns to the Menu button on close.

## The practice dock and tap tempo

`dock/PracticeDock.tsx` is the one control strip under a chart: Play and Stop
with the count-in and the pass number, the tempo dial in the chart's own
unit, and the Loop, Metronome and Count-in toggles in the row; behind the
handle, the sheet opens with the chart's tools at its top in portrait (Back,
Favourite, History, the notation Key and Rewind, passed in as `sheetTools`),
then tap tempo, the loop controls, the metronome mode, keep awake, the play
side, and two levels, drums and click and voice, so either can go to nothing
while the other plays. The sheet closes the way a phone's bottom sheets do:
a tap on the handle, a pull down from the top of the sheet (claimed from the
browser with a non-passive touch listener, so it is never pull-to-refresh; a
pull through the settings stays a scroll, and one that starts on the tempo
slider is left alone), a tap anywhere outside it (a transparent scrim under the
dock, so the tap sets no loop and Play stays reachable) or Escape. The compact
landscape layout carries the tools as icons in the row instead (`tools`). There
is no floating toolbar. `dock/tapTempo.ts` is pure over a list of tap times in
seconds: a gap over `TAP_MAX_GAP` (2 s) starts a new series, from
`TAP_MIN_TAPS` (3) taps the tempo is 60 over the mean gap of the last
`TAP_WINDOW` (4) taps, rounded and clamped to the app's range; the T key taps
too.

## Accounts and sync

`docs/sync-model.md` is the short version the code follows; `docs/m2-accounts-architecture.md` is where it was decided.

- The seam is `sync/backend.ts`: `SyncBackend` (pull everything, push each record type) and `AuthBackend`. `fakeBackend.ts` is an in-memory implementation that can go offline, answer 401 or 403, or delay; every controller test runs against it.
- `sync/supabaseBackend.ts` is the only file that imports `@supabase/supabase-js`, and it imports it lazily inside functions, so first paint never loads the library. It maps snake_case rows to the app's records and validates each one on arrival.
- `sync/engine.ts` is pure: the outbox (one slot per record; a second write to the same chart replaces the queued one; practice rows one slot per chart, day and device; one slot per own chart, sent one call each rather than batched), entries tagged per user and quarantined for another user, reconcile on first sign-in, backoff (2 s doubling to a 5 min cap) and the failure plan (offline waits, 401 refreshes once, 403 drops and reports, a dead session signs out).
- `sync/controller.ts` owns the state machine with injected clock, timers and events. Flushes run two seconds after a local write, on sign-in, on `online`, on becoming visible and on Sync now: push, then pull, then push what the pull made newer.
- Latest write wins per whole record on `updatedAt`; a tie goes to the server copy. A trigger clamps `updated_at` to five minutes ahead of server time. Practice days are the exception: one row per chart per local day per device, only the owning device writes it, and the app sums rows across devices on read; two copies of the same row merge by larger totals and wider range, which is idempotent, so a re-push never inflates.
- The practice pull uses a cursor per user (the newest `synced_at` seen) less a one-minute overlap, because `synced_at` is transaction start time and a row appears at commit. The cursor is cleared on sign-out. The charts list has its own cursor beside it, with the same overlap.
- Private charts are written through the API (`pushChart`, `deleteChart`, with the session's access token) and read from the database (`listCharts`); a chart the API refuses is dropped and reported once, with its own line. Without `VITE_BARLINE_API_URL` chart sync is off: nothing is queued and no chart call is made.
- A shared device: the device record remembers the last account, and a different account signing in is asked once whether to keep the data here and upload it or start fresh; no backend call is made until it answers.
- Download my data writes `barline-data.json`, signed in or out; Import my data reads one back through the same validators and apply rules as a pull (`sync/dataFile.ts`).
- Sign-in is a six-digit code typed into the app; the link in the same email is the fallback and completes only on the device that asked for the code, which closes login CSRF. `sync/auth.ts` is the `AuthBackend` seam (request a code, check it, refresh, sign out, delete the account, and the access token for the API) with the pending sign-in record (`barline.signin.v1`, good for ten minutes) that the link rule reads, and the one-line notices the account screen shows once.
- `sync/useAccount.ts` is the account as screens see it: one hook over one controller, a status (`unavailable`, `signed_out`, `sending`, `code_sent`, `verifying`, `signed_in`), a sync state (`off`, `idle`, `syncing`, `offline`, `error`), the handover question and the actions. Screens never import the Supabase client or the engine. `screens/useRemoteSettings.ts` re-reads settings the engine wrote from the account: at once when the chart is stopped, and after playback stops when it is playing, so a loop or a tempo never moves under a running transport.

## Database

Six tables in `public`: `preferences`, `last_chart`, `chart_settings`, `favourites`, `practice_days` and `charts`. Each carries `user_id` referencing `auth.users` with cascade, the client's `updated_at` and the server's `synced_at`. The pattern the five tables the client writes follow, in their creating migration: enable and force row-level security, revoke all from `public` and `anon`, grant the verbs to `authenticated`, one policy per verb with `using` and `with check` on `auth.uid() = user_id`. Triggers: `set_user_id` fills a missing owner on those five (`charts` has no such trigger, because the API sets `user_id` from the verified token), `set_sync_times` stamps `synced_at` and clamps `updated_at` on all six, and `enforce_row_caps`, the function 0003 defines, refuses inserts past 2000 chart settings, 2000 favourites or 20000 practice days per account while letting upserts through; 0004 attaches the same function to `charts` at 200. `delete_my_account()` is a security-definer function that deletes the auth row and lets the cascades run. Migration 0003 also bounds every row (id lengths, loop bytes, seconds and passes per day, the day range).

`charts` (migration 0004) is the one table the client does not write. A row is a client-generated uuid, the owner, a title of 1 to 120 characters, the chart document as jsonb (at most 64 KB), `rights_source` (`original` or `imported`), `rights_status` (`private`, and a separate constraint says an imported chart can never be `published`, so the rule outlives the day publishing arrives), `deleted_at` for soft deletion, and the two stamps. Its grants are the other pattern: revoke all from `public`, `anon` and `authenticated`, then `authenticated` gets select and delete with own-row policies and no insert or update privilege at all, and insert and update are granted to `service_role`, which the API uses, with policies that name it so the schema guard's one policy per verb still holds. The service role bypasses row-level security by design, so the API sets `user_id` from the verified token and filters every update by it, and never reads an owner from the request body.

Migrations are plain SQL under `supabase/migrations`; the dashboard is read-only for schema. Today the owner applies them by `supabase db push` after `supabase link`, or by pasting a file into the SQL editor and running `supabase migration repair --status applied <n>` so the CLI does not run it twice; `docs/accounts-setup.md` has the order for each migration. The five pgTAP suites in `supabase/tests/database` (a schema guard that fails on any table without RLS or a policy per verb and pins `charts` as the one table `authenticated` cannot write, a two-user walk through every table, the limits, the private charts table, and a practice day counted with Play never pressed) run under `supabase test db` with Docker, or against any PostgreSQL 17 with pgTAP, the major version `supabase/config.toml` pins to match the hosted project, as `supabase/README.md` and `docs/tour.md` describe.

## The API

`services/api` is FastAPI. `GET /health` needs no token. `POST /charts/validate` needs one where the API has a project to check it against, which the deployed API does and an API run with no environment set does not (M3-112), so the tour and the contributing steps run as they read while the deployed endpoint is not compute anyone can spend; the reply is the same either way and the user id is not read. `PUT /charts/{id}` and `DELETE /charts/{id}` need a Supabase access token as a bearer: `barline_api/auth.py` verifies it against the project's published signing keys (`{SUPABASE_URL}/auth/v1/.well-known/jwks.json`, fetched once and cached, refetched when an unknown key id arrives so rotation needs no deploy), checks the issuer, the audience `authenticated` and the expiry, and takes the user id from `sub`; a project still on a shared HS256 secret sets `SUPABASE_JWT_SECRET` and tokens signed that way are checked against it. `PUT` runs the schema and the nine rules and answers 422 with the rule numbers and bar indexes, refuses a body whose rights status is not `private`, then updates the row filtered by id and owner or inserts a new one (never an upsert, so an id another account holds fails on the primary key). `DELETE` sets `deleted_at` on the owner's row and answers 404 for anyone else's. Both go through `barline_api/storage.py`, the only place the service role key is used, sent as a header and never logged. Without `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` those two endpoints answer 503 and everything else keeps working. CORS allows the app's origin only (`BARLINE_ALLOWED_ORIGINS`). `barline_api/limits.py` bounds what a request may cost before it costs it: a body over `MAX_BODY_BYTES` (65536, the same 64 KB the `charts` table allows) is answered 413 before it is parsed, by Content-Length when one is declared and by counting the stream when it is not, and a validation reply carries at most `MAX_ISSUES` (50) issues with an `omitted` count for the rest, so a short list never reads as a nearly valid chart.

Deployment is a second Vercel project with root directory `services/api`: `api/index.py` exposes the app, `vercel.json` rewrites every path to it and runs `scripts/bundle_schema.py` as the build command, which copies the schema into the package so the function finds it without the monorepo (`docs/accounts-setup.md` has the steps). The Dockerfile still builds the same service with `BARLINE_SCHEMA_PATH`.

## Security headers

`apps/web/vercel.json` sets a Content-Security-Policy (`default-src 'self'`, scripts self only, `connect-src` self plus the Supabase project URL and the API origin `https://api.barline.io`, `worker-src 'self'` for the service worker, no frames, no objects), `Referrer-Policy`, `X-Content-Type-Options`, `X-Frame-Options: DENY`, a `Permissions-Policy` that allows only the screen wake lock, and HSTS with subdomains. If either origin ever moves, `connect-src` must change with it, and the API origin there must match `VITE_BARLINE_API_URL` exactly or chart writes are blocked in the browser before they leave.

## Continuous integration

Three workflows under `.github/workflows`:

- `ci.yml`, on every push and pull request: a TypeScript job (`pnpm install --frozen-lockfile`, `pnpm typecheck`, `pnpm test`, `pnpm --filter @barline/web build`) and a Python job (`uv sync`, `uv run ruff check .`, `uv run pytest -q`, which includes a test that copies the service out of the monorepo and starts it the way Vercel does).
- `supabase.yml`, only when `supabase/**` changes: `supabase db start` and `supabase test db`.
- `api-image.yml`, only when the service, the schema or the Dockerfile change: builds the image from the repo root and runs the startup schema check inside it.

A merge needs the two fast jobs green, the path-filtered jobs green when they ran, and the reviews the agent team doc asks for. The owner merges.

## Deployment

Two Vercel projects build `main`. The web app has root directory `apps/web`; `vercel.json` there supplies the headers. Its environment, for Production and Preview: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` and, once the API is up, `VITE_BARLINE_API_URL`. All three are public by design and appear with placeholders in `apps/web/.env.example`; without the first two the app runs with no account layer, without the third chart sync is off and My charts stays on the device. The API has root directory `services/api` and holds the server-only values: `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` (secret) and, for an older project, `SUPABASE_JWT_SECRET`. The service role key lives there and in no other place: never in the web project, never in a `VITE_` variable. Other secrets live only in the Supabase dashboard and GitHub Actions secrets. The dashboard settings (site URL, redirect URLs, OTP length and expiry, the email templates that must carry `{{ .Token }}`, custom SMTP through Resend) and the two Vercel projects are listed in `docs/accounts-setup.md` with a phone walkthrough to check them.

## Decisions and why

- Local-first, sign-in optional: the app must work at the kit with no network, so signed out is the complete product (`docs/m2-accounts-brief.md`).
- No floats in musical time: tuplets and swing need exact positions two renderers agree on (`docs/barline-chart-model.md`, Time).
- The schema is the contract, changed only in one pull request across both languages (`CLAUDE.md`, `docs/barline-chart-model.md`).
- Layout, beams and counts are derived, never stored, so one file renders anywhere (`docs/barline-chart-model.md`).
- Proportional spacing by gap rather than linear time, so sextuplets fit a phone and a simile bar sits beside its source (`docs/backlog.md`, M2-9).
- Single-voice teaching style for beginner charts, confirmed against the teacher's lesson sheet (`docs/barline-chart-model.md`, Voices).
- A tempo mark carries a unit with dots so 12/8 reads dotted quarter = 64 and plays the same (`docs/backlog.md`, M2-8).
- Supabase over an own backend: user-owned rows plus RLS need no server code until private charts (`docs/m2-accounts-architecture.md`).
- The FastAPI service was built and tested but not hosted until private charts needed a validated write path; it is deployed as Vercel Python functions rather than a Supabase Edge Function because the Python side already holds the generated models, the validator and the token design, and at the time the photo model call was Python too (`docs/m3-private-charts-brief.md`). Photo import was cut on 12 September 2026, so that third reason is gone; the first two stand on their own and the service makes no model call today.
- Private charts are written only through the API, never by the client, and stay private: no publishing path, and an imported chart can never be published, as a database constraint (`docs/m3-private-charts-brief.md`, D2).
- A six-digit code over a magic link as the primary path, because a link on a phone opens in the mail app's browser, not the installed app; the link completes only on the device that asked for it (`docs/m2-accounts-architecture.md`, `docs/sync-model.md`).
- Latest write wins per whole record, no field merge, tie to the server (`docs/sync-model.md`).
- Practice history as one row per chart per day per device, summed on read: a teacher wants the shape of the week, and per-device rows cannot lose each other's passes (`docs/backlog.md`, M2-26).
- No popularity sort or public favourite counts until there are enough users for the numbers to mean anything (`docs/backlog.md`, M2-37).
- The Supabase free tier for now, treating an unreachable backend as sync off, with an upgrade before real users depend on history (`docs/backlog.md`, M2-16).
- Original catalogue only, descriptive names, no song or artist names anywhere (`docs/barline-product-spec.md`).

## Known limits and next milestones

From `docs/backlog.md` and the product spec roadmap:

- One sampled kit ships (M3-115); a second kit, the mixer and the tempo ramp are Later.
- The catalogue is bundled into the web app from the fixtures folder; there are no catalogue tables. The editor writes a drummer's own charts and edits a catalogue chart only as a copy.
- 1.0 Hand it over shipped on 8 September 2026: private charts, My charts, the editor, sharing by link, the practice finder and everything `docs/releases.md` lists under it. The hosting tier (M3-42) moves in November 2026 and is no longer a gate. 1.1 Practice that counts is next.
- The editor refuses tuplets (M3-59), endings, ties, tremolo, 5/4 and 7/8; a chart written with them opens read-only with the reason. Sign in with Google (M2-32) is 1.1, behind the auth flow decision. The charts the drum coach still wants after batch 4 are M3-63.
- A pull fetches at most 1000 rows per table and refuses a truncated snapshot rather than guess.
- Offline works only as far as the browser cache; downloads, billing and the free tier limits are M4. Revised 12 September 2026: billing and the free tier limits moved to Later with the photo import cut, because nothing left costs money per use (`docs/pricing-and-the-free-tier.md`). The milestone letters here predate the named releases in `docs/releases.md`, which is the plan of record. Own-audio sync (M5) and native shells (M6) come after public v1.
- Nested tuplets, cross-staff notation and per-note stem direction are outside chart model 1.0.
