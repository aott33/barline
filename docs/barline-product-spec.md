# Bar Line: product spec v0.1

Drum practice with charts that are actually correct.

Status: v0.4, revised 8 September 2026 after the pricing decision (`docs/pricing-and-the-free-tier.md`) and the 1.0 plan (`docs/releases.md`). Everything here reflects decisions made so far; open items are listed at the end. This is the spec, so history is kept rather than deleted: a line that no longer holds is struck through with a dated note beside it saying what happened to it, and the plan of record for what ships when is `docs/releases.md`, not the roadmap section below.

## One-liner

Bar Line is a drum practice app that renders proper drum-set notation, gives you the loop, slow-down, count-in and click tools you need to learn a part, and ships with an original catalogue of grooves and fills that you can search by what you want to practice.

## Who it's for

Primary: beginner to intermediate drummers, on electronic or acoustic kits, who are learning from a teacher or on their own and want to read real notation rather than tab.

Secondary: teachers who want to hand a student a chart and a practice routine.

Not for v1: pro transcribers, arrangers, notation-software power users.

## The problem

Songsterr and similar tab sites have the catalogue but treat drums as an afterthought: a guitar tab engine with drum heads bolted on, non-standard notation, and no practice structure. Drumeo has lessons but a weak song-practice experience. Neither lets a learner search for "16th-note hat groove under 90 BPM with ghost notes."

## Why Bar Line wins

1. Notation that matches what a teacher writes: two-voice engraving (hands up, feet down), correct heads, beat-grouped beams, per-voice rests, articulations.
2. Practice tools first, media player second: the loop, tempo and click controls are the primary interface, not buried behind a play button. Bar-range loop with draggable handles, smooth playhead, count-in. ~~tempo ramping, click subdivisions, chart-hide mode~~ Moved to the out-of-scope list on 8 September 2026: the ramp was cut (backlog M3-45), the other two were never built.
3. A catalogue organised by musical content, not song titles: genre, feel, tempo, subdivision, technique, difficulty.

## Core loop

Pick a chart, set a loop on the bars you can't play, slow it down, play along to the click and the synth kit, bump the tempo a few BPM each pass, move to the next section.

## v1 scope

In:
- Web app installable as a PWA, offline for downloaded charts
- Engraver with the v1 chart model (see chart schema spec, next document)
- Playback: click, count-in, tempo 40 to 240, loop, playhead, and a synthesised kit. ~~sampled kit, tempo ramp, section jump~~ Revised 8 September 2026: the kit is not sampled, it is `apps/web/src/playback/synthKit.ts`, which calls itself a placeholder preview kit (filtered noise bursts and swept tones from Web Audio primitives); the ramp was cut (M3-45) and section jump was never built. All three are on the out-of-scope list.
- Notation display options: two-voice or single-voice teaching style, beat counts above the staff (1 + 2 + 3 + 4 +), inline drum labels on the first staff
- ~~Mixer: independent click and kit volume, mute the kit (click only), mute individual voices, choice of kit sound (at least two kits at launch)~~ Revised 8 September 2026: what shipped is one guide level slider for the click and the counting voice (`guideLevel` in `apps/web/src/settings.ts`, set from the practice dock), no mutes and one kit.
- Catalogue: 60 to 80 original grooves and fills across six genres, vetted by a paid working drummer; beginner charts written in single-voice teaching style. Where it stands on 8 September 2026: 45 catalogue charts, 47 in the library counting the teacher's lesson sheet and the ghost groove example, across 13 genres, with the taxonomy declaring 15. Reviewed so far by the drum-coach agent and the owner's teacher; the paid reviewer is still an open item.
- Library: search and filter by tag taxonomy, sort by difficulty, favourites, recently practiced
- Practice finder: one screen for learners who don't know the vocabulary, three questions in an accordion above the results (what can you already play, what do you want to work on, what kind of music do you want to play), each answer mapped to tag filters, the line above the list explaining the term it picked. `apps/web/src/screens/Finder.tsx`, `apps/web/src/finder.ts`, `docs/finder-screen-brief.md`. ~~a short guided wizard (what music do you play, what are you struggling with, how long have you played, what tempo feels comfortable)~~ Revised 8 September 2026: it was a wizard for a day, the owner used it and it became one screen; playing time and comfortable tempo were dropped as questions because neither predicts what a student can play.
- ~~Import: MIDI channel 10, MusicXML, Guitar Pro drum tracks, stored privately per account~~ Not built and not planned for 1.0 or 1.1 (`docs/releases.md`). The only ways a chart gets in from outside are a chart in a link (`#/s/<payload>`, kept into My charts) and Import my data on the account screen. Moved to the out-of-scope list on 8 September 2026. ~~Photo import is a spike under conditions (M3-7) in Later.~~ Cut on 12 September 2026 on the owner's decision: photo import was built, tested on real sheets and taken back out (PR 84), and the workshop that followed found that no reader reaches the teacher's handwritten sheets reliably (`docs/photo-import-findings.md`, `docs/photo-import-opuscan.md`). Chart import of any kind is now out, so the two ways in above are the only ways in.
- Accounts: email plus magic link
- Billing: free tier and monthly subscription. Superseded on what the free tier holds: see `docs/pricing-and-the-free-tier.md`
- In-app chart editor good enough for the catalogue authors

