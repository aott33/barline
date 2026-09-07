# Practice finder screen brief

The matching engine is built and tested (`apps/web/src/finder.ts`), and the
questions are content (`packages/chart-schema/taxonomy.json`, key `finder`).
This brief is the screen on top of it, plus the two engine fixes and the content
fixes the drum coach asked for. One story, one pull request, no database
migration, no chart schema change.

The shape came from the product owner on the screen and the drum coach on what a
teacher asks. Where they disagreed, the ruling and the reason are recorded here.

## Rulings

1. **Three questions, not four.** Order: level, focus, genre. Level first
   because it is the only answer that decides whether a chart is playable at
   all, and it is the one the learner is least sure about, so it is asked while
   they are fresh. Genre last because on a small catalogue it is the answer most
   likely to empty the list.
2. **Gear stops being a question.** Two of its three answers filtered nothing
   and returned the same list. It becomes one toggle on the results screen,
   `Pad only, hands`, which the few people on a pad will find and nobody else
   has to answer.
3. **Genre ranks, it does not exclude.** With 23 charts, a hard genre filter
   leaves 98 of the 144 answer combinations empty. Genre matches come first,
   then a divider, then the rest at the same level. Nobody was ever harmed by
   being shown a good beat in the wrong style.
4. **The catalogue charts the coach asked for are the next slice**, not this
   one. The finder has to read well with the catalogue as it stands today.

## Entry

Three ways in, all to `#/find`, all labelled `Help me choose`: a button in the
library filter block above the search field; a row in the menu
(`apps/web/src/nav/Menu.tsx`) under Library; and the same button in the
library's two empty states, beside `Show all charts`. First run is the library
with no Continue card and no practice day: a card above the filters reading
`New here? Answer three questions and get a short list to practise.` with the
same button. The landing page is not touched; its copy is snapshot tested and
the finder is for someone already in the library.

## Exit

Results rows open `#/chart/<id>` like any library row. Back from the results
goes to the library, not back through the questions. Back from question 1 goes
to the library.

## One question per screen

At 390 wide each answer is a full width row of at least 44px, and the level
answers carry a hint line under the label. One question, its step line and the
buttons fill one screen with no scrolling. All three on one screen is about two
screens of scrolling and hides the running count. One per screen also gives
phone Back for free and lets the learner stop early.

## No answers, partial answers, empty results

Every step carries a quiet line `See 12 charts now` with the live count over the
answers so far, so a partial set is a normal outcome. `Skip` records nothing for
that question and moves on. No answers at all means the whole catalogue in the
finder's order, under the line `Every chart, easiest first.`

An empty result is never shown. Drop answers in a fixed order, genre first, then
focus, until the list has charts, and say what went in the line above it:
`Nothing yet in funk at your level, so here is everything at your level. Easiest first.`
The results always carry `Change answers` and `Start over`.

## Answers are remembered, on the device only

They go in `barline.device.v1` (`DeviceRecord.finder`: question id to chosen
labels, plus the time of the last change), written on every tap, so the step
screens hold no state of their own. They do not sync: a finder pass is a
starting point rather than a preference. This needs no migration, no new record
type and no outbox slot. If they are ever synced they become their own record
with their own `updatedAt`, never a field on `preferences`. `#/find` with
answers already stored opens the results; `Start over` clears them and opens
question 1.

## The result list is the library list

The same row component, meta line, heart and `chartHref` as
`screens/Library.tsx`, so a chart opens with the dock, the loop, the saved tempo
and the practice history exactly as before. Catalogue only: charts from My
charts carry no tags, so every finder filter would either drop all of them or
pass all of them. My charts stays in the library.

The finder complements the library filters rather than replacing them. The
library keeps its search field, its kind buttons and its Sort, and the finder
writes none of them. Two audiences for one catalogue: the filters are for
someone who knows the words Fills and Rudiments, the finder is for someone who
does not.

## Routes

`#/find` (the results when answers are stored, question 1 otherwise),
`#/find/level`, `#/find/focus`, `#/find/genre` and `#/find/results`. The step is
a question id from taxonomy, so a new question needs no route change; an unknown
step falls back to question 1. `parseRoute` returns
`{ screen: "finder"; step: string }`; add `FINDER_HREF`, `finderStepHref(id)`
and `FINDER_RESULTS_HREF` beside the other constants, and `"finder"` to
`MenuHere`.

## Content changes, in `taxonomy.json` under `finder`

`music` is renamed `genre` (the id appears in the route, so use the new id
everywhere), and the order becomes level, focus, genre.

Level replaces experience. Playing time does not predict what a student can
play: three people all say about a year, and one reads sixteenth kick patterns,
one cannot read a bar, one stopped a year ago. Ask what they can already play,
and name a thing rather than a level. Each answer carries a new optional `hint`
shown under the label. The four difficulty bands are unchanged, so nothing
downstream moves.

```json
{ "id": "level", "text": "What can you already play?", "options": [
  { "label": "Just starting", "hint": "still finding the drums, or nothing yet", "difficulty": [1, 2] },
  { "label": "A basic beat", "hint": "hi-hat, kick and snare, kept going for a whole song", "difficulty": [2, 3] },
  { "label": "Beats and fills", "hint": "sixteenth kicks, open hi-hat, fills that land on 1", "difficulty": [3, 4] },
  { "label": "Ghost notes and shuffles", "hint": "quiet notes, sixteenth hi-hats, odd meters", "difficulty": [4, 5] } ] }
```

