# 2.0 Paper to phone, sliced

Milestone brief, written 11 September 2026 by the product-owner agent from the
owner's instruction of the same day. The release is named in `docs/releases.md`;
this file is the order of work. Every story is a slice of one existing backlog
id (M3-7, M3-121, M3-52, M3-53, M3-9 or M3-22) and is sized for one agent in one
session. Ids below are the parent id with a slice number.

## Goal

A teacher photographs the paper sheet they already wrote and it opens as a chart
a student can loop and play, and writing is what Bar Line charges for. Photo
import is on for one account while it is tested, the owner's, by an allow list
the API reads from its own environment. Reading stays free for everyone.

## Done condition

2.0 is done when you can photograph a paper drum sheet with your phone and it
opens as a chart you can correct, name, loop and send.

One sentence, and the person it is on for can check it. The public page does not
carry the photo until the owner ends the testing period, so until then the page
keeps its two lines and the sentence is checked on the owner's phone with the
teacher's sheets. The story that makes it true is M3-121.5. When that merges,
2.0.0 is cut, on the owner's instruction; the stories before it sit under
Unreleased and the stories after it ship as 2.0.x.

## Stories in order

| Order | Story | Slice of | Owner | Ships as |
|---|---|---|---|---|
| 1 | M3-7.1 The reader, with a meter on every call | M3-7 | backend dev | Unreleased |
| 2 | M3-7.2 The benchmark script for the teacher's sheets | M3-7 | backend dev, run by the owner | Unreleased |
| 3 | M3-7.3 Go or no go, in the spike doc | M3-7 | drum-coach proposes, the owner rules | decision |
| 4 | M3-121.1 The allow list, held like the service role key | M3-121 | backend dev | Unreleased |
| 5 | M3-121.2 `POST /photo/chart` | M3-121 | backend dev | Unreleased |
| 6 | M3-121.3 A free account learns nothing | M3-121 | frontend dev | Unreleased |
| 7 | M3-121.4 The camera to a draft in the editor | M3-121 | frontend dev, notation-expert on the mark | 2.0.0 |
| 8 | M3-121.5 The draft opens on its first uncertain bar and nothing is kept until Save | M3-121 | frontend dev | 2.0.0, the cut |
| 9 | M3-121.6 The daily tally | M3-121 | backend dev | 2.0.x |
| 10 | M3-121.7 The testing record | M3-121 | the owner, then drum-coach | record, not code |
| 11 | M3-52.1 The entitlements table | M3-52 | backend dev | 2.0.x |
| 12 | M3-52.2 The API reads the flag, the client shows it only when set | M3-52 | backend dev, then frontend dev | 2.0.x |
| 13 | M3-52.3 The free number, and the enforcement that waits on it | M3-52 | the owner | decision |
| 14 | M3-53.1 The payment provider | M3-53 | the owner | decision |
| 15 | M3-53.2 The privacy card sentence | M3-53 | product-owner, the owner accepts, frontend dev | 2.0.x |
| 16 | M3-53.3 The webhook sets the flag | M3-53 | backend dev | 2.0.x |
| 17 | M3-53.4 Checkout and manage, the last story | M3-53 | frontend dev with backend dev | 2.0.x |
| 18 | M3-9.1 Derived tags on save | M3-9 | frontend dev | 2.0.x |
| 19 | M3-9.2 Two questions on the chart screen | M3-9 | frontend dev, drum-coach on the copy | 2.0.x |
| 20 | M3-22.1 One offer to sign in, once | M3-22 | frontend dev | 2.0.x |

M3-9 and M3-22 depend on nothing above them. They are last because the owner
ordered the release that way, and either can be built while a decision (3, 13
or 14) is waited on rather than idling.

## What done looks like

- After story 8: the owner opens the library on a phone, taps Photo a sheet,
  photographs one of the teacher's sheets, and the editor opens on the first bar
  the reader was unsure of, with the sheet's bars in the grid and the rights
  marked imported. Save keeps it; Back keeps nothing. Every other account sees
  the library exactly as 1.1.18 shows it. Cut 2.0.0.
