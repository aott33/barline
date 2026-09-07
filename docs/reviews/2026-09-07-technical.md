# Barline: what is true of this codebase that nobody decided

Tech lead review after the first fortnight. Read `CLAUDE.md`, `docs/architecture.md`,
`git log --oneline -40`, then the code. Nothing in the repository was changed.

Checks run on the tree at `f053ee1`:

- `pnpm typecheck` clean, `pnpm test` green (568 web tests over 38 files, plus the
  engraver suites), `uv run ruff check .` clean, `uv run pytest -q` 84 passed.
- The Pydantic models regenerated from the schema with the README command and
  diffed byte for byte: identical.
- A script that compares every `$defs` property name, required list and enum in
  the schema against the hand-maintained TypeScript types: no drift.

So the build is honest. What follows is what has accumulated around it.

---

## Ranked findings

### 1. The API being down stops all sync, not just chart sync

**What it is.** `pushAll` sends own-chart writes first and then everything else
(`apps/web/src/sync/controller.ts:386-405`). `pushCharts` rethrows anything whose
failure plan is not `drop` (`controller.ts:346`), and a 5xx from the API maps to
`unknown` (`apps/web/src/sync/supabaseBackend.ts:122-126`), which
`failurePlan` turns into `wait_error` (`apps/web/src/sync/engine.ts:417`). The
throw leaves `pushAll` before the `batches` loop is reached, so preferences, last
chart, chart settings, favourites and practice days never go up either.

**How verified.** Read the three functions in order; the control flow is
unambiguous. There is no test for it: `controller.test.ts` covers chart sync being
*off* (no API URL) and a 422 being dropped, but not the API answering 500 while
other record types are queued.

**Cost if left.** api.barline.io having a bad ten minutes silently stops a
drummer's tempo, loop and practice history from reaching their other device, and
the status line says "not synced" without saying why. The two systems are
independent by design; today they fail as one. The architecture doc says what
happens when `VITE_BARLINE_API_URL` is absent and nothing about what happens when
the API is present and broken.

**Fix.** Push the Supabase-direct batches first, or catch out of `pushCharts` so a
chart failure sets the chart error line and lets the rest of the flush continue.

`- [ ] M3-11 An API outage stops chart sync only, not the rest of sync | todo | frontend dev then tech-lead`

---

### 2. A permanent database refusal is a poison pill that blocks the queue forever

**What it is.** `kindOf` maps every status that is not 401 or 403 to `unknown`
(`supabaseBackend.ts:77-82`), and `failurePlan` retries `unknown` forever with
backoff capped at five minutes (`engine.ts:417`). PostgREST answers 400, not 403,
for a check-constraint violation and for the row-cap trigger, which raises
`P0001` (`supabase/migrations/0003_limits.sql:65-66`). So an entry the database
will *never* accept is retried until the browser tab closes, and because the flush
stops at the first failing batch (`controller.ts:390-404`), everything behind it in
the queue stops too.

Two realistic triggers, both from migration 0003: an account at the cap (2000
chart settings, 2000 favourites, 20000 practice days), and
`practice_days_day_range check (day between date '2020-01-01' and current_date + 1)`
(`0003_limits.sql:32`) meeting a device whose clock is set days ahead. The chart
path does not have this problem: `apiErrorKind` maps every 4xx except 401 to
`forbidden`, which drops and reports. The five direct-to-Supabase types have no
equivalent.

**How verified.** Read `kindOf`, `apiErrorKind`, `failurePlan` and both push loops
side by side, then the trigger in 0003. The asymmetry between the two paths is
visible in one screen.

**Cost if left.** Rare, but when it happens sync is dead on that device with no
message and no way out short of clearing storage. It is also invisible in testing
because the fake backend never produces a 400.

**Fix.** Give `kindOf` a `refused` outcome for a 4xx that is not 401 (the API path
already does this), and add a per-entry attempt count so anything that has failed
N times is dropped and reported rather than retried forever.

`- [ ] M3-12 A write the account will never accept is dropped and reported, not retried forever | todo | frontend dev then tech-lead`

---

### 3. There is no JSON Schema validation anywhere in TypeScript

