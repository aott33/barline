# Barline backlog

Maintained by the product-owner agent. One line per story. Status: todo, doing, review, done.

## M1 engraver and viewer

- [ ] M1-1 Rests in two-voice charts sit clear of the other voice's notes (fixture: example-ghost-groove) | doing | engraver dev
- [ ] M1-2 Dynamics and sticking never overlap under the staff | doing
- [ ] M1-3 Counts row handles a beat with both sixteenths and a triplet | todo
- [x] M1-4 Chart viewer: playhead, loop handles, tempo and click ported from docs/prototype onto the engraver timeline | done
- [ ] M1-5 Conventions sheet: render every articulation and structure on one page for the teacher to mark up | todo | notation-expert
- [ ] M1-6 Both test suites validate every file under packages/chart-schema/fixtures (including catalogue/), not only the two named fixtures | todo | tech-lead
- [x] M1-7 Viewer shell: library screen, dark notation, labelled practice dock, notation help sheet (see M1-4 for playback) | done
- [x] M1-8 Keep the screen on while playing (wake lock) | done
- [x] M1-9 Count modes: click, spoken beats, spoken counts as written | done

## M2 backend and library

- [ ] M2-1 Postgres schema from docs/barline-catalogue-schema.md, migrations, seed with fixtures | todo
- [ ] M2-2 Accounts with email magic link | todo
- [ ] M2-3 Chart CRUD with validation on write | todo
- [ ] M2-4 Library screen: search, filter, sort by difficulty | todo
- [ ] M2-5 Catalogue authoring editor good enough for 20 charts | todo
- [ ] M2-6 First 20 original charts, reviewed | review | catalogue-author then drum-coach
- [x] M2-7 Catalogue batch 2 from the coach review: a level 2 kick doubles groove, a level 4 snare displacement groove, a hands-only pad rudiment (double strokes or flams) so the finder's "my feet" and "practice pad" answers return charts | done | catalogue-author then drum-coach
- [ ] M2-8 Tempo mark for compound meters: the format has no dotted tempo unit, so 12/8 charts show quarter = 96 instead of dotted quarter = 64; needs a schema decision (dots on tempo or a dotted unit) and the full contract update | todo | notation-expert then tech-lead
- [ ] M2-9 Proportional note spacing: size each bar by the gaps between onsets rather than linearly by time, so sextuplet bars fit phone width with the label column, a simile bar can share a system with the bar it repeats, and ghost-note parentheses get room | todo | notation-expert then engraver dev
- [x] M2-10 Remember where you were: reopen on the last chart with its loop and tempo intact (settings already persist per chart; this is one saved id) | done
- [x] M2-11 Pass counter: a small count of loop passes in the dock, so "play it clean ten times" is measurable | done
- [x] M2-12 Tap tempo: tap the tempo readout four times on the beat to set the bpm, for matching a song in your head | done
- [x] M2-13 Level balance: one slider for the click and voice against the kit | done
- [x] M2-14 Thumb side: a "Play button on the right" preference that mirrors the dock so Play sits under the near thumb in portrait and landscape; note in help that Space and Bluetooth page-turner pedals start and stop playback | done
- [ ] M2-15 Practice finder: treat an empty genre as matching every genre answer, so pad rudiments with no genre still appear for "Practice pad" and "Faster hands" | todo

## Changelog

- 2026-09-05 Practice flow: the library opens with a Continue card for the last chart and its saved loop and tempo; the Loop button counts passes while playing; a Tap tempo button (and the T key) sets the bpm from taps on the beat; a Click and voice level slider balances the guide sounds against the kit.
- 2026-09-05 Catalogue: twenty original charts at levels 1 to 5 added under fixtures/catalogue, reviewed by the drum-coach agent; both test suites and the app library now discover every chart file; compact landscape layout.
- 2026-09-05 M0 done: product spec, chart schema, taxonomy, catalogue schema. M1 started: engraver ported with tests, Python validator, chart viewer.
- 2026-09-05 Repo import PR: repeat expansion fixed for back-to-back passages and implicit starts; note.drum accepts kit ids so rule 7 runs; all eight rules tested on both sides.
- 2026-09-05 Practice at the kit: the screen stays on while a chart plays, and the Count button now cycles Off, Click, spoken Beats and the written counts (1 e + a, 2 trip let) spoken from the same rule the engraver prints them with.
