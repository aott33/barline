# Landing page brief

Written for the owner before the page was built, and kept as the copy of record since. Brought in line with the page on 8 September 2026: the copy below is what `apps/web/src/screens/Landing.tsx` renders today, and the story boxes say what happened to each story. Where a line changed, the old wording is struck through beside it.

## Copy, verbatim

- Page title and wordmark (h1): `Bar Line`
- Hero caption: `Beat 1 from the teacher's lesson sheet.` Accessible name adds `, quarter note equals 80`
- Hero controls (live only): `Play`, `Stop`
- The sentence: `Bar Line is a drum practice app: charts to read, loop and practice, written the way a teacher writes them.`
- Point 1: `Charts a teacher would write` / `Proper drum notation: hands up, feet down, counts above the staff.`
- Point 2: `Loop any bar or beat, with a real counting voice` / `Set a loop, slow it down, hear the counts spoken, and bump the tempo a few bpm each pass.`
- Point 3: `Practice follows you between devices` / `Sign in if you want your loops, tempos, favourites and practice days on your other devices. Signed out, everything works on this one.`
- Button: `Open Bar Line`
- ~~Pricing: `Free while Bar Line is in early access. Sign in before it ends and everything Bar Line does today stays free for you. No ads, ever.`~~ Off the page on the owner's call of 10 September 2026: it promised both that today is free and that signing in before an unset date keeps it free permanently, and the second is a decision the owner has not made. There is no pricing line on the landing page now, and the `Offer` with `price: "0"` came out of the structured data with it, since a machine-readable price is the same promise. The reasoning is in `docs/pricing-and-the-free-tier.md`, section 4.
- ~~User count (past the threshold only): `{n} drummers have signed up so far.`~~ Cut with M2-39 on 7 September 2026; there is no count on the page.
- Home screen hint, where the browser makes no install offer: `Add Bar Line to your home screen: tap Share, then Add to Home Screen.` on an iPhone or iPad, and `Add Bar Line to your home screen: open the browser menu, then tap Add to Home screen or Install app.` everywhere else (8 September 2026: the one line had told Android to tap Share, which is the wrong place there). With an install prompt: button `Add to home screen`. Dismiss: `Not now`
- Footer: `Nothing is stored on our servers unless you sign in. No analytics, no tracking, no ads.` Two links: `Account and privacy` (to `#/account`) and `What we are building` (to `#/roadmap`). (Replacing ~~`Nothing is stored about you unless you sign in. No analytics, no tracking.`~~ under M3-47: signed out, the app stores plenty on the device, so "about you" was a claim the old line could not keep.)
- The app bar with the Menu button, on every visit (added 8 September 2026: the owner reached for the menu on a first visit and found nothing to tap but the button; a link followed from the bar or the menu marks the device as opened, so Library in the menu reaches the library and not this page again). At the root the bar's wordmark is the page's heading; reached via `#/about` the bar carries the Back link `Library` and the page keeps its own `Bar Line` head. ~~Library header link: `About`~~ Removed by M2-42: the library has no header link any more, About Bar Line is a row in the menu on every screen.

## Sections, top to bottom

1. Header: the wordmark; when reached via `#/about`, the app bar with the `Library` back link above it (M2-42).
2. Hero: bar 1 of `packages/chart-schema/fixtures/teacher-beats.chart.json` with counts and labels, dark notation as on the chart screen. Live: Play and Stop, loop on bar 1, click off.
3. The sentence.
4. Open Bar Line.
5. The three points, as plain text under the sentence. (8 September 2026: they were three boxes in a row, which is the hero-plus-three-cards page shape people recognise as a template on sight; the hero above is already the product, so the points need no boxes.)
6. Pricing, muted. ~~then the user count~~ (cut, M2-39).
7. Home screen hint, phones only, not installed.
8. Footer, with the two links.

Phone (390px): one column, hero full width with the label column, no horizontal scroll; items 1 to 4 fit the first screen so a beginner reaches a chart without scrolling. Desktop: the same column at 720px, centred, points in one row. No animation.

## Stories

- [x] M2-38 Landing page at the root for first-time visitors, About from the library, hero rendered by the engraver | done 6 September 2026 | frontend dev then drum-coach on the copy. Live Play shipped with it, not after: the hero loops bar 1 through the app's own transport with the click off. About moved from the library header to the menu under M2-42.

Acceptance:
- `#/` with no `barline.*` key and no signed-in account renders the page; with either present, the library (tested both ways). `#/about` always renders it with the Library back link; the library header carries About.
- Open Bar Line writes the device record and routes to `#/`; the next visit lands in the library (tested).
- The hero is the engraver's SVG of bar 1; a test finds the four count numbers and the HH, SD and BD labels in it; no raster image.
- Live Play only if the existing transport mounts without the dock in the session; otherwise static ships and Play is a follow-up line.
- Every string above appears verbatim (text snapshot); no input element on the page (tested).
- Renders with Supabase env unset; the playback-imports-no-sync test still passes. 390px screenshot in the PR.

- [x] M2-39 Public user count: trigger-maintained single number, threshold in the web app, no per-user data | cut 7 September 2026 | A migration, a trigger, a security definer function and a threshold constant, to render a line that shows nothing under fifty users. The landing page is not a reason to build database plumbing. The acceptance below is kept for the record.

Acceptance:
- Migration 0003 creates `public.stats` (one row, `users integer`) with RLS forced, four deny policies with both clauses and revoke from anon, so the schema guard passes unchanged.
- A trigger on `auth.users` insert and delete keeps `users` current; pgTAP: two inserts then `delete_my_account` reads 1.
- A security definer function `public.user_count()` returns that integer, granted to anon; pgTAP as anon: the function answers, selecting the table fails.
- `USER_COUNT_THRESHOLD = 50` is one constant; `SyncBackend` gains `userCount()`, the fake returns a set value. The line shows at 50; nothing at 49, on fetch failure or with env unset (tested). The fetch never delays first paint.

- [x] M2-40 Add to home screen hint on phones, with a minimal manifest | done 6 September 2026 | frontend dev

Acceptance:
- Manifest in `apps/web/public`: name, short name, start_url `/`, display standalone, theme colour, 192 and 512 icons. ~~No service worker (offline is M4).~~ There is one now (M3-44, 7 September 2026: `vite-plugin-pwa` with workbox `generateSW` and `skipWaiting` off), so the installed app opens with no signal from the second visit on.
- Hint shows only on a coarse-pointer viewport under 600px outside standalone mode (matchMedia fake). With `beforeinstallprompt` the button calls the prompt; without it (iOS Safari) the text shows.
- Not now writes a device-only flag in `barline.device.v1`; never shown again there or in the installed app (tested). Checked on a real phone.

## Must not be on the page

- No song titles, artist names or "in the style of" wording. No personal names; the teacher is a role.
- No testimonials, ratings, logos or press quotes yet. No screenshots of other apps.
- No email capture, cookie banner, countdown, scarcity claims, auto-playing audio or pre-ticked options.
- No count below the threshold or rounded up, no dated pricing promise, no analytics scripts.

## Open questions for the owner

1. Live Play in M2-38 or after? Answered: the transport mounted cleanly and Live Play shipped in M2-38.
2. Where does About sit in the library? Answered twice: a quiet text link under the tagline (M2-38), then a menu row when M2-42 gave every screen an app bar and a menu and the library dropped its tagline and the link.
3. What does the count count? Moot: the count was cut (M2-39).