**What it is.** `CLAUDE.md` says the schema is the contract and both validators
move with it. Read the code and "both validators" means both *semantic*
validators. `packages/engrave/src/validate.ts` is 57 lines of the eight rules and
never touches the schema. `services/api/barline_api/chart/validate.py:161-165`
runs `schema_issues` first and then the same eight rules. Nothing in the web app,
the engraver or the chart-schema package loads the schema file at all (grepped for
`ajv`, `jsonschema`, `schema.json`: the only hit is a comment).

On the client the schema's job is done by `looksLikeChart`
(`apps/web/src/sync/records.ts:49-54`), which checks `schemaVersion`, `id`,
`title` and that bars contain voices contain event objects. Five lines standing in
for four hundred. Every path that reads an untrusted chart, `validatePrivateChartRecord`
(`records.ts:62-78`), goes through it: rows pulled from the database, entries read
back from localStorage, and a `barline-data.json` a user picks off their phone in
Import my data.

**How verified.** Read both validators in full; grepped the TypeScript tree for any
schema validator or schema import; checked `packages/engrave/package.json` and
`packages/chart-schema/package.json` (no validator dependency).

**Cost if left.** Today it is contained: the API is the only writer of the `charts`
table and it does run the schema. But the local store and the import file are both
writable by hand, and an invalid duration or an unknown articulation reaching the
engraver is not something the eight rules catch. It also means the contract is only
half enforced in the language that renders it, which is the opposite of the
intended shape.

**Fix.** Add a small validator to `packages/chart-schema` (a compiled Ajv
standalone, or hand-written from the schema and pinned by a test that walks the
fixtures) and call it from `validatePrivateChartRecord`, so `looksLikeChart` can
go. If the answer is "not worth the bundle", say so in `CLAUDE.md` and amend the
ground rule to name the asymmetry, rather than leaving the reader to infer it.

`- [ ] M3-13 The client checks a chart against the schema, not a five-line shape guess | todo | tech-lead then frontend dev`

---

### 4. Nothing in CI checks the contract is in step

**What it is.** Six artefacts move together by hand: the schema, the TypeScript
types, the generated Pydantic models, the two validators, the two skills and the
chart model doc. `docs/contributing.md` has a checklist; CI has nothing. The
Pydantic models carry a generation timestamp in a comment and are regenerated by a
README command a person has to remember.

**How verified.** I did the check by hand in about five minutes: regenerated the
models and diffed them (identical), and ran a script comparing every schema
property, required list and enum against the TypeScript types (no drift). Both
checks are mechanical. `.github/workflows/ci.yml` runs typecheck, test, build,
ruff and pytest, and nothing else.

**Cost if left.** Right now the contract is genuinely in step and there is no bug
to report. But the only thing keeping it that way is that the same PR touched all
six each time (`cf1df55` for the tempo dots change, verified with `git log -1` per
file). The first time an agent edits the schema and forgets `datamodel-codegen`,
the two languages disagree and both suites still pass, because the Python tests
validate against the schema file and the models are only used to shape the request
body.

**Fix.** Two CI steps. A Python one that regenerates the models into a temp file
and fails on a diff. A TypeScript one that reads the schema and asserts the type
names, enum members and required fields match. Both are twenty lines and they
turn a rule people follow into a rule the build follows.

`- [ ] M3-14 CI fails when the schema, the TypeScript types and the Pydantic models drift apart | todo | tech-lead`

---

### 5. A slow Supabase turns a sign-in link into a blank page

**What it is.** `apps/web/src/main.tsx:20-41` awaits `completeLinkSignIn` before
`createRoot(...).render(<App />)`. That call dynamically imports the Supabase
client and awaits `auth.getSession()` (`supabaseBackend.ts:417-426`), which is a
network round trip with no timeout and no `Promise.race`. The `try/catch` catches
a rejection; it does not help with a hang. A browser will wait minutes on a stalled
connection.

**How verified.** Read the two functions. Only reached when the URL carries link
tokens (`hasLinkSignIn`), so a normal load is unaffected.

**Cost if left.** A first-time user clicking the link in their email while Supabase
is unreachable or paused (free tier, per M2-16) sees nothing at all. No app, no
message. That is the worst first impression the app can make, and it happens on
precisely the path a new account takes.

**Fix.** Render the app first, or race the completion against a two-second timeout
and let the account screen finish the job.

