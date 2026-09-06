# Landing page brief

Draft for the owner, written to the decisions already made. Stories go into docs/backlog.md once read.

## Copy, verbatim

- Page title and wordmark (h1): `Barline`
- Hero caption: `Beat 1 from the teacher's lesson sheet.` Accessible name adds `, quarter note equals 80`
- Hero controls (live only): `Play`, `Stop`
- The sentence: `Barline is a drum practice app: charts to read, loop and practise, written the way a teacher writes them.`
- Point 1: `Charts a teacher would write` / `Proper drum notation: hands up, feet down, counts above the staff.`
- Point 2: `Loop any bar or beat, with a real counting voice` / `Set a loop, slow it down, hear the counts spoken, and bump the tempo a few bpm each pass.`
- Point 3: `Practice follows you between devices` / `Sign in if you want your loops, tempos, favourites and practice days on your other devices. Signed out, everything works on this one.`
- Button: `Open Barline`
- Pricing: `Free while Barline is in early access. Early users keep what they have.`
- User count (past the threshold only): `{n} drummers have signed up so far.`
- Home screen hint, iOS Safari: `Add Barline to your home screen: tap Share, then Add to Home Screen.` With an install prompt: button `Add to home screen`. Dismiss: `Not now`
- Footer: `Nothing is stored about you unless you sign in. No analytics, no tracking.` Link `Account and privacy` (to `#/account`)
- Back link, only when reached from the library: `Library`. Library header link: `About`

## Sections, top to bottom

1. Header: wordmark, and the Library back link via About.
2. Hero: bar 1 of `packages/chart-schema/fixtures/teacher-beats.chart.json` with counts and labels, dark notation as on the chart screen. Live: Play and Stop, loop on bar 1, click off.
3. The sentence.
4. Open Barline.
5. The three points.
6. Pricing, then the user count, muted.
7. Home screen hint, phones only, not installed.
8. Footer.

Phone (390px): one column, hero full width with the label column, no horizontal scroll; items 1 to 4 fit the first screen so a beginner reaches a chart without scrolling. Desktop: the same column at 720px, centred, points in one row. No animation.

## Stories

- [ ] M2-38 Landing page at the root for first-time visitors, About from the library, hero rendered by the engraver | todo | frontend dev then drum-coach on the copy

Acceptance:
- `#/` with no `barline.*` key and no signed-in account renders the page; with either present, the library (tested both ways). `#/about` always renders it with the Library back link; the library header carries About.
- Open Barline writes the device record and routes to `#/`; the next visit lands in the library (tested).
- The hero is the engraver's SVG of bar 1; a test finds the four count numbers and the HH, SD and BD labels in it; no raster image.
- Live Play only if the existing transport mounts without the dock in the session; otherwise static ships and Play is a follow-up line.
- Every string above appears verbatim (text snapshot); no input element on the page (tested).
- Renders with Supabase env unset; the playback-imports-no-sync test still passes. 390px screenshot in the PR.

- [ ] M2-39 Public user count: trigger-maintained single number, threshold in the web app, no per-user data | todo | backend dev then tech-lead

Acceptance:
- Migration 0003 creates `public.stats` (one row, `users integer`) with RLS forced, four deny policies with both clauses and revoke from anon, so the schema guard passes unchanged.
- A trigger on `auth.users` insert and delete keeps `users` current; pgTAP: two inserts then `delete_my_account` reads 1.
- A security definer function `public.user_count()` returns that integer, granted to anon; pgTAP as anon: the function answers, selecting the table fails.
- `USER_COUNT_THRESHOLD = 50` is one constant; `SyncBackend` gains `userCount()`, the fake returns a set value. The line shows at 50; nothing at 49, on fetch failure or with env unset (tested). The fetch never delays first paint.

- [ ] M2-40 Add to home screen hint on phones, with a minimal manifest | todo | frontend dev

Acceptance:
- Manifest in `apps/web/public`: name, short name, start_url `/`, display standalone, theme colour, 192 and 512 icons. No service worker (offline is M4).
- Hint shows only on a coarse-pointer viewport under 600px outside standalone mode (matchMedia fake). With `beforeinstallprompt` the button calls the prompt; without it (iOS Safari) the text shows.
- Not now writes a device-only flag in `barline.device.v1`; never shown again there or in the installed app (tested). Checked on a real phone.

## Must not be on the page

- No song titles, artist names or "in the style of" wording. No personal names; the teacher is a role.
- No testimonials, ratings, logos or press quotes yet. No screenshots of other apps.
- No email capture, cookie banner, countdown, scarcity claims, auto-playing audio or pre-ticked options.
- No count below the threshold or rounded up, no dated pricing promise, no analytics scripts.

## Open questions for the owner

1. Live Play in M2-38 or after? Default: static ships; Play joins only if the transport mounts cleanly.
2. Where does About sit in the library? Default: a quiet text link under the tagline in the header.
3. What does the count count? Default: accounts in `auth.users`, exact number, threshold 50 app-side; readable by anyone, since it is one integer about no one.