Question text: focus becomes `What do you want to work on?`, genre becomes
`What kind of music do you want to play?`.

Answer labels: `Don't mind` becomes `Anything`, `Latin and world` becomes
`Latin and reggae` (world is our word, and the answer already carries reggae),
`Making it groove` becomes `Making it sound less stiff` (nobody arrives saying
they want to groove, they say it sounds stiff), `Fills` becomes
`Fills and breaks`. Keep `My feet`, `Faster hands` and `Keeping a steady beat`,
which are already learner language.

Two answers are refiltered, because each hangs off one mis-tagged chart or
double counts the level question:

```json
{ "label": "Keeping a steady beat", "kind": ["groove"] }
{ "label": "Reading music", "notationStyle": "single" }
```

`Keeping a steady beat` pinned difficulty 1 to 2 on top of the level question,
so it returned nothing for anyone past two years; without the pin it goes from
5, 1, 0, 0 across the four bands to 9, 8, 7, 4. `Reading music` filtered on
`kind: ["exercise"]`, which exactly one chart carries, and that chart is
mis-tagged; filtering on single voice notation is the right rule anyway and
returns 11.

Add to `plainTerms`:
`"fill": "a short break where you leave the beat and play across the drums"`.

Retag `packages/chart-schema/fixtures/catalogue/1-ride-beat-hihat-foot.chart.json`
from `"kind": "exercise"` to `"kind": "groove"`. It is a groove.

## Engine changes, in `finder.ts`

Two new subset filters beside the existing overlap `limbs`, which stays as it is
because `My feet` means "uses at least one of RF, LF" and that is correct.

- `limbsWithin?: string[]` passes when every limb the chart is tagged with is in
  the set.
- `drumsWithin?: string[]` passes when every `drum` on every note in the
  document is in the set. Derived from the chart the way `notationStyle` is, not
  from a tag, because a hands only tom fill is tagged RH and LH and still needs
  three drums.

The pad toggle is `{ "limbsWithin": ["RH", "LH"], "drumsWithin": ["snare"] }`,
with no `kind`, because a hands only reading study is fine on a pad and is not a
rudiment. Cross-stick and rimshot are articulations on the snare, so they pass.

This is a real bug today. `catalogue/3-paradiddle-kick-1-3.chart.json` is tagged
RH, LH, RF, the overlap rule matches on RH, and someone with a rubber pad on a
stand is handed a chart whose whole point is the paradiddle staying even under a
kick on 1 and 3, with the accents moving to two toms in bar 2.

Ranking and relaxing go in one function beside `findCharts`, which stays as it
is for the live count.

## The line above the results

`{Focus in the learner's words} at your level, {plain gloss of the tag}. Easiest first.`
Under about 90 characters, so it wraps to two lines at most at 390 wide. For
example `Grooves with ghost notes at your level, the notes you barely hear. Easiest first.`
With the pad toggle on: `Hands only, playable on a pad. Easiest first.`

## Story

- [ ] M3-8 Practice finder screen: three questions, one per screen, on the built matching engine | todo | frontend dev then drum-coach on the copy

Acceptance:
- `#/find`, the three step routes and `#/find/results` parse; an unknown step
  and a trailing slash both resolve to question 1; the other routes are
  unchanged (`route.test.ts`).
- A step renders its question and options read from `FINDER_QUESTIONS`, not hard
  coded; `genre` takes more than one answer, the others take one; `Skip` and
  `Next` advance; the count on `See N charts now` equals the ranked list length
  for the answers so far.
- The level answers render their hint text.
- No answers: the results list every catalogue chart in the finder's order under
  `Every chart, easiest first.`
- Empty set: with a fixed fake chart set that no answer combination matches, the
  results are not empty, the line names what was set aside, the ladder drops
  genre before focus, and `Change answers` returns to question 1 with the
  answers still selected.
- Genre ranks: with an answer that matches some charts, the genre matches come
  first and the others still appear, in the finder's order within each group.
- The pad toggle: `catalogue/3-paradiddle-kick-1-3.chart.json` is not offered,
  a hands only chart is, and a hands only chart that sounds a tom is not.
- Answers survive a remount and a route change, `Start over` clears them, and
  nothing reaches the outbox (assert the queue is empty after a full pass).
- Entry points: the library button, the menu row with `aria-current` on the
  finder, both empty states, and the first run card, which is absent once there
  is a last chart or a practice day (tested both ways).
- A results row opens `#/chart/<id>`; with a private chart in
  `barline.charts.v1`, that chart is not in the results.
- Each step is a heading with a `Question 2 of 3` line, options in a radiogroup
  or, for `genre`, pressable options with `aria-pressed`; the app bar carries a
  named Back link.
- Signed out throughout; no horizontal scroll at 390px, screenshot in the pull
  request.

Out of scope: removable chips on the results, saving a finder pass as a library
view, and the new catalogue charts.

## The next slice

The drum coach measured the catalogue against the finder and found the holes:
no jazz, no latin and no reggae; nothing with accents or ghost notes at level 1
or 2, so `Making it sound less stiff` returns nothing for the beginner most
likely to pick it; no fills at level 1; and one hands only chart, so the pad
toggle has almost no library. Eleven charts fill those, for the catalogue author
and a coach review, as their own slice.