Out (explicit non-goals for v1):
- Licensed songs of any kind
- ~~User-to-user sharing of imported charts~~ Shipped 7 September 2026 as sharing by link (M3-6): a chart you kept from a link shows Send, because the button is gated on the chart being one of yours and not on where it came from. The chart travels in the link and no server is involved.
- Tempo ramping (cut 7 September 2026, M3-45: a pass is the transport wrapping round, not the drummer playing, and the tempo stepper covers the honest version by hand)
- Click subdivisions and chart-hide mode (never built, never asked for)
- Section jump (never built; tapping a bar to loop it is what the app does instead)
- Sampled kits and a mixer (not built; see Sample kits below)
- Chart import of any kind: MIDI, MusicXML and Guitar Pro (never built, never planned for 1.0 or 1.1) and photo import, cut on 12 September 2026 after it was built and taken out (`docs/photo-import-findings.md`)
- MIDI input from e-kits and hit scoring
- Own-audio sync and stem separation
- Native iOS and Android apps
- Social features, comments, leaderboards

## Catalogue and content rules

- All catalogue charts are original. Grooves and rudiments are building blocks; a chart may share the feel of a well-known song but must not reproduce a specific song's drum part.
- Titles and marketing never use song or artist names. Tags may use genre and era. "In the style of" language stays out of titles and store listings.
- AI may draft charts from descriptive prompts (feel, tempo, subdivision, technique). Every catalogue chart is reviewed and, where needed, rewritten by a working drummer before release.
- Every chart carries rights metadata from day one: source (original, imported, licensed), author, licence status, territories. This is so licensed content can be added later without a migration.
- Imported charts are private to the account that imported them. They can be sent on by link, since the link carries the chart, but never published (rule 8 and the database check).

## Business model

Superseded 7 September 2026 by the owner's decision under M3-47, written up in `docs/pricing-and-the-free-tier.md`. One line: you pay to write, reading is free. The whole catalogue is free for everyone, signed in or not; the paid tier is writing your own charts past a small free allowance and sending them by link; grandfathering is bounded by when early access ends, not by headcount; no ads, on any tier. There is no pricing page yet and nothing links to one. The number of charts a free account can write and the end of early access are still the owner's to settle. Revised 12 September 2026: with photo import cut, nothing in the product costs money per use, so the subscription (M3-52, M3-53) moves to Later rather than into a release. The axis is unchanged and was never photo import's to justify; what changed is that nothing is left that costs money per use, and four of the six paid features are unbuilt. Grandfathering is struck as of 12 September 2026, so the line above about it being bounded by when early access ends no longer holds. The conditions for taking payment are in the pricing note, section 6.

What this section said before, kept for the record:

- ~~Free: full engraver and player, a slice of the catalogue, importer limited to a small number of charts.~~
- ~~Subscription: full catalogue, unlimited imports, tempo-ramp and practice history, offline downloads. Monthly, with an annual option later.~~

Longer term, publisher licensing for real songs once revenue supports the legal and reporting cost. That part still stands.

## Platforms and architecture

- Frontend: TypeScript, React, PWA. Engraver is a standalone package, `barline-engrave`, MIT licensed, no framework dependency.
- Backend: Python, FastAPI, Postgres. ~~background job queue for imports, object storage for assets~~ Neither exists; both were for the importers, which are not built.
- Contract: the chart format is a JSON Schema. Pydantic models and TypeScript types are generated from it; both sides validate.
- Hosting: Vercel for the web app; Supabase for auth and the account database (Postgres with row-level security); the FastAPI service is hosted as Vercel Python functions (`services/api/api/index.py` behind `services/api/vercel.json`), holds the service role key and validates every chart write. ~~built and tested in CI and hosted later, when private charts need it~~ Private charts needed it, so it is hosted (revised 8 September 2026). Local development on the owner's machine with the Supabase CLI; homelab later for batch jobs.
- Repo: GitHub monorepo, CI on push, app code proprietary.

## Roadmap

