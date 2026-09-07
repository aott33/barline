# Barline: product spec v0.1

Drum practice with charts that are actually correct.

Status: v0.3, revised after the teacher's lesson sheet. Everything here reflects decisions made so far; open items are listed at the end.

## One-liner

Barline is a drum practice app that renders proper drum-set notation, gives you the loop, slow-down, count-in and click tools you need to learn a part, and ships with an original catalogue of grooves and fills that you can search by what you want to practice.

## Who it's for

Primary: beginner to intermediate drummers, on electronic or acoustic kits, who are learning from a teacher or on their own and want to read real notation rather than tab.

Secondary: teachers who want to hand a student a chart and a practice routine.

Not for v1: pro transcribers, arrangers, notation-software power users.

## The problem

Songsterr and similar tab sites have the catalogue but treat drums as an afterthought: a guitar tab engine with drum heads bolted on, non-standard notation, and no practice structure. Drumeo has lessons but a weak song-practice experience. Neither lets a learner search for "16th-note hat groove under 90 BPM with ghost notes."

## Why Barline wins

1. Notation that matches what a teacher writes: two-voice engraving (hands up, feet down), correct heads, beat-grouped beams, per-voice rests, articulations.
2. Practice tools first, media player second: the loop, tempo and click controls are the primary interface, not buried behind a play button. Bar-range loop with draggable handles, smooth playhead, tempo ramping, count-in, click subdivisions, chart-hide mode.
3. A catalogue organised by musical content, not song titles: genre, feel, tempo, subdivision, technique, difficulty.

## Core loop

Pick a chart, set a loop on the bars you can't play, slow it down, play along to the click and the synth kit, bump the tempo a few BPM each pass, move to the next section.

## v1 scope

In:
- Web app installable as a PWA, offline for downloaded charts
- Engraver with the v1 chart model (see chart schema spec, next document)
- Playback: sampled kit, click, count-in, tempo 40 to 240, loop, tempo ramp, playhead, section jump
- Notation display options: two-voice or single-voice teaching style, beat counts above the staff (1 + 2 + 3 + 4 +), inline drum labels on the first staff
- Mixer: independent click and kit volume, mute the kit (click only), mute individual voices, choice of kit sound (at least two kits at launch)
- Catalogue: 60 to 80 original grooves and fills across six genres, vetted by a paid working drummer; beginner charts written in single-voice teaching style
- Library: search and filter by tag taxonomy, sort by difficulty, favourites, recently practised
- Practice finder: a short guided wizard for learners who don't know the vocabulary (what music do you play, what are you struggling with, how long have you played, what tempo feels comfortable) that maps answers to tag filters and explains the terms it picked
- Import: MIDI channel 10, MusicXML, Guitar Pro drum tracks, stored privately per account
- Accounts: email plus magic link
- Billing: free tier and monthly subscription. Superseded on what the free tier holds: see `docs/pricing-and-the-free-tier.md`
- In-app chart editor good enough for the catalogue authors

Out (explicit non-goals for v1):
- Licensed songs of any kind
- User-to-user sharing of imported charts
- MIDI input from e-kits and hit scoring
- Own-audio sync and stem separation
- Native iOS and Android apps
- Social features, comments, leaderboards

## Catalogue and content rules

- All catalogue charts are original. Grooves and rudiments are building blocks; a chart may share the feel of a well-known song but must not reproduce a specific song's drum part.
- Titles and marketing never use song or artist names. Tags may use genre and era. "In the style of" language stays out of titles and store listings.
- AI may draft charts from descriptive prompts (feel, tempo, subdivision, technique). Every catalogue chart is reviewed and, where needed, rewritten by a working drummer before release.
- Every chart carries rights metadata from day one: source (original, imported, licensed), author, licence status, territories. This is so licensed content can be added later without a migration.
- Imported charts are private to the account that imported them.

## Business model

Free: full engraver and player, a slice of the catalogue, importer limited to a small number of charts.
Subscription: full catalogue, unlimited imports, tempo-ramp and practice history, offline downloads. Monthly, with an annual option later.

Longer term, publisher licensing for real songs once revenue supports the legal and reporting cost.

## Platforms and architecture

- Frontend: TypeScript, React, PWA. Engraver is a standalone package, `barline-engrave`, MIT licensed, no framework dependency.
- Backend: Python, FastAPI, Postgres, background job queue for imports, object storage for assets.
- Contract: the chart format is a JSON Schema. Pydantic models and TypeScript types are generated from it; both sides validate.
- Hosting: Vercel for the web app; Supabase for auth and the account database (Postgres with row-level security); the FastAPI service is built and tested in CI and hosted later, when private charts need it. Local development on the owner's machine with the Supabase CLI; homelab later for batch jobs.
- Repo: GitHub monorepo, CI on push, app code proprietary.

## Roadmap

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
- Free to paid conversion
- Import success rate on real-world MIDI and MusicXML files

## Risks

- Catalogue depth: without real songs, the catalogue has to earn its place through search quality and teaching value. Mitigation: taxonomy first, content second.
- Notation edge cases: triplets, flams, rolls and odd meters are where engravers break. Mitigation: model them in the schema now, test the engraver against a fixture set.
- Solo-developer scope: v1 is deliberately narrow. Anything not listed under "In" is out.
- Sample licensing: kit samples must be CC0, public domain or CC-BY. Avoid share-alike licences, which can attach conditions to processed samples.

## Sample kits

Barline's kit sounds are sampled recordings of real drums, one audio file per voice per velocity layer, triggered by the chart. Source options with licences that allow commercial use:

- CC0 or public domain, no conditions: SM Drums (public domain, deeply sampled), Karoryfer Samples' Big Rusty Drums, Swirly Drums (brushes) and Gogodze Phu (lo-fi to hi-fi)
- CC-BY 4.0, attribution required: DrumGizmo DRSKit and Muldjord Kit, Wilkinson Audio Naked Drums
- Avoid: Salamander Drumkit (CC-BY-SA 3.0); share-alike terms on modified samples are a poor fit for a commercial app

Plan: ship two kits at launch, one open rock kit (DRSKit or SM Drums) and one tighter studio kit, trimmed to 3 velocity layers and 2 round robins per voice and encoded as Opus so each kit is a few MB. Attribution shown in the app's credits screen. Long term, record a Barline house kit.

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
- Trademark and domain check on Barline (CIPO, USPTO, app stores); not urgent, rename is acceptable
- Pick the two launch kits and confirm attribution text
