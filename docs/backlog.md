# Barline backlog

Maintained by the product-owner agent. One line per story. Status: todo, doing, review, done.

## M1 engraver and viewer

- [x] M1-1 Rests in two-voice charts sit clear of the other voice's notes (fixture: example-ghost-groove) | done | engraver dev
- [x] M1-2 Dynamics and sticking never overlap under the staff | done
- [ ] M1-3 Counts row handles a beat with both sixteenths and a triplet | doing
- [x] M1-4 Chart viewer: playhead, loop handles, tempo and click ported from docs/prototype onto the engraver timeline | done
- [ ] M1-5 Conventions sheet: render every articulation and structure on one page for the teacher to mark up | doing | notation-expert
- [x] M1-6 Both test suites validate every file under packages/chart-schema/fixtures (including catalogue/), not only the two named fixtures | done | tech-lead
- [x] M1-7 Viewer shell: library screen, dark notation, labelled practice dock, notation help sheet (see M1-4 for playback) | done
- [x] M1-8 Keep the screen on while playing (wake lock) | done
- [x] M1-9 Count modes: click, spoken beats, spoken counts as written | done

## M2 backend and library

- [ ] M2-1 Postgres schema from docs/barline-catalogue-schema.md, migrations, seed with fixtures | todo
- [ ] M2-2 Accounts with email magic link | todo
- [ ] M2-3 Chart CRUD with validation on write | todo
- [x] M2-4 Library screen: search, filter, sort by difficulty | done
- [ ] M2-5 Catalogue authoring editor good enough for 20 charts | todo
- [x] M2-6 First 20 original charts, reviewed | done | catalogue-author then drum-coach
- [x] M2-7 Catalogue batch 2 from the coach review: a level 2 kick doubles groove, a level 4 snare displacement groove, a hands-only pad rudiment (double strokes or flams) so the finder's "my feet" and "practice pad" answers return charts | done | catalogue-author then drum-coach
- [ ] M2-8 Tempo mark for compound meters: the format has no dotted tempo unit, so 12/8 charts show quarter = 96 instead of dotted quarter = 64; needs a schema decision (dots on tempo or a dotted unit) and the full contract update | todo | notation-expert then tech-lead
- [ ] M2-9 Proportional note spacing: size each bar by the gaps between onsets rather than linearly by time, so sextuplet bars fit phone width with the label column, a simile bar can share a system with the bar it repeats, and ghost-note parentheses get room | doing | notation-expert then engraver dev
- [x] M2-10 Remember where you were: reopen on the last chart with its loop and tempo intact (settings already persist per chart; this is one saved id) | done
- [x] M2-11 Pass counter: a small count of loop passes in the dock, so "play it clean ten times" is measurable | done
- [x] M2-12 Tap tempo: tap the tempo readout four times on the beat to set the bpm, for matching a song in your head | done
- [x] M2-13 Level balance: one slider for the click and voice against the kit | done
- [x] M2-14 Thumb side: a "Play button on the right" preference that mirrors the dock so Play sits under the near thumb in portrait and landscape; note in help that Space and Bluetooth page-turner pedals start and stop playback | done
- [ ] M2-15 Practice finder: treat an empty genre as matching every genre answer, so pad rudiments with no genre still appear for "Practice pad" and "Faster hands" | todo

## M2 accounts and sync

Brief: docs/m2-accounts-brief.md. Local-first, sign-in optional, Supabase beside FastAPI, Vercel hosting. Five PRs in order.