`- [ ] M3-15 A sign-in link renders the app even when the account service is slow | todo | frontend dev`

---

### 6. `settings.ts` is 1215 lines doing seven jobs

**What it is.** The three worst files by weight:

| file | lines | jobs |
| --- | --- | --- |
| `apps/web/src/settings.ts` | 1215 | seven stores, the migration, the event bus, the remote validators and the apply functions |
| `packages/engrave/src/engrave.ts` | 753 | measuring, system breaking, the x-map, and drawing |
| `apps/web/src/sync/controller.ts` | 679 | state machine, flush ordering, error reporting, handover, export/import bridge |

`settings.ts` holds: per-chart settings, global preferences, the device record,
the finder's answers, the home-screen hint, favourites, practice history, the
v1-to-v2 migration, `subscribeSettings`/`notifySettings`, the five
`validateRemote*` functions and the five `applyRemote*` functions. Around sixty
exports. The finder's answers and the home-screen hint are in there because the
device record is in there, which is an accident of where `readDevice` happened to
live, not a decision.

**How verified.** `wc -l` and a map of every top-level declaration with its line
number.

**Cost if left.** It is the file every feature touches, so it is the file every
agent has to read in full, and the one where two agents working the same day
collide. It is also where the duplication sits: `localFavouriteRecord`
(`settings.ts:722`) and `validateRemoteFavourite` (`settings.ts:761`) are the same
five checks written twice, and `chartFieldsOf` (`settings.ts:334`) and
`validateRemoteChartSettings` (`settings.ts:790`) are the same field rules in
lenient and strict form. Practice days got this right: `localPracticeDay`
(`settings.ts:1053`) calls `validateRemotePracticeDay`, one implementation, two
callers. That is the pattern the other four should follow.

**The split.** `settings/` as a folder, one file per store on the existing shape
(`chartSettings.ts`, `preferences.ts`, `device.ts`, `favourites.ts`,
`practice.ts`), plus `changes.ts` for the event bus, `migrate.ts` for the v1 move
and `storage.ts` for `safeStorage`/`readJson`/`writeJson` and the shared
predicates. `index.ts` re-exports so no caller changes in the same PR. Each store
file holds one validator used by both the local read and the remote apply, the way
practice days already do.

`- [ ] M3-16 Split settings.ts into one file per store, one validator per record | todo | frontend dev then tech-lead`

Two smaller shape notes, not worth their own stories yet:

- Seven components hand-roll the same `useEffect(() => subscribeSettings(...))`
  with their own filter on `change.kind` (`App.tsx:54`, `Library.tsx:35` and `:47`,
  `ChartScreen.tsx:91`, `ChartRow.tsx:14`, `PracticeScreen.tsx:13`,
  `MyCharts.ts:29`). `useRemoteSettings.ts` exists and one screen uses it. A new
  record type needs seven edits and a missed one just silently fails to re-render.