Superseded 7 September 2026 by `docs/releases.md`, the plan of record: Early access (shipped: everything live before 1.0), 1.0 Hand it over (shipped 8 September 2026: a teacher writes a chart and a student receives it), 1.1 Practice that counts (building now) and Later. Every open backlog item is assigned to one of them, and the public page at `#/roadmap` is built from that document. The milestone list below is kept as history. M0 to M2 shipped roughly as written; M3 became private charts, the editor and sharing by link instead of importers; M4 to M6 were never scheduled, and the ramp, the sampled kit and billing in M4 are cut, not built and deferred respectively.

Old plan:

- M0: product spec, chart schema, catalogue schema and tag taxonomy
- M1: TypeScript port of the engraver with tests, v1 chart model rendering, local persistence
- M2: backend, accounts, library UI, catalogue authoring editor, first 20 charts
- M3: importers (MIDI, MusicXML, Guitar Pro)
- M4: sampled kit, mixer, tempo ramp, practice history, billing, PWA offline; public v1
- M5: own-audio sync with tempo map and time-stretch, Demucs drumless stems
- M6: native shells
- Later: e-kit MIDI input and scoring, publisher licensing

## Success measures for v1

- A beginner can open a chart and start a loop in under 30 seconds without instructions
- Weekly active practice sessions per subscriber
- Free to paid conversion, once there is anything to convert to. Nothing is charged for today and the subscription is in Later
- ~~Import success rate on real-world MIDI and MusicXML files (no importer is built, so this cannot be measured yet)~~ Gone 12 September 2026: chart import of any kind is out of the product, so there is no rate to measure

## Risks

- Catalogue depth: without real songs, the catalogue has to earn its place through search quality and teaching value. Mitigation: taxonomy first, content second.
- Notation edge cases: triplets, flams, rolls and odd meters are where engravers break. Mitigation: model them in the schema now, test the engraver against a fixture set.
- Solo-developer scope: v1 is deliberately narrow. Anything not listed under "In" is out.
- Sample licensing: kit samples must be CC0, public domain or CC-BY. Avoid share-alike licences, which can attach conditions to processed samples.

## Sample kits

Built 10 September 2026 (M3-115): one kit, Naked Drums by Wilkinson Audio, CC BY 4.0, chosen by the owner, trimmed to three velocity layers and two round robins per drum and mixed to mono by `scripts/build_kit.py`, with a credits screen at `#/credits` that is a row in the menu. MP3 rather than Opus, because an iPhone will not decode Ogg Opus through the Web Audio API and every browser decodes MP3; about two megabytes. The synthesised kit stays underneath for the click, the five unsampled drums and any hit before its sample lands. The plan below is what it was built from; the second kit is Later.

Bar Line's kit sounds are sampled recordings of real drums, one audio file per voice per velocity layer, triggered by the chart. Source options with licences that allow commercial use:

- CC0 or public domain, no conditions: SM Drums (public domain, deeply sampled), Karoryfer Samples' Big Rusty Drums, Swirly Drums (brushes) and Gogodze Phu (lo-fi to hi-fi)
- CC-BY 4.0, attribution required: DrumGizmo DRSKit and Muldjord Kit, Wilkinson Audio Naked Drums
- Avoid: Salamander Drumkit (CC-BY-SA 3.0); share-alike terms on modified samples are a poor fit for a commercial app

Plan: ship two kits at launch, one open rock kit (DRSKit or SM Drums) and one tighter studio kit, trimmed to 3 velocity layers and 2 round robins per voice and encoded as Opus so each kit is a few MB. Attribution shown in the app's credits screen (not built). Long term, record a Bar Line house kit.

## Free tier limits (proposal, SUPERSEDED 7 September 2026)

Kept for the record. The owner settled this under M3-47 and the answer is the
opposite of the proposal: you pay to write, reading is free. The decision, with
the reasoning and the copy it produces, is in `docs/pricing-and-the-free-tier.md`.

What was proposed, and what happened to it:

- ~~Catalogue: 15 charts, spread across genres and difficulty levels~~ Dropped.
  Charts are compiled into the app bundle, so a cap on reading is theatre anyone
  can read past in devtools, and making it real would cost the offline story.
- ~~Imports: 5 charts stored~~ Still available as a lever, but as a cost control
  rather than scarcity: photo import calls a model API and costs money per use.
- ~~Practice history: last 7 days~~ Dropped. A student's own history is what they
  came back for, and deleting it to sell it back is the worst available first
  impression.
- ~~Tempo ramp, offline downloads, additional kits: subscription only~~ The tempo
  ramp was cut from the backlog entirely on 7 September, so that part is stale for
  a second reason.

What replaces it: the free tier is reading, the whole catalogue, for everyone. The
paid tier is writing your own charts and sending them by link. No ads, on any tier.

## Open items

- Catalogue reviewer: the owner's teacher; agree scope and rate
- Trademark and domain check on Bar Line (CIPO, USPTO, app stores); not urgent, rename is acceptable
- Pick the two launch kits and confirm attribution text
