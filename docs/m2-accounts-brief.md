# M2 brief: accounts and sync

Owner decisions this brief builds on: the app stays local-first and works fully signed out; sign-in is an optional layer that syncs. Stack is Supabase (Postgres, magic-link email auth, row-level security) beside the existing FastAPI service, which verifies Supabase JWTs on its validation and catalogue endpoints. The web app stays on Vercel. The spec's Platforms section still says AWS; update it when this milestone closes.

## Goal

A drummer can sign in with an email link on a second device and find the same loops, tempos, favourites and practice history they had on the first, and can lose the network mid-practice without noticing. Everything that works today keeps working with no account.

## Non-goals for this milestone

- Billing, plan limits or paywalls (M4). Practice history is recorded in full; the free tier's 7 day window is applied at display time when billing lands.
- Importers (M3). Private charts here are the storage they will write into, nothing more.
- Sharing charts or history between users, teacher dashboards, social features (spec non-goals).
- Passwords, OAuth providers, analytics SDKs.
- Real-time or collaborative editing. Sync is per record, latest write wins.

## Account data model in plain language

Every table below has a row-level security policy: you read and write your own rows and nothing else. Every syncable row carries `updated_at`, set by the client when it writes.

- Profile. One row per account, keyed by the Supabase auth user id. Email lives in Supabase auth and is not copied. Holds `plan` (free until M4) and `created_at`. Replaces the `users` entity in the catalogue schema.
- Global preferences. One row per account: keep awake, play side, last chart id, guide level. The same four fields `apps/web/src/settings.ts` stores today under `barline.prefs.v1`.
- Per-chart settings. One row per account per chart id: loop (bars and beats, the same shape the app stores today), bpm, count mode, count-in, counts, labels, bar numbers. The same fields as `ChartSettings` in `settings.ts`.
- Favourites. One row per account per chart id with an `on` flag. Removing a favourite writes `on = false` rather than deleting the row, so it syncs like any other write.
- Practice days. One row per account per chart id per local calendar day: passes, seconds played, lowest, highest and last tempo. Fed by the transport's pass counter (`pass` in `apps/web/src/playback/transport.ts`, which increments at each loop wrap). Whether a finer record is kept is open question 1.
- Private charts (slice 5). Rows in the catalogue `charts` table with `owner_id` set and `published_at` null. Visible only to the owner. The publishing check constraint in the catalogue schema stays as written, so an imported chart can never be published by accident.

## Sync rule