- After story 12: a flagged account is marked paid in one table only the API
  writes, the API can read it, and the account screen shows one line for a paid
  account and nothing new for a free one. No number of charts is enforced.
- After story 17: a signed-in drummer can pay on the provider's hosted page, the
  webhook flips the flag, the account screen says so and offers Manage, and the
  privacy card named the provider's cookies before any of it went live.
- After story 20: a chart you wrote or photographed answers the Mine filter,
  the kind chips and a genre search without a tagging chore, and a signed-out
  drummer who has just kept something is offered a sign-in once, and never again
  after Not now.

## Known risks

- The go line is measured on sheets that are not in the repo, so the benchmark
  is only as good as the owner's answer charts. Story 2 makes the owner type
  each sheet in the editor first, which is both the answer and the baseline.
- A photo is bigger than the 64 KB the body middleware allows. Story 5 gives the
  photo route its own cap and keeps every other route at 64 KB; a mistake there
  widens the validate endpoint too, so the limits test covers both.
- The editor's subset is narrower than the engraver's. Story 5 constrains the
  reader to the editor's rows, meters, marks and resolutions, and story 8 builds
  the chart with the editor's own rule and checks it with `gridFromChart` before
  the editor opens, so a refusal shows a plain reason and keeps nothing.
- Under-the-hood stories 1 to 6 change nothing a drummer can see, and the
  release record wants a line per merged change. See open decision 5.
- Taking money brings the provider's security surface. Story 16 verifies every
  webhook by signature and sets the owner from the session the API created, never
  from the body, and the tech-lead reviews 16 and 17 before merge.

## Open decisions, each with a decider

1. The go line's numbers. The spike doc says most bars right and the wrong ones
   flagged. Proposed: at least ten sheets; at least four bars in five exact by
   drum line; at least four in five of the wrong bars flagged uncertain; and on
   three sheets, confirming the draft is faster than the owner's typed time.
   The drum-coach proposes, the owner rules, before story 3.
2. The model the reader calls. The build pins the current Opus model and its
   published prices in `reader.py`; the owner confirms the provider does not
   retain images sent to it, and that the price table is the one billed. The
   owner, at the merge of story 1, which is the owner's to make.
3. How an uncertain bar is marked in the editor's preview. RULED by the
   notation-expert on 11 September 2026: a flat cool band behind the whole
   bar, the teacher's highlighter, drawn under everything else so the open
   bar's dashed box sits on top of it, with a stripe and a To check tag in
   the grid's list and the count in one line. Built in story 8.
4. The free number of charts a free account may write. The owner, after a month
   of watching real writing. Story 13 holds the enforcement until then.
5. What the release record says for a change only one account can see.
   Answered by the owner's instruction of 11 September: work sits under
   Unreleased in plain words until the done condition is true, and is cut
   with 2.0.0. The roadmap page keeps the photo off until testing ends.
6. The payment provider. The owner, before story 16. Whatever is picked must
   offer a hosted checkout page (no card data touches Bar Line), a signed
   webhook, a portal to cancel, and tax handling.
7. When the testing period ends and the allow list becomes the paid accounts.
   The owner, after story 10's record.

## The stories

### M3-7.1 The reader, with a meter on every call

As a teacher, I want the API to be able to read a photo of a drum sheet into
the editor's grid so that the sheet I already wrote is not retyped.

Built 11 September 2026 as the tech lead's review shaped it
(`docs/photo-import-design.md`): the reader answers the editor's grid, not a
chart, and the phone builds the chart with the editor's own note-value rule.