- `isRecord` is written three times (`settings.ts:300`, `sync/records.ts:13`,
  `sync/dataFile.ts:58`), and roughly forty exports have no importer outside their
  own file (`GUIDE_LEVEL_DEFAULT`, `isDay`, `COUNT_MODE_HELP`, `HAT_ROWS`,
  `TAP_MIN_TAPS`, most of `editor/grid.ts`'s types). Not dead code, but it means a
  module's `export` list no longer tells you its API.

---

### 7. Every layout claim is asserted against a fabricated layout

**What it is.** jsdom computes no layout and the tests never load `styles.css`
(imported only by `main.tsx`; grepped). So every measurement in the app is
either untested or tested against a mock. The finder's mis-tap test is the clearest
case: `Finder.test.tsx:69-76` spies on `Element.prototype.getBoundingClientRect`
and returns numbers keyed on class name, with `questionsTop = 127` and a questions
block "148px tall", both transcribed by hand from a browser at 390x844 and
recorded in the screen brief. The assertion that stands in for "the button is not
under your finger" is `expect(blocks.map((b) => b.tagName)).toEqual(["BUTTON", "SECTION", "BUTTON"])`
(`Finder.test.tsx:177-181`), with a comment saying as much.

The same shape applies elsewhere: `--target: 44px` in `styles.css:54`, the
editor's "cells never under 36px" (`GridPad.tsx`), `ChartView`'s
`ResizeObserver` measurement (`chart/ChartView.tsx:41-52`), `NotationHelp`'s
scroll affordance, and `Landing`'s width measurement. None of it is exercised.

**How verified.** Read the mock and the assertion; grepped for `styles.css`
imports; confirmed there is no Playwright, Puppeteer, Cypress or
`@vitest/browser` anywhere in the repo or in CI.

**Cost if left.** The tests pass forever while the app mis-taps. Change
`.finder__q-title` padding in CSS and the 148px assumption is wrong, the folded
questions land under the app bar, and 568 tests stay green. The structural test is
worth keeping (it catches a reordering) but it should be labelled as what it is
and paired with one real measurement.

**Fix.** One small browser-based suite, ten or fifteen checks, on the things that
are measurements rather than structure: tap targets at least 44px on the library
filter row, the finder footer and the editor pad; the editor's 36px cells at 390
wide; the chart surface scrolling rather than clipping at 320; the finder's fold
leaving the count heading on screen. Playwright against the built app in CI, kept
deliberately small so it stays fast and nobody is tempted to move unit tests into it.

`- [ ] M3-17 A small browser suite for the measurements jsdom cannot make | todo | frontend dev then tech-lead`

---

### 8. Two charts have a golden render; thirty-eight do not

**What it is.** There are 40 fixtures (37 catalogue, plus teacher-beats,
ghost-groove and the conventions sheet). Two of them reach
`toMatchSnapshot()`: `engrave.test.ts:61` and `:80`. Every fixture is checked
against the eight semantic rules (`rhythm.test.ts:70-77`) and, on the Python side,
against the schema (`test_validate.py:24-26`). Nothing engraves the other
thirty-eight. There is not even a smoke test that says every fixture engraves
without throwing at 320, 390 and 860 wide.

**How verified.** Counted fixtures and snapshot calls; read the fixtures walk in
both suites.

**Cost if left.** Both golden fixtures are 4/4, single and two voice, straight
subdivisions. The catalogue is where 12/8, sextuplets, hi-hat foot, simile bars
and repeat endings live, and those are exactly where the engraver's hard code is.
`M2-8` noted in passing that "the two golden snapshots (both 4/4) are unchanged"
after the dotted-tempo change, which is a way of saying the snapshots could not
have caught it. The named `describe` blocks do reach individual catalogue charts
(`3-twelve-eight-blues-shuffle`, `4-sextuplet-fill`, `5-gospel-fill-hihat-foot`),
so this is thin rather than absent, but it depends on someone having thought to
add a case.

**Fix.** A smoke test that engraves every fixture at three widths and asserts it
returns shapes without throwing, plus a third golden on the conventions sheet,
which is the fixture that carries every articulation and structure on one page and
is therefore the one worth pinning.

`- [ ] M3-18 Every fixture engraves at three widths, and the conventions sheet gets a golden render | todo | engraver dev`

---

### 9. The Supabase adapter is only ever tested against a hand-written fake of the client

**What it is.** `supabaseBackend.test.ts:10-47` mocks `@supabase/supabase-js` with
a small object whose `.gt()` and `.range()` record their arguments and whose
`.upsert()` always succeeds. The adapter's real job, mapping PostgREST replies to
`SyncError` kinds, is never exercised against a real reply. `kindOf`
(`supabaseBackend.ts:77-82`) is a guess about which statuses PostgREST returns for
a bad token, an RLS refusal, a check-constraint violation and a trigger exception.
Finding 2 above is a direct consequence.

**How verified.** Read the mock in full. The pgTAP suite tests the database and
knows nothing about the adapter; the fake backend tests the controller and knows
nothing about PostgREST.

**Cost if left.** Medium. The seam is well designed and the fake is genuinely
useful; what is missing is one test per error status against something that speaks
PostgREST. Every failure mode the app has (offline, expired token, RLS, the caps)
is decided by that mapping.

**Fix.** Either a handful of tests that feed the row-to-record and error-mapping
functions the exact reply shapes PostgREST returns (they are already exported), or
a path-filtered CI job that runs the adapter against `supabase start`, which is
already in the `supabase.yml` workflow.

`- [ ] M3-19 The adapter's error mapping is tested against real PostgREST replies | todo | frontend dev then tech-lead`

---

### 10. A chart of your own that fails validation disappears without a word

**What it is.** `localChart` (`apps/web/src/myCharts.ts:59-62`) runs every stored
entry through `validatePrivateChartRecord` and returns null on failure, so
`listMyCharts` simply omits it. The row stays in localStorage and stays in the
account, and `reconcileCharts` (`engine.ts:354`) will try to re-apply it from the
account, where it fails validation again. So nothing is destroyed. But the drummer
opens My charts and their chart is gone, with no message, no count and no way to
ask why.

**How verified.** Read the read path and the reconcile; confirmed the remote copy
is not deleted.

**Cost if left.** This is exactly the "chart fails validation after a schema
change" scenario. The eight rules and the shape check are both things a future PR
can tighten. The day one of them tightens, some number of hand-written charts stop
appearing and the only signal is silence. The push path already does this
properly: a chart the API refuses is dropped **and reported once** with the API's
own line (`controller.ts:350-352`). The read path should match.

**Fix.** Count what `listMyChartRecords` dropped and surface it as one line in My
charts ("One chart could not be read"), with the id in the console.

`- [ ] M3-20 A stored chart that no longer validates says so instead of vanishing | todo | frontend dev`

---

### 11. Python has a linter; TypeScript has none

**What it is.** `ci.yml` runs `ruff check` on the Python side and typecheck plus
test on the TypeScript side. There is no ESLint config anywhere in the repo
(checked for `.eslintrc*` and `eslint.config.*`). `tsconfig.base.json` is strict
and has `noUncheckedIndexedAccess`, which is good, but it does not catch unused
exports, unused imports, missing React hook dependencies, floating promises or
accidental `any` at a boundary.

**How verified.** Read `ci.yml` and both tsconfigs; searched for config files.

**Cost if left.** Low individually, cumulative over a fast fortnight. It is why
finding 6's forty importerless exports went unnoticed, and why the React effect
dependency arrays (there are a lot of them now, in the transport, the finder and
the editor) have nothing checking them. Given that most of this code is written by
agents, a linter is a cheap second reader.

**Fix.** ESLint with `typescript-eslint` recommended, `react-hooks`, and
`no-floating-promises`. Expect a first pass of fixes; timebox it.

`- [ ] M3-21 ESLint on the TypeScript side, with the React hooks rules | todo | tech-lead`

---

## The seams, one by one

The four ground rules, checked by reading rather than by trusting the tests.

**Playback never imports sync. True, and honestly true.** Every import under
`apps/web/src/playback/` is either a sibling, `@barline/chart-schema`,
`barline-engrave` or `react`. Nothing reaches out. The practice recorder that
bridges the two lives in `screens/usePracticeRecorder.ts`, on the React side of the
line, watching a published counter. One caveat on the guard rather than the rule:
`boundary.test.ts` greps file contents for the literal string `"sync/"`, so an
import written `from "../sync"` would pass. There is no `sync/index.ts` today, so
nothing can be written that way, which is luck rather than design. Worth changing
the grep to match `../sync` with or without the slash.

**The Supabase client lives in one adapter. True.** Only
`sync/supabaseBackend.ts` imports `@supabase/supabase-js` outside tests, it does so
lazily inside `client()`, and a device with no stored session answers "signed out"
by reading one localStorage key without loading the library at all
(`hasStoredSession`, `supabaseBackend.ts:23-29`). This is the best-kept seam in the
repo.

**Remote data is validated on arrival with the same code as localStorage.
Technically kept, morally strained.** Practice days are exemplary: one function,
both callers. Preferences and last chart are single-implementation too. Favourites
and chart settings are not: `localFavouriteRecord` and `validateRemoteFavourite`
are the same five checks written twice, and `chartFieldsOf` and
`validateRemoteChartSettings` are the same field rules in two moods. The rule's
intent, one place to change when a field changes, is broken for two of the five
record types. See finding 6. And for private charts, "the same code" is
`looksLikeChart`, which is not the schema. See finding 3.

**Every synced record carries `updatedAt`. True.** All five record types and
`PrivateChartRecord` (`sync/backend.ts:86`) carry it, every validator requires it
as a non-negative finite number, and the tie-break rules are written down and
tested. The stamp-only-on-content-change discipline (`saveSettings`,
`saveMyChart`) is applied consistently and is what stops a remote apply echoing
back as a local push.

**Two more that are fine and worth saying so.** Import my data genuinely reuses
the pull's validators and apply functions rather than a parallel path
(`sync/dataFile.ts:107-130`). And the service role key really is confined to
`services/api/barline_api/storage.py`, sent as a header, never logged, with the
env examples carrying placeholders only; a scan for JWT-shaped and key-shaped
strings across the repo found nothing.

---

## The contract, right now

In step. Verified three ways, all repeatable:

1. **Pydantic models.** Regenerated with the README's `datamodel-codegen`
   invocation and diffed against `services/api/barline_api/chart/models.py`
   ignoring the timestamp comment: identical.
2. **TypeScript types.** A script comparing the schema's `$defs` and root
   properties to `packages/chart-schema/src/index.ts`: every property name, every
   required list, and the `drum`, `duration`, articulation and notehead enums all
   match. No drift.
3. **The rest.** `git log -1` per artefact shows the schema, the TS types, the
   models, the chart model doc and both skills all last moved in `cf1df55`, the
   dotted-tempo change, in one commit. The two validators last moved separately,
   which is correct: they encode the eight semantic rules, not the schema.

The two semantic validators were read side by side and implement the same eight
rules with the same outcomes; only the rule 4 message text differs
(`open on hihat` versus `cymbal articulation on hihat`), which is harmless because
the API returns rule numbers and bar indexes, not prose. The drum key is the one
thing written twice: `KEY` in `packages/engrave/src/rhythm.ts:10-31` and `KEY` in
`services/api/barline_api/chart/validate.py:47-49`. They agree today (20 ids each,
matching the schema enum) and nothing checks that they still will. Low risk,
mentioned so it is not a surprise later.

What is *not* in step is the enforcement, not the content: see findings 3 and 4.

---

## Operational risk: which bad days the app survives

| bad day | survives? | how I know |
| --- | --- | --- |
| Supabase not configured at all (no `VITE_` values) | yes | `supabaseEnv()` returns null, the account layer is absent, everything local works. Signed out is the complete product and it is real. |
| Supabase unreachable mid-session | yes | No answer means no status, `kindOf` returns `offline`, `wait_offline` keeps the queue and retries on backoff and on the `online` event. |
| Supabase unreachable while a sign-in link is being opened | **no** | Blank page until the browser gives up. Finding 5. |
| API down or 5xx | **partly** | Chart sync stops, correctly. It also stops all other sync, incorrectly. Finding 1. |
| API not configured | yes | Both chart endpoints answer 503, `/health` and `/charts/validate` keep working, and the client turns chart sync off when `VITE_BARLINE_API_URL` is absent. |
| Corrupt or truncated JSON in a localStorage key | yes | `readJson` (`settings.ts:277-287`) catches and returns `{}`; every store validates entry by entry and drops the bad ones; writes are wrapped so a quota error means settings do not persist rather than the app dying. |
| A chart that stops validating after a rule change | **partly** | Nothing is destroyed and the account copy survives, but the chart silently disappears from the library. Finding 10. |
| A migration applied out of order | yes, loudly | 0003 does `alter table public.last_chart` and `public.practice_days`, both created in 0002, with no `if exists`. Applying 0003 first errors and stops. It fails safe rather than half-applying. What is missing is a check that the *deployed* database is at the migration the code expects; today that is a person following `docs/accounts-setup.md`. |
| An account hitting a row cap | **no** | The trigger's `P0001` becomes a 400, which never drops, which blocks the queue forever. Finding 2. |
| A pull that would be truncated | yes | `PULL_LIMIT` is asked for explicitly, `truncated` is set, and the controller refuses the snapshot rather than applying a part of it and reports "the account holds more rows than one pull returns; nothing was applied" (`controller.ts:491`). This is the right behaviour and it is rare to see it written down. |

One thing worth watching that is not yet a problem:
`practice_days_day_range check (day between date '2020-01-01' and current_date + 1)`
(`0003_limits.sql:32`) is a check constraint over a moving value. It is legal in
Postgres and it works, but it means the same row is valid today and could be
refused on a restore into a database whose clock disagrees, and it is one of the
two ways to trigger finding 2. Worth a comment in the migration at least.

`- [ ] M3-22 A startup check that the deployed database is at the migration the code expects | todo | backend dev`

---

## Scope for the next security review

Do not start cold. PR #13 (`d8da79b`) covered the link binding, the response
headers, the row limits, the cooldowns and sign-out-and-clear. Thirty-four commits
have landed since. What widened:

1. **A second public origin with a service role key.** `api.barline.io` did not
   exist at PR #13. It now holds `SUPABASE_SERVICE_ROLE_KEY`, which bypasses RLS
   entirely, and is the only writer of the `charts` table. The review should cover
   `barline_api/auth.py` (JWKS fetch, caching, rotation, issuer, audience,
   expiry, the HS256 fallback), `barline_api/storage.py` (the key is header-only
   and never logged, the 10s timeout, the update-filtered-by-owner-then-insert
   pattern that avoids upsert takeover), and `barline_api/charts.py`'s
   `check_body`.

2. **`POST /charts/validate` is unauthenticated, unmetered and unbounded.**
   `main.py:65-69` takes a `dict[str, Any]` of any size, runs a full Draft 2020-12
   validation and returns *every* error via `iter_errors`. There is no request
   size limit, no rate limit and no auth. That is small-request-large-response
   amplification on paid serverless compute, reachable by anyone. `PUT /charts/{id}`
   is authenticated but has the same unbounded-body shape: the 64 KB limit is a
   database check that runs *after* validation. Both deserve a body size cap
   before parsing and a bound on the issue list.

3. **The Supabase client is on the implicit flow.**
   `supabaseBackend.ts:174` sets `flowType: "implicit"`, which puts access and
   refresh tokens in the URL fragment. Today that is mitigated by
   `main.tsx` stripping the hash before the router runs, by
   `readPendingSignIn` refusing a link this device did not ask for, and by
   `Referrer-Policy: strict-origin-when-cross-origin`. **Google sign-in (M2-32) is
   where this matters.** An OAuth redirect from an external provider will not go
   through `readPendingSignIn`, and implicit-flow tokens in a fragment coming back
   from a third party is exactly the shape PKCE exists to fix. Decide on
   `flowType: "pkce"` *before* the provider is enabled, not after, because the
   change touches the link path too.

4. **User-generated content became renderable.** My charts (M3-3) and the editor
   (M3-4) mean the app now renders documents a user wrote, through the engraver
   into SVG. React escapes, and `svg.ts:5` has an escaper for the CLI path, so
   there is no injection I can see. What is unchecked is resource exhaustion: no
   bound on bar count or event count anywhere in the client, and `engrave` is
   synchronous on the main thread. A 64 KB chart is a lot of bars.

5. **A new untrusted input path.** Import my data reads a user-chosen file and
   runs it through the validators. No file size limit that I found. Worth one look.

6. **The public surface grew.** `robots.txt`, a sitemap, structured data, an Open
   Graph preview image and the landing page all arrived in `3c88da3` and
   `b7a1112`. Low risk, but they are new bytes served under the CSP and the CSP
   itself gained `https://api.barline.io` in `connect-src` and keeps
   `style-src 'unsafe-inline'` (`apps/web/vercel.json`). The inline style
   allowance is worth a sentence explaining why it is still needed.

Not in scope, because they were checked and are fine: the RLS pattern on all six
tables, `delete_my_account()` (security definer with `search_path = ''` and an
`auth.uid()` check), the `enforce_row_caps` trigger's dynamic SQL (`%I` on
developer-supplied trigger args, `%L` on values), and the absence of any secret in
the repository.

`- [ ] M3-23 Security review, second pass: the API origin, the validate endpoint, and PKCE before Google sign in | todo | tech-lead then owner, before M2-32`

---

## Two notes for whoever keeps the standing docs

Both are things this review had to work out from the code, and both would save the
next reader the same hour:

- `CLAUDE.md`'s "both validators" is read as "both check the chart". It means
  "both check the eight semantic rules"; only the Python side checks the schema.
  Either close the gap (finding 3) or write the asymmetry down.
- `docs/architecture.md` describes what happens when the API is *absent*. It
  should also describe what happens when the API is *present and failing*, which
  today is more than anyone intended (finding 1).