- Local first. Every write lands in localStorage first, exactly as today, then is appended to an outbox queue. Playback, loop edits and tempo changes never wait on the network and the sync code never runs on the audio path.
- Latest write wins per record. A record is one row above (one chart's settings, one favourite, one practice day). The row with the later `updated_at` replaces the other, whole. Ties go to the server copy.
- Push when online and signed in, with retry and backoff. Pull on app start, on sign-in and when the tab regains focus. Signed out, the outbox is not created; nothing leaves the device.
- Practice days merge by taking the larger pass count and seconds, the wider tempo range and the later last tempo, because two devices on the same day both hold true partial totals. This is the one exception to whole-record replacement.
- Sync failures are silent to the drummer except for a small "not synced" mark in the account sheet.

## Privacy basics

- Stored: your email (in Supabase auth), the preferences, per-chart settings, favourites and practice days above, and later your private charts. Nothing else about you.
- No analytics SDK, no tracking pixels, no third-party scripts. The only logs are the ones Vercel and Supabase keep by default.
- Deleting your account deletes the auth user and every row in every table above, including private charts, in one transaction. There is no soft delete and no grace period. The device keeps its local copy until you clear it.
- Nothing is ever visible to another user. Row-level security is the enforcement, tested, not a convention.

## Slices, one PR each, in order

### Slice 1: data model, Supabase project, migrations, RLS, environment, local dev

Stories M2-16 to M2-19. Review: tech-lead on the migrations, RLS policies, JWT verification and secrets handling.

M2-16 Decision (owner): Supabase tier, region and project name.
- As the owner, I want the Supabase tier and region decided so that slice 1 can create the project.
- [ ] Owner records tier (free or Pro), region and project name in this brief's open questions section.
- [ ] Free tier accepted only with a note on the pause-after-inactivity behaviour and the plan to upgrade before public v1.

M2-17 Account tables, migrations and RLS.
- As a learner, I want my settings stored under my account and nobody else's so that only I can read or change them.
- [ ] Migrations under `services/api` (or a `supabase/` folder at the repo root; tech-lead picks) create profiles, preferences, chart_settings, favourites, practice_days with `updated_at` and RLS as described above.
- [ ] A profile row is created by trigger when an auth user is created.
- [ ] An RLS test with two users proves user A cannot select, insert, update or delete user B's rows in any table. Runs in `uv run pytest` against a local Supabase.
- [ ] Deleting the auth user cascades to every table (tested).
- [ ] A plain-language table description is added to `docs/barline-catalogue-schema.md` under Entities, replacing `users` and the `library` favourite relation.

M2-18 Environment plumbing and local dev story.
- As the owner, I want to run the whole stack on one machine so that account features can be built and tested offline.
- [ ] `supabase start` (CLI) brings up Postgres, auth and the inbucket mail viewer; README explains it in under ten lines.
- [ ] `.env.example` files for web and API list every variable with a one-line purpose; no secret is committed.
- [ ] The web app reads the Supabase URL and anon key from Vite env; missing values mean the account layer is absent and the app runs signed out with no errors.
- [ ] Vercel preview and production environments documented with which variables each needs.
- [ ] CI runs the migrations and the RLS test.

M2-19 API verifies Supabase JWTs.
- As a catalogue author, I want the API to know who I am so that validation and catalogue writes can be tied to my account later.
- [ ] A FastAPI dependency verifies the Supabase JWT against the project's JWKS and yields the user id; expired or tampered tokens return 401.
- [ ] Catalogue read and chart validation endpoints accept a missing token and behave as today.
- [ ] Tests cover valid, expired, wrong-issuer and missing tokens with a locally signed key; `ruff` clean.

### Slice 2: magic-link sign-in and preference sync

Stories M2-20 to M2-23. Review: tech-lead on the sync queue and the deletion path; drum-coach checks that nothing in the practice dock changed or slowed.

M2-20 Magic-link sign-in and sign-out.
- As a learner, I want to sign in with an email link so that I never need a password at the kit.
- [ ] An account sheet reachable from the library has an email field, a Send link button and, once signed in, the email, a Sign out button and a Delete account button.
- [ ] Sending a link shows "Check your email" and the app stays usable behind the sheet.
- [ ] Opening the link on the same device signs in without reloading the chart; on another device it opens the library signed in.
- [ ] Signed out, every screen behaves exactly as before; the tests in `apps/web/src` all pass unchanged.
- [ ] Tester check: sign in, sign out, sign in again on a second browser profile using the local inbucket mailbox.

M2-21 Sync queue and preference sync.
- As a learner, I want my loops, tempos and preferences to follow me between my phone and my laptop so that I set them once.
- [ ] `settings.ts` gains an outbox: each `saveSettings` and `saveGlobalSettings` call also queues a record with `updated_at`; signed out, the queue is not created.
- [ ] Push and pull follow the sync rule above; a unit test with a fake transport proves latest write wins per record and that a queued write survives a reload.
- [ ] Playback never awaits sync: a test asserts the transport's play, stop and loop calls make no network call.
- [ ] Changing the loop on device A and the count mode on device B for the same chart ends with both devices showing the later of each field's record (whole-record rule; documented in the test).
- [ ] `lastChartId` syncs, so the Continue card on a new device offers the chart you last played elsewhere.
- [ ] The account sheet shows "Synced" or "Not synced" with the time of the last successful push.

M2-22 Decision (owner): local data on first sign-in.
- As a learner, I want the app to do something predictable with the settings already on my device when I sign in so that nothing is lost.
- [ ] Owner picks one: (a) keep local, upload it as written now, then latest write wins going forward (proposed default and what M2-21 implements until told otherwise); (b) account wins, local replaced; (c) ask the drummer.
- [ ] Decision recorded in this brief and M2-21's test adjusted if the answer is not (a).

M2-23 Delete account removes everything.
- As a learner, I want to delete my account and know nothing is left so that trying Bar Line costs me nothing.
- [ ] Delete account asks for confirmation by typing "delete", then removes the auth user and every row in every account table.
- [ ] After deletion the device is signed out and keeps its local settings; a note says so.
- [ ] An API or SQL test creates a user with rows in every table, deletes, and asserts zero rows remain.
- [ ] The privacy paragraph above is copied into the notation help sheet's neighbour, a short Account and privacy page, in plain language.

### Slice 3: favourites in the library

Stories M2-24 and M2-25. Review: drum-coach on where the favourite control sits so it is easy to hit between passes and never confused with Play.

M2-24 Favourites, local and in the library.
- As a learner, I want to mark the charts my teacher gave me this week so that I can find them in one tap.
- [ ] A favourite toggle on the chart screen and on each library card; state stored locally under a new key and available signed out.
- [ ] A Favourites filter in the library shows only favourited charts and reads "No favourites yet. Tap the star on a chart." when empty.
- [ ] The Continue card is unaffected.
- [ ] Unit test for the store; a tester favourites three charts, reloads, filters and sees the three.

M2-25 Favourites sync.
- As a learner, I want my favourites on every device so that the list is the same at the kit and on the sofa.
- [ ] Favourites are a record type in the M2-21 queue with the `on` flag; removal syncs as a write.
- [ ] Test: favourite on A, remove on B later, both end with it removed; the reverse order ends with it favourited.

### Slice 4: practice history from the pass counter

Stories M2-26 to M2-29. Review: drum-coach decides what counts as practice worth recording and reviews the wording of the per-chart view; tech-lead reviews the merge rule for practice days.

M2-26 Decision (owner, advised by drum-coach): what practice history records.
- As the owner, I want to decide whether history keeps every pass or one row per chart per day so that the tables and the view are built once.
- [ ] Drum-coach gives a recommendation in one paragraph: does a teacher want to see "ten clean passes at 92 then 96" or "Tuesday, 14 passes, 88 to 96"?
- [ ] Owner records the answer. Proposed default: per chart per day, which M2-27 implements until told otherwise.

M2-27 Record practice locally from the pass counter.
- As a learner, I want the app to count what I actually played so that "play it clean ten times a day" is checked for me.
- [ ] Each time the transport's `pass` increments while playing, today's row for the chart gains one pass; seconds played and the low, high and last tempo are updated. Stored locally, signed out included.
- [ ] A pass that is cut short by Stop does not count; a loop change mid-play resets the count as the transport already does and does not lose recorded passes.
- [ ] Days use the device's local calendar date.
- [ ] Unit test drives `transport.test.ts`'s fake clock through five passes and asserts one row with passes 5 and the tempo range used.

M2-28 Per-chart practice view.
- As a learner, I want to see what I did on this chart over the last weeks so that I know whether to bump the tempo.
- [ ] A Practice tab or sheet on the chart screen lists recent days with passes and tempo range, newest first, and a one-line total ("42 passes over 6 days, 80 to 100 bpm").
- [ ] Empty state: "Nothing recorded yet. Set a loop and press Play."
- [ ] No charts, graphs or streaks in this slice; a list is enough.
- [ ] Drum-coach reviews the wording and confirms the view encourages tempo bumps, not pass chasing.

M2-29 Practice history sync and Recently practiced sort.
- As a teacher, I want my student's history to be on whichever device they open so that we can look at it together in the lesson.
- [ ] Practice days are a record type in the queue, merged by the practice-day rule (larger counts, wider range, later last tempo); test covers two devices recording the same day offline then syncing.
- [ ] The library gains a Recently practiced sort driven by the latest practice day per chart, local or synced.
- [ ] No 7 day cap is applied; a comment points at M4 billing for where the cap goes.

### Slice 5: private charts

Stories M2-30 and M2-31. Review: tech-lead on RLS and the write path through the API validator; notation-expert is not needed because the chart model does not change.

M2-30 Private charts table, RLS and validated write.
- As a catalogue author, I want to save a chart that only I can see so that the editor and the importers have somewhere to put their output.
- [ ] `charts` gains `owner_id`; RLS shows a row when `published_at` is set or `owner_id` is the caller; the publishing check constraint from the catalogue schema is in place.
- [ ] A FastAPI endpoint accepts a chart document with a Supabase JWT, runs the existing validator and all eight rules, and inserts or updates the row with the denormalised columns; invalid documents return 422 with the validator's messages.
- [ ] Rights source on a private chart is `original` or `imported`, never `licensed`; a test proves a private chart cannot be published.
- [ ] RLS test: user A cannot read user B's private chart by id.

M2-31 My charts in the library.
- As a learner, I want my own charts beside the catalogue so that practicing them uses the same loop and tempo tools.
- [ ] A My charts section in the library lists the signed-in user's private charts; signed out, the section is absent.
- [ ] Opening one renders and plays with the full practice dock; per-chart settings, favourites and practice history work on it because they key on chart id.
- [ ] Private charts are cached locally after first open so they play offline.
- [ ] Test: insert a fixture as a private chart for a test user and assert it appears in that user's library and nobody else's.

## What done looks like

Sign in on a laptop, set a loop and tempo on a chart, favourite it, play ten passes. Sign in on a phone: the Continue card offers that chart with the same loop and tempo, the star is lit, the Practice sheet shows ten passes today. Turn the phone's network off and practice for ten minutes with no change in behaviour; turn it on and the passes appear on the laptop. Delete the account and no row for that user exists anywhere.

## Known risks

- Supabase free tier pauses inactive projects; fine for development, not for public v1. Covered by M2-16.
- Device clocks decide latest write wins. A badly wrong clock could win every conflict; mitigated by taking the server time when the client clock is more than a day off the server's, and by the merge rule for practice days.
- The outbox and the settings store both live in localStorage, which is small and can be cleared by the browser. The queue is bounded and drops oldest preference writes first, never practice days.
- Two backends (Supabase direct from the client, FastAPI for validation) mean two places to check auth. The JWT dependency in M2-19 and the RLS tests in M2-17 are the guard.
- Magic-link email deliverability on Supabase's default sender is poor; use a custom SMTP sender before inviting testers.

## Open questions for the owner

1. Should practice history record every pass with its tempo, or one row per chart per day? Proposed: per day. Decision item M2-26, with the drum-coach's advice.
2. Is the Supabase free tier acceptable for M2 and the closed test, with an upgrade before public v1? Decision item M2-16.
3. Signing in on a device that already has settings: keep local and upload, account wins, or ask? Proposed: keep local and upload. Decision item M2-22.
4. Should `lastChartId` sync across devices (Continue card follows you) or stay per device? Proposed: sync.
5. Should the account and privacy text offer a data export now, or wait until there is a request? Proposed: wait; deletion is enough for M2.
6. Custom SMTP sender and from-address for the magic links: which domain, given the trademark check on the name is still open?

## Decisions recorded

- 2026-09-06 Local-first with optional sign-in; Supabase plus FastAPI; Vercel hosting (owner).
- 2026-09-06 Latest write wins per record, practice days merged by totals (product-owner, to be confirmed by tech-lead in M2-21 review).