- [x] `services/api/barline_api/photo/reader.py`: `read_sheet(image, mediaType, call, cap) -> Reading`, where a Reading is the grid (per bar the struck slots per row, the marks, the label, the repeats), the sheet's heading and tempo, the bar indexes the model was unsure of, and the cost with both token counts. Not routed on its own.
- [x] The prompt asks for the grid inside the editor's subset: 4/4, 3/4, 2/4, 6/8 or 12/8, one or two voices, the editor's rows, eighths or sixteenths, the marks the editor has, sticking, repeat barlines with a count. It asks the model to name any notation it saw that the format cannot hold, from an enum, rather than guess, and to read each bar on its own (the coach's ruling).
- [x] No duration is asked for or computed on the API: positions are slots, exact by construction, and the phone derives durations with `chartFromGrid`. No float touches musical time.
- [x] `max_tokens` is set on the request, and the cost in cents is computed from the reply's usage at prices pinned beside the model id; a test holds the worst case under the default cap. Corrected 12 September 2026: the model thinks by default and spends that thinking from the same ceiling as the answer, and 3000 did not hold a busy full-length sheet even with no thinking, so the ceiling is 8000, the effort is stated (`BARLINE_PHOTO_EFFORT`, default medium) and a test holds the longest sheet the reader accepts under half the ceiling.
- [x] The model key is `BARLINE_PHOTO_MODEL_KEY`, read like the service role key, passed to the SDK explicitly, never logged, never in a response (`test_photo.py`).
- [x] The model call is injectable; tests run against a fake that answers the teacher-beats grid and every broken answer, and prove a broken answer is a refusal, not an exception.
- [x] The phone writes `rights: { source: "imported", status: "private" }` and `x.import: { source: "photo", uncertainBars: [...] }` into the chart it builds (story 8). No schema change; `importedFrom` stays unset.

### M3-7.2 The benchmark script for the teacher's sheets

As a teacher, I want the reader measured on sheets like mine before I am handed
it so that a wrong bar is the exception and is flagged when it happens.

- [x] `services/api/scripts/photo_benchmark.py <folder>` reads `<name>.jpg` (or `.png`) and `<name>.chart.json` pairs from a folder outside the repo (`benchmarks/` is in `.gitignore`), calls the reader on each and scores the grid against the chart by drum line per bar, as the spike table does, with the hi-hat and snare lines counted on their own.
- [x] The answer charts are the owner's own typed versions of each sheet, exported with Download my data, and the script reads the typing time per sheet from an optional `typed.json`.
- [x] Output is one table: sheet, bars, bars exact, wrong bars, wrong bars flagged, bars flagged, hat and snare lines exact, cost in cents, seconds to read, typed seconds. No image, no name and no address appears in the output.
- [x] A unit test runs the scorer on the teacher-beats fixture against readings made by hand, so the scorer is tested even though the sheets are not in the repo.
- [ ] `docs/photo-import-spike.md` gains a Second reading section with the table pasted in by the owner and the date.

### M3-7.3 Go or no go, in the spike doc

A decision, not code. The drum-coach proposes the go line (open decision 1),
the owner runs story 2 on ten or more of the teacher's sheets and rules go or
no go in `docs/photo-import-spike.md`. Go: story 4 starts. No go: the photo
stories wait, 2.0 continues with M3-52 and M3-53, and the release's done
condition is re-read by the product-owner with the owner.

- [ ] The spike doc names the go line, the measured numbers, the ruling and its date.
- [ ] `docs/backlog.md` M3-7 closes with a dated line in the changelog.

### M3-121.1 The allow list, held like the service role key

As a teacher, I want photo import switched on for one account while it is
tested so that nobody is handed a reader that has not earned it.

- [x] `BARLINE_PHOTO_ALLOWED_USERS`: comma-separated auth user ids (uuids, never addresses), read in `settings.py` into `photo_allowed_users: frozenset[str]`; an id that is not a uuid is dropped.
- [x] `Settings.photo_configured` is true only with the model key and a non-empty list. `describe()` says "photo import on for N accounts" or off, and never an id (`test_settings.py`).
- [x] `require_photo_user` in `auth.py` depends on `require_user` and answers 404 with the same body FastAPI gives an unknown route for a signed-in user off the list (`test_photo.py`). No token is still 401, as everywhere; what is kept is the id, not the route's existence.
- [x] No fixture, test, doc, commit or PR names the owner's id or address; tests use the `USER_A` style ids `test_charts.py` already uses.

### M3-121.2 `POST /photo/chart`

As a teacher, I want to send one photo and get back a grid the app accepts,
or a plain reason why not, so that the reader never hands me half a sheet.

- [x] Route in `barline_api/photo/route.py`: a JSON body with the photo as base64 and its type, JPEG or PNG, behind `require_photo_user`. `user_id` comes from the verified token; the body carries no owner and no id. Both photo routes stay off the OpenAPI listing.
- [x] `BodySizeLimitMiddleware` takes a per-path cap: `/photo/chart` at 4 MB, every other path at the 64 KB it has now; `test_limits.py` proves both, and that a 4 MB photo is 413 before it is read.
- [x] Per-call cost cap: the image header is read without a decoder and refused over 8000 pixels a side, `max_tokens` is set on the model call, the SDK retries nothing, and a reading whose computed cost is over `BARLINE_PHOTO_MAX_COST_CENTS` is answered 422 with "That sheet cost more to read than the cap allows" and not shown. The worst case is under the default cap by a test.
- [x] Refusal reasons, each 422 with one plain sentence from the coach's list and never the model's raw text: not a photo; not a drum sheet; tab or a grid; too dark or cut off; notation the app cannot hold (the meter and the drum substituted from bounded values); the reader not sure enough; the reader could not finish.
- [x] The phone runs both validators and the editor's subset check on the chart it builds before it is shown (story 8).
- [x] The photo is not stored: it lives in the request and the model call only, is never written to disk, a bucket or a log, a body the parser refuses is answered without echoing it, and a failing call logs the status and the byte count and nothing else (`test_photo.py` inspects the log capture).
- [x] The model call has a deadline under the function's own, and a timeout is a JSON 504 with a plain line. Ten readings in ten minutes per account, per copy of the function, until the daily tally.

### M3-121.3 A free account learns nothing

As a learner on a free account, I want the app I use to be exactly the app I
had yesterday so that a feature one person is testing is not a promise made to
me.

- [x] `SyncBackend` gains `photoAccess(token): Promise<boolean>` (a `GET /photo/access` that answers 200 for an allowed user and the unknown-route 404 for anyone else) and `readPhoto(image, mediaType, token): Promise<PhotoReading>`, the grid reply in `docs/photo-import-design.md`. The fake backend implements both; `supabaseBackend.ts` calls the API the way `pushChart` does.
- [x] `useAccount` holds `photoImport: boolean` in memory only, set from `photoAccess` after sign-in and cleared on sign-out. Never in localStorage, never in the data file.
- [x] The photo screen module is loaded lazily, the way `supabaseBackend.ts` is, and `boundary.test.ts` proves nothing under `playback/` imports it.
- [x] Signed out, on a build without the API, or signed in and not allowed: the library, the menu, the account screen and the roadmap page render no photo control and no word about it (`Library.test.tsx`, which asserts no control and no word of it anywhere on the page).
- [x] No error line anywhere names the feature to an account that does not have it.

### M3-121.4 The camera to a draft in the editor

As a teacher, I want to photograph a sheet with my phone and see it as a chart
so that I can correct it instead of typing it.

- [x] A Photo a sheet control rendered only when `photoImport` is true, opening one `<input type="file" accept="image/*">` whose `capture` is set for Take a photo and cleared for Choose a photo. Settled on the owner's phone on 12 September, after both defaults failed in turn: with `capture` the phone went straight to the camera and never offered the library, and without it Android went straight to Google Photos and never offered the camera. The attribute is a demand rather than a preference, so the choice is made in the app and the phone is told plainly. The camera row is rendered only where a coarse pointer says there is one worth offering, since a laptop ignores the attribute and would show two rows that did the same thing. Moved 12 September on the owner's call after seeing it on a phone: beside New chart in the filter block it made three controls in a row and squeezed the search field to a word and a half, so New chart asks which way instead, on that account only. Everyone else keeps one tap to a blank chart and no word of it.
- [x] The image is scaled on the device to a longest edge of 1600 pixels and encoded as JPEG before upload, so it is under the route's cap on any phone (`photo/resize.test.ts` with a canvas fake).
- [x] One waiting line while the API reads, then either the editor or the API's plain reason, shown where New chart's two lines show. Nothing else on the screen changes.
- [x] The uncertain bars are marked in the editor's preview the way the notation-expert rules (open decision 3), and the mark is drawn from `x.import.uncertainBars`, never from a float.
- [x] A fixture `packages/chart-schema/fixtures/photo-draft.chart.json` carries `x.import` and `rights.source: "imported"`, passes both validators (`test_bundle.py` and the TS fixture suite) and renders at three widths.

### M3-121.5 The draft opens on its first uncertain bar and nothing is kept until Save

As a teacher, I want the draft opened at the first bar the reader doubted, and
nothing saved until I say so, so that a wrong beat 5 never reaches a student.

- [x] The grid becomes a chart through the editor's own `chartFromGrid`, is checked with `validatePrivateChartRecord` (the same code that checks localStorage), `gridFromChart` and then `POST /charts/validate` for the Python validator; a refusal from any shows the editor's own `EDITOR_REFUSAL` line and keeps nothing (`EditorScreen.test.tsx`).
- [x] The draft is held in memory the way `takeCopied` holds a copy, with a fresh id from `newChartId`, the sheet's heading as its title or the auto title so the naming ask fires, `rightsSource: "imported"`. Not in `barline.charts.v1` until Save.
- [x] The editor opens with `openBar` at the first uncertain bar, or bar 1 when there is none.
- [x] Save writes through `saveMyChart` and then the ordinary chart sync; Back or a reload before Save leaves My charts as it was (`myCharts.test.ts`, `EditorScreen.test.tsx`).
- [x] A kept photo chart shows Send, since it is one of yours, and can never be published (the 0004 constraint already holds).
- [ ] This story makes the done condition true. It carries the 2.0.0 cut: the Unreleased lines move under 2.0.0 and `apps/web/package.json` says 2.0.0. HELD on the owner's instruction that the cut waits until the done condition is true rather than buildable: the owner sets `BARLINE_PHOTO_MODEL_KEY` and `BARLINE_PHOTO_ALLOWED_USERS` on the API project, settles open decision 2, and photographs one sheet. The cut is then one commit.

### M3-121.6 The daily tally

As the owner, I want a cap per account per day on the API side so that a
widened allow list cannot run up a bill.

Built 12 September 2026.

- [x] Migration 0006 `photo_calls (id uuid, user_id, called_at, cost_cents)`, API-only: RLS enabled and forced, revoke from public, anon and authenticated, the four verbs to `service_role` with policies naming it. The schema guard learned a list of API-only tables and the verbs each allows `authenticated`, rather than a third named case, and CLAUDE.md's sentence was widened to match; `photo_calls` is the first with no client grant at all. Its own pgTAP suite is `0006_photo_calls.test.sql`.
- [x] The route counts the account's calls and cost in the last 24 hours before calling the model and answers 429 with "That is enough sheets for today" over `BARLINE_PHOTO_DAILY_CALLS` (40) or `BARLINE_PHOTO_DAILY_CENTS` (200) (`test_photo.py` against a fake PostgREST that the real `PhotoTally` drives).
- [x] The row is written after the model answers, refusals included, so a refused sheet still counts. `Refused` carries what the model was paid, or nothing when it was never called, so a sheet refused before the call is not on the bill.
- [x] A tally that cannot be read refuses the sheet rather than guessing: not knowing what has been spent is not the same as nothing having been. One that cannot be written is logged with its status and SQLSTATE, since the model has already been paid and refusing then would waste the sheet as well as the money.
- [x] A reading that times out is charged at the worst case, because the model generated and billed for an answer the wait gave up on, and nothing else would stop a sheet that times out every time from being asked for all day. A model that answered with a bad status, or could not be reached at all, is not charged for. Anything the reader did not anticipate after the model has answered leaves as a refusal carrying the cost rather than an exception carrying nothing.
- [x] The reader's read timeout came down from 45 seconds to 40 and its write from 7 to 5, to leave the tally its share of the function's 60; the budget test reads `maxDuration` from `vercel.json` rather than carrying the number twice. The budget table and what sits outside it, including that 40 seconds is a guess until the benchmark measures a dense sheet, are in `docs/photo-import-design.md`.
- [x] The PostgREST client moved to `barline_api/postgrest.py` now that a second caller exists, as the tech lead asked at the entitlements review.
- [x] The tally is deleted with the account by the existing `delete_my_account` cascade.

### M3-121.7 The testing record

Not code. The owner uses the reader on real sheets for the testing period and
writes what happened in `docs/photo-import-spike.md`: sheets read, bars
corrected, refusals and their reasons, cost. The drum-coach then reads three of
the kept charts against the reference render and says whether a student could
read them. The record is what open decision 7 is made on.

- [ ] The spike doc has a Testing period section with the numbers, no names and no images.
- [ ] The coach's verdict is in the same section, dated.

### M3-52.1 The entitlements table

As the owner, I want one flag on an account that says it pays to write so that
the free and paid split has somewhere to live before any number is enforced.

- [ ] Migration 0007 `entitlements (user_id uuid primary key references auth.users on delete cascade, paid boolean not null default false, source text check in ('manual', 'checkout'), updated_at, synced_at)`, one row per account, no count column and no cap.
- [ ] RLS per CLAUDE.md for a table only the API writes: enabled and forced, revoke from public, anon and authenticated, `authenticated` granted select only with an own-row policy, insert and update to `service_role` with policies naming it. The schema guard learns the pattern (`0001_schema_guard.test.sql`) and `0007_entitlements.test.sql` proves own-row select, no client write, nothing for anon.
- [ ] `docs/accounts-setup.md` shows the one SQL statement that flags an account by hand for testing, with a placeholder id.

### M3-52.2 The API reads the flag, the client shows it only when set

As a teacher who pays, I want the app to know it so that what I paid for is
what I get, and as a free account I want nothing to change until there is
something to buy.

- [ ] `barline_api/entitlements.py`: `is_paid(user_id) -> bool` through PostgREST with the service role key, and `GET /account/entitlement` behind `require_user` answering `{ paid }` for the token's user only (`test_entitlements.py` with the fake Supabase).
- [ ] `PUT /charts/{id}` does not read the flag and enforces no number; the 200-row cap stays what it is.
- [ ] `SyncBackend.entitlement(token)` in the adapter and the fake; `useAccount` holds `paid: boolean`, pulled at sign-in and on Sync now. `SyncSnapshot` is unchanged.
- [ ] The account screen's signed-in card shows one line, "Writing is included in your account", only when `paid` is true. A free account's screen is byte for byte what it was (`Account.test.tsx`).
- [ ] The words pricing, price, free, billing and subscription stay off the roadmap page (its existing test).

### M3-52.3 The free number, and the enforcement that waits on it

A decision, not code. How many charts a free account may write is the owner's,
after a month of watching real writing (pricing note, section 6). The
enforcement story is written here so it is not rediscovered, and it is not
scheduled until the number exists: `saveMyChart` answers `full` at the free
number for an unpaid account with a line that names it, the API answers 409
the same way, and a paid account keeps the 200-row cap. Photo import is outside
the early access grandfather clause (D3) and stays on the allow list until open
decision 7.

- [ ] The number is written in `docs/pricing-and-the-free-tier.md` with the date.

### M3-53.1 The payment provider

A decision, not code, the owner's (open decision 6). Written down in
`docs/briefs/M3-53.md` with the reason, so it is not relitigated.

- [ ] The brief names the provider and the four things it had to offer.

### M3-53.2 The privacy card sentence

As a learner, I want the privacy promise to say what a checkout does before one
exists so that the promise changes in public first, as D5 says.

- [ ] One sentence on the account screen's privacy card, the landing footer and the menu foot, added by the product-owner and accepted by the owner: the provider's checkout page sets its own cookies when you pay, and Bar Line sees nothing about your card.
- [ ] `Account.test.tsx`, `Landing.test.tsx` and `AppBar.test.tsx` assert the sentence; the roadmap page is untouched.
- [ ] Merges before story 16, and its Unreleased line says the promise changed and why.

### M3-53.3 The webhook sets the flag

As a teacher who has just paid, I want my account marked paid by the provider's
own message so that no button in the app can set the flag by itself.

- [ ] `POST /billing/webhook`: the signature is checked against `BARLINE_BILLING_WEBHOOK_SECRET` before the body is parsed; a bad signature is 400 with no detail. The secret is read like the service role key and appears in no log or reply.
- [ ] The user is the `client_reference_id` the API put on the checkout session in story 17, never a field the body chooses; an event for an unknown reference is acknowledged and ignored.
- [ ] Idempotent by event id: the same event twice writes the row once (`test_billing.py` with signed fake payloads).
- [ ] A subscription that ends flips `paid` to false by the same path.
- [ ] The tech-lead reviews before merge.

### M3-53.4 Checkout and manage, the last story

As a teacher, I want to pay for writing on the provider's page and manage it
from my account screen so that nothing about my card ever reaches Bar Line.

- [ ] `POST /billing/checkout` and `POST /billing/portal` behind `require_user` create a session for the token's user with the API's own reference and answer the URL; the provider key is `BARLINE_BILLING_KEY`, held like the service role key (`test_billing.py` with a fake provider transport).
- [ ] The account screen shows Subscribe when `paid` is false and Manage when true, both opening the provider's page in the same tab, with one line under each. Signed out and on a build without the API, neither appears (`Account.test.tsx` with the fake backend).
- [ ] The rest of the app does not change: no paywall, no count, no line in the editor. What is paid for is decided by story 13.
- [ ] The privacy sentence from story 15 is live before this merges.
- [ ] The tech-lead reviews before merge.

### M3-9.1 Derived tags on save

As a teacher, I want the chart I wrote or photographed to answer the library's
filters so that it is found the way a catalogue chart is.

- [ ] On save, `chartFromGrid` writes `tags.subdivision` and `tags.limbs`, computed from the document with the same rules the catalogue uses, both enums the schema already carries. No format change and no migration.
- [ ] Round trip keeps them; a chart that arrived by link or photo gains them on its first save (`grid.test.ts` against `teacher-beats.chart.json` and a pad chart from the catalogue).
- [ ] Your own charts answer the Mine filter with the subdivision chips and appear under Pad only, hands (`Library.test.tsx`).

### M3-9.2 Two questions on the chart screen

As a teacher, I want to say what a chart is and what music it is for in two
taps so that it turns up in the right place without a form.

- [ ] On the chart screen of one of your own charts, one sheet, both optional: What is this (Groove, Fill, Rudiment, Exercise) writing `tags.kind`, and What kind of music as chips from `taxonomy.json` writing `tags.genre`, more than one allowed, never typed.
- [ ] Skip saves nothing and never asks again for that chart; both can be set later from the same screen. Not asked in the editor (M3-58 ruling). No difficulty question.
- [ ] Library search matches genre on your own charts, so "funk" finds one (`Library.test.tsx`, `ChartScreen.test.tsx`).
- [ ] The drum-coach rules the two questions' wording before it merges.

### M3-22.1 One offer to sign in, once

As a learner practising signed out, I want one offer to keep what I have just
made so that a browser clearing storage does not take it, and no nag after.

- [ ] Signed out on a build with sign-in, the first time one of these happens: a chart is saved from the editor, a chart is kept from a link, or a practice day is logged. One card under the saved line or the Keep note: "Sign in and this follows you to your other devices", with Sign in and Not now.
- [ ] Not now writes `barline.signInOffer.v1` and the card never returns on that device; signing in clears the flag so a later sign-out does not re-offer (`signInOffer.test.ts`).
- [ ] Nothing under `playback/` is touched and the card never appears during Play (`boundary.test.ts`, `EditorScreen.test.tsx`, `SharedScreen.test.tsx`, `PracticeControls` test).
- [ ] The wording is one sentence, written by the product-owner and accepted by the owner.
