# Header and navigation review

A phone-first review of the top of every screen, after the owner's note that the app "seems incompetent" without a header. Nothing in the app changed; mockups are static HTML on the app's tokens.

Screenshot folder: `/tmp/claude-0/-home-user-barline/6b1f8d61-6316-5079-81c0-4b203a2b1bec/scratchpad/ux/`. Copy any PNG the pull request needs; the scratchpad does not outlive the session.

## Findings

Today, 390 by 844: `current/library-390x844.png`, `current/chart-390x844.png`, `current/account-390x844.png`, `current/practice-390x844.png`; desktop `current/library-1280x800.png`.

1. No screen has a bar. The library opens with a text column (serif wordmark, tagline, underlined About link) and an unlabelled person icon at the right. Nothing frames the page, so it reads as a document, not an app.
2. Every screen starts differently. Chart: a centred title block. Account and practice: a lone Back link over an empty band. The eye never sees the same shape twice, and consistency is most of what "competent" means on a phone.
3. Account and About are hard to find. About is 39 by 26px, under the 44px rule. The account icon has no label and no room for state.
4. Nowhere holds what is coming: the finder, My charts, Teacher's picks, settings, help.

What stays: the floating pill and bottom dock on the chart screen (frequent controls under the thumb at the kit), the quiet voice, 44px targets.

## Options

**A. Compact app bar on every screen plus a slide-in menu.** Recommended. One 52px row: wordmark on the library, a Back link elsewhere, a Menu button on the right holding Account, About and future items. The chart screen's pill and dock stay. 2 to 3 days with tests.

**B. Bottom tab bar on library-level screens only.** Library, Finder and Account tabs, hidden where the dock owns the bottom. Not now: two real destinations make a thin bar, it vanishes on the screens people use most and fights the dock for the same edge. Revisit once the finder ships. 3 to 4 days.

**C. A proper header row on the library only.** Wordmark left, About and Account pills right at 44px. Fixes the first screen and nothing else. Half a day to a day.

## Recommendation: option A

### The bar

- 52px plus the top safe area, page background, no border. Sticky everywhere except the chart screen, where it scrolls away with the title block so the notation keeps its height; the fixed pill already carries Back within thumb reach.
- Left: the wordmark (serif italic, 24px, links to the library) on the library; elsewhere a Back link with a chevron and the parent's name (Library, Chart).
- Right: one Menu button, a 44px pill with the three-line icon and the word Menu, `aria-haspopup="dialog"`, `aria-expanded`, `aria-controls="app-menu"`. Signed in, a 7px dot after the word: amber when synced, faint when not, the state in the accessible name.
- The library drops its tagline (the landing page owns that sentence), the About link and the account icon. Rare actions at the top, frequent ones at the bottom.

### The menu

A right-hand panel, 320px or 86vw, above every layer including the dock (z-index 41 over its 30), behind the existing scrim. `role="dialog"`, `aria-modal="true"`, labelled by its Menu heading. On open, focus moves to Close; Tab cycles inside; Escape, the scrim and Close all close it and return focus to the Menu button. Reduced motion disables the slide.

Contents now, in order:

1. Account card. Signed out: `Sign in` and `Your loops, tempos and favourites on your other devices.` Signed in: the email address, then a dot and the account screen's own sync line (`Synced just now`, `Not synced yet`, `Offline, will sync later`, `Sync failed, retrying`). Links to `#/account`.
2. `Library` (`#/`), `aria-current="page"` on the library.
3. `About Bar Line` (`#/about`).
4. `Add to home screen`, only where the hint shows today.
5. Footer, muted: `Free while Bar Line is in early access. Nothing is stored about you unless you sign in.`

Later, as they ship: `Find something to practice`, `My charts`, `Teacher's picks`, `Settings` (the device options now in the dock sheet), `Help`. Sign out stays on the account screen.

### Mockups

- Library: `mockups/library-390x844.png`; menu open, signed out: `mockups/library-menu-open-390x844.png`
- Chart, signed in: `mockups/chart-390x844.png`; menu open over the pill and dock: `mockups/chart-menu-open-390x844.png`
- Library at 1280 by 800: `mockups/library-1280x800.png`
- Sources: `mock.css` (tokens from `styles.css`, proposal at the end), `library.html`, `chart.html`, `icons.js`

## Build checklist

1. Add `MenuIcon`, `LibraryIcon`, `InfoIcon` and `HomeIcon` to `apps/web/src/icons.tsx` in the existing style.
2. New `apps/web/src/shell/AppBar.tsx`: props `lead` (wordmark or a back link), `sticky`, and the state from `useAccount`; owns the Menu button and the open state.
3. New `apps/web/src/shell/AppMenu.tsx`: the dialog above. Reuse `.scrim`; move the `.appbar*` and `.menu*` rules from `mock.css` into `styles.css` with `--appbar-h` and `--safe-t` tokens. Focus trap, Escape, focus return, `aria-current`.
4. Mount it: `Library` (wordmark, sticky); `Account`, `Landing` with `back` and `PracticeScreen` (Back link, sticky); `ChartScreen` (Back to Library, not sticky, above `.chart-head`). Remove `.library__about`, `.account-link` and the tagline. Leave the pill and dock alone.
5. Landscape: hide the bar as the compact layout hides the pill; the dock tools carry Back.
6. Tests: open and close by button, Escape and scrim with focus back on the button; every screen renders the bar; 44px on every bar and menu control; no horizontal scroll at 390; the playback-imports-no-sync test still passes.
7. Close the landing page brief's open question 2, update `docs/tour.md`, and put 390px screenshots in the pull request.