- [x] M2-16 Decision: Supabase tier, region and project name; free tier only with the pause behaviour noted and an upgrade before public v1 | done | owner chose the free tier and created the project; the app treats an unreachable backend as sync off, and the tier is upgraded before real users depend on their history
- [ ] M2-17 Account tables, migrations and RLS: profiles, preferences, chart_settings, favourites, practice_days with updated_at; two-user RLS test and cascade-on-delete test; catalogue schema doc updated | doing | slice 1 delivered supabase/migrations/0001_accounts.sql (preferences, chart_settings, favourites, practice_sessions per the architecture note, RLS forced, four policies each, user_id and updated_at clamp triggers, delete_my_account) and pgTAP tests for the schema guard, two users, anon, cascade and the clamp; the catalogue schema doc update is still open
- [ ] M2-18 Environment plumbing and local dev: supabase start, .env.example for web and API, Vite env with a signed-out fallback when absent, Vercel env documented, CI runs migrations and the RLS test | doing | slice 1 delivered supabase/config.toml and README, .env.example for web and API, supabaseEnv() returning null when unset, .gitignore rules, the v2 settings split with updatedAt, the SyncBackend seam with fake and lazy Supabase adapter, the db workflow on supabase/** changes and the API Dockerfile with BARLINE_SCHEMA_PATH; Vercel env documentation is still open
- [ ] M2-19 API verifies Supabase JWTs: FastAPI dependency against JWKS, 401 on bad tokens, catalogue read and validation still work with no token, tests for valid, expired, wrong-issuer and missing | todo | backend dev then tech-lead
- [ ] M2-20 Magic-link sign-in and sign-out: account sheet from the library, Check your email state, link works on the same or another device, signed-out behaviour unchanged and all web tests pass | doing | slice 2 UI: #/account screen with the email form, the six-digit code form (the link is the fallback and is completed before routing in main.tsx), the signed-in view with Sync now, Sign out and Download my data, an account icon in the library header with a Synced or Not synced mark, and the chart screen holding remote changes until playback stops; tests render every state against a fake controller; the controller itself (useAccount) and the Supabase link completion are the core half | frontend dev then tech-lead
- [ ] M2-21 Sync queue and preference sync: outbox in settings.ts, latest write wins per record, push online and pull on start, sign-in and focus, playback never awaits the network (tested), lastChartId syncs, Synced or Not synced mark | todo | frontend dev then tech-lead and drum-coach
- [ ] M2-22 Decision: local data on first sign-in on a device that already has settings; proposed keep local and upload, then latest write wins | todo | owner
- [ ] M2-23 Delete account removes everything: typed confirmation, auth user and every row gone in one transaction (tested), device stays signed out with local settings, short Account and privacy page | doing | slice 2 UI: the Delete account section on #/account takes the typed word delete before the button enables, shows a one-line note that the settings on this phone stay and returns to the sign-in form; the Account and privacy block sits at the foot of the same screen; the delete function and its zero-rows test are the database half | backend dev then tech-lead
- [ ] M2-24 Favourites, local and in the library: toggle on chart and card, stored locally signed out, Favourites filter with an empty state, Continue card unaffected | todo | frontend dev then drum-coach
- [ ] M2-25 Favourites sync: record type in the queue with an on flag so removal syncs as a write; both conflict orders tested | todo | frontend dev then tech-lead
- [ ] M2-26 Decision: practice history records every pass or one row per chart per day; drum-coach recommends in one paragraph, proposed per day | todo | owner with drum-coach
- [ ] M2-27 Record practice locally from the pass counter: today's row per chart gains a pass at each transport wrap with seconds and low, high and last tempo; cut-short passes do not count; fake-clock test | todo | frontend dev then drum-coach
- [ ] M2-28 Per-chart practice view: recent days newest first with passes and tempo range, one-line total, empty state, no graphs or streaks; drum-coach reviews wording | todo | frontend dev then drum-coach
- [ ] M2-29 Practice history sync and Recently practised sort: practice days merged by larger totals, wider range and later last tempo (two-device test), library sort by latest practice day, no 7 day cap until M4 | todo | frontend dev then tech-lead
- [ ] M2-30 Private charts table, RLS and validated write: owner_id on charts, visible when published or owned, publishing constraint in place, FastAPI write runs the validator and eight rules, 422 on invalid, private charts never publishable (tested) | todo | backend dev then tech-lead
- [ ] M2-31 My charts in the library: section for the signed-in user's private charts, absent signed out, opens with the full dock and per-chart settings, cached for offline, appears only in the owner's library (tested) | todo | frontend dev then tech-lead
- [ ] M2-32 Sign in with Google: provider enabled in Supabase with the client secret only in the dashboard, Continue with Google button beside the code entry, redirect handled before the hash router, same email links to the existing account (tested), round trip checked from the home-screen app on a phone; Sign in with Apple only if a native store wrapper ever ships | todo | frontend dev then tech-lead, after M2-20
- [ ] M2-33 Import my data: on the account screen, pick a barline-data.json exported by Download my data, validate every record with the storage validators, merge into local settings and the outbox by latest write wins, report how many records were applied or skipped, works signed out as a restore and signed in as a sync source (tested with a fixture file and a corrupt file) | todo | frontend dev then tech-lead, after M2-20

## Changelog

- 2026-09-06 Accounts and sync slice 2, UI half: an Account screen at #/account (sign in with a six-digit code, check your email, signed in with sync status, sign out, download my data, delete account with typed confirmation, account and privacy note); an account icon in the library header with a sync mark; the chart screen applies remote settings only when playback is stopped; sign-in links are completed before the router runs; owner setup checklist in docs/accounts-setup.md; tests with testing-library against a fake account controller.
- 2026-09-06 Accounts and sync slice 1: settings storage split into account records with updatedAt (v2 keys, migrated in place from v1) and a device record; SyncBackend seam with an in-memory fake and a lazily loaded Supabase adapter; Supabase project files with migration 0001 (four tables, forced RLS, policies, triggers, delete_my_account) and pgTAP policy tests run by a path-filtered CI job; API reads BARLINE_SCHEMA_PATH, checks the schema at startup and has a Dockerfile; ground rules added to CLAUDE.md, sync model note added, spec hosting updated to Vercel and Supabase.
- 2026-09-06 M2 accounts and sync brief written (docs/m2-accounts-brief.md): local-first with optional magic-link sign-in, Supabase beside FastAPI, five PR slices from data model to private charts, stories M2-16 to M2-31 added with three owner decisions called out.
- 2026-09-05 Practice flow: the library opens with a Continue card for the last chart and its saved loop and tempo; the Loop button counts passes while playing; a Tap tempo button (and the T key) sets the bpm from taps on the beat; a Click and voice level slider balances the guide sounds against the kit.
- 2026-09-05 Catalogue: twenty original charts at levels 1 to 5 added under fixtures/catalogue, reviewed by the drum-coach agent; both test suites and the app library now discover every chart file; compact landscape layout.
- 2026-09-05 M0 done: product spec, chart schema, taxonomy, catalogue schema. M1 started: engraver ported with tests, Python validator, chart viewer.
- 2026-09-05 Repo import PR: repeat expansion fixed for back-to-back passages and implicit starts; note.drum accepts kit ids so rule 7 runs; all eight rules tested on both sides.
- 2026-09-05 Practice at the kit: the screen stays on while a chart plays, and the Count button now cycles Off, Click, spoken Beats and the written counts (1 e + a, 2 trip let) spoken from the same rule the engraver prints them with.
