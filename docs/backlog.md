# Barline backlog

Maintained by the product-owner agent. One line per story. Status: todo, doing, review, done.

## M1 engraver and viewer

- [ ] M1-1 Rests in two-voice charts sit clear of the other voice's notes (fixture: example-ghost-groove) | doing | engraver dev
- [ ] M1-2 Dynamics and sticking never overlap under the staff | doing
- [ ] M1-3 Counts row handles a beat with both sixteenths and a triplet | todo
- [ ] M1-4 Chart viewer: playhead, loop handles, tempo and click ported from docs/prototype onto the engraver timeline | doing
- [ ] M1-5 Conventions sheet: render every articulation and structure on one page for the teacher to mark up | todo | notation-expert
- [ ] M1-6 Both test suites validate every file under packages/chart-schema/fixtures (including catalogue/), not only the two named fixtures | todo | tech-lead
- [ ] M1-7 Viewer shell: library screen, dark notation, labelled practice dock, notation help sheet (see M1-4 for playback) | doing

## M2 backend and library

- [ ] M2-1 Postgres schema from docs/barline-catalogue-schema.md, migrations, seed with fixtures | todo
- [ ] M2-2 Accounts with email magic link | todo
- [ ] M2-3 Chart CRUD with validation on write | todo
- [ ] M2-4 Library screen: search, filter, sort by difficulty | todo
- [ ] M2-5 Catalogue authoring editor good enough for 20 charts | todo
- [ ] M2-6 First 20 original charts, reviewed | todo | catalogue-author then drum-coach

## Changelog

- 2026-09-05 M0 done: product spec, chart schema, taxonomy, catalogue schema. M1 started: engraver ported with tests, Python validator, chart viewer.
- 2026-09-05 Repo import PR: repeat expansion fixed for back-to-back passages and implicit starts; note.drum accepts kit ids so rule 7 runs; all eight rules tested on both sides.
