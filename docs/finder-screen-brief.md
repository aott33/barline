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
   and returned the same list. It becomes one toggle, `Pad only, hands`,
   between the questions and the results, which the few people on a pad will
   find and nobody else has to answer.
3. **Genre ranks, it does not exclude.** With 23 charts, a hard genre filter
   leaves 98 of the 144 answer combinations empty. Genre matches come first,
   then a divider, then the rest at the same level. Nobody was ever harmed by
   being shown a good beat in the wrong style.
4. **The catalogue charts the coach asked for are the next slice**, not this
   one. The finder has to read well with the catalogue as it stands today.
5. **One screen, not four.** Reversed after the owner used it: "I don't like
   the UI where I can't easily go back and change answers." The three questions
   are independent, the options never change, and answering in any order gives
   the same list, so there is no sequence for a wizard to earn. What the person
   is doing is filtering, and the wizard put a form's ceremony on a filter's
   job: changing the genre answer alone cost five interactions. The reasoning
   below that survives is the volume (one question at a time, so a nervous
   learner is not interrogated) and the running count; an accordion keeps both.
   The count and the line that explains it also end up 40px apart instead of on
   different screens, which matters when the ladder relaxes an answer and the
   number stays higher than the answers suggest.

## Entry

Three ways in, all to `#/find`, all labelled `Help me choose`: a button in the
library filter block above the search field, sharing that row with `New chart`;
a row in the menu (`apps/web/src/nav/Menu.tsx`) under Library; and the same
button in the library's catalogue empty states, beside `Show all charts`. First
run is the library with no Continue card and no practice day: a card above the
filters reading `New here? Answer three questions and get a short list to
practise.` with the same button, and while that card is up the filter block does
not offer the button as well, since the two would sit 60px apart saying the same
thing. `New chart` has the row to itself until the card goes. The landing page is
not touched; its copy is snapshot tested and the finder is for someone already in
the library.

## Exit

Results rows open `#/chart/<id>` like any library row. Back goes to the
library, from anywhere on the screen: opening a question is not history, so
phone Back leaves the finder the way it leaves the library.

## One screen, three questions in an accordion

`#/find` is the whole finder: the title `Help me choose`, the three questions,
the pad toggle, then the results. At 390 wide each answer is a full width row
of at least 44px, and the level answers carry a hint line under the label.

Exactly one question is open at a time, and an answered one folds to a single
row: the question's short name (`Level`, `Focus`, `Music`), the answer, and
`Change`. An unanswered folded question reads `Any` and `Choose`, because an
unanswered question filters nothing. So what the person sees is one heading,
its four to six options and two one-line rows, which is the volume a wizard
step had, with the list under it rather than a screen away.

Answering a question that takes one answer folds it and opens the next one with
no answer yet. Genre takes more than one, so it stays open: there may be a
second style, and it is last, so the end state is the styles and the list
moving under them. Tapping a folded row opens that question and folds the
others. The app never scrolls on an answer tap.

On arrival with nothing answered, question 1 is open and the intro line reads
`Three questions, tap what fits. Skip any of them.`, which is what the step
counter said. With answers stored, all three are folded and the results are
near the top: coming back is a glance, not a re-run.

One bar is pinned to the bottom of the viewport, 56px plus the safe area,
carrying the live count and one tap between the list and the form: `See them`
until the results heading is reached, `Change answers` after it. That is the
answer to the owner's complaint. The bar goes away when the page does not
scroll and in landscape, where the count is a heading anyway.

## No answers, partial answers, empty results

The count is a heading over the list, `12 charts`, and the same number is on the
bar, so a partial set is a normal outcome and the person watches it move. There
is no `Skip`: leaving a question folded skips it, and `Clear this answer` inside
an open question is the way back to no answer, which tapping the chosen option
again also does but nothing on the screen said. No answers at all means the
whole catalogue in the finder's order, under the line `Every chart, easiest
first.`

An empty result is never shown for a set of answers. Drop answers in a fixed
order, genre first, then focus, until the list has charts, and say what went in
the line above it:
`Nothing yet in funk at your level, so here is everything at your level. Easiest first.`
The two ways the list can still be empty are not answers, so they read as what
they are: with the pad toggle on, `Nothing in the library for a pad yet.` and
`Show every chart`; with no catalogue at all, `No charts to practise yet.` and
`Go to the library`. `Start over` sits at the bottom.

## Answers are remembered, on the device only

They go in `barline.device.v1` (`DeviceRecord.finder`: question id to chosen
labels, the pad toggle as `pad`, plus the time of the last change), written on
every tap, so the screen holds no state a chart and a Back can lose. The pad
toggle is there for the same reason as the answers: what is under the sticks
did not change because you opened a chart and came back. Absent means off, so a
device that never touches it stores the record it always did, and there is no
migration. They do not sync: a finder pass is a starting point rather than a
preference. This needs no new record type and no outbox slot. If they are ever
synced they become their own record with their own `updatedAt`, never a field
on `preferences`. `Start over` clears the answers and the toggle and opens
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

One route, `#/find`, which is what all four entry points already link to.
`parseRoute` returns `{ screen: "finder" }`, and `FINDER_HREF` is the only
constant; `"finder"` is a `MenuHere`.

`#/find/level`, `#/find/focus`, `#/find/genre` and `#/find/results` were a
screen each. They stay as aliases for anyone who bookmarked one: anything under
`/find/` returns the finder, and the screen replaces the hash with `#/find` on
arrival so Back does not bounce between the two. Nothing is lost, because the
old routes never carried the answers either, so a shared `#/find/results` link
always showed the recipient a different list from the sender's. The answers stay
off the URL: the catalogue is 23 charts and a taxonomy label in a hash query is
a new encoding to version every time an answer is renamed. A teacher wanting to
send a student a pre-filled link is the one thing that would change that call.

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

- [x] M3-8 Practice finder screen: three questions on the built matching engine | done | frontend dev then drum-coach on the copy
- [ ] M3-12 Practice finder on one screen: the questions in an accordion above the results | todo | frontend dev

Acceptance:
- `#/find` parses to `{ screen: "finder" }`; the four routes the wizard used
  parse to the same screen, with or without a trailing slash, so a bookmark
  keeps working; the other routes are unchanged (`route.test.ts`).
- Landing on one of those aliases replaces the hash with `#/find`.
- The screen renders all three questions and their options read from
  `FINDER_QUESTIONS`, not hard coded; `genre` takes more than one answer, the
  others take one; the count in the `12 charts` heading and on the bar equals
  the ranked list length for the answers so far.
- The level answers render their hint text, as a description rather than part
  of the option's name.
- One question is open at a time: answering a single answer question folds it
  to its row and opens the next one with no answer, opening a folded row folds
  the others, and `Clear this answer` leaves the question open with no answer.
- No answers: the results list every catalogue chart in the finder's order under
  `Every chart, easiest first.`
- Empty set: with a fixed fake chart set that no answer combination matches, the
  results are not empty, the line names what was set aside, and the ladder drops
  genre before focus.
- Changing one answer is two taps from the results, the row and the answer, with
  the previous answer still selected when the question opens.
- Genre ranks: with an answer that matches some charts, the genre matches come
  first and the others still appear, in the finder's order within each group.
- The pad toggle: `catalogue/3-paradiddle-kick-1-3.chart.json` is not offered,
  a hands only chart is, and a hands only chart that sounds a tom is not; it
  survives a remount, and `Start over` clears it.
- An empty list says which empty it is: the pad toggle's copy only when the
  toggle is on, and `No charts to practise yet.` otherwise.
- Answers survive a remount, `Start over` clears them, and nothing reaches the
  outbox (assert the queue is empty after a full pass).
- Entry points: the library button, which is absent while the first run card is
  offering the same one; the menu row with `aria-current` on the finder; the
  catalogue empty states; and the first run card, which is absent once there is
  a last chart or a practice day (tested both ways).
- A results row opens `#/chart/<id>`; with a private chart in
  `barline.charts.v1`, that chart is not in the results.
- The screen is `Help me choose` as the `h1` and the `document.title`, each
  question is an `h2`, every option is a button with `aria-pressed` inside a
  `role="group"` labelled by its question, a folded question is a button with
  `aria-expanded="false"` named `Level, A basic beat, Change`, and the app bar
  carries a named Back link. No `role="radio"`: the options do not behave like
  radios, since tapping the chosen one clears it, and there is no roving
  tabindex or arrow key handling to make them.
- Focus is moved by hand where the tapped control is destroyed: to the heading
  of the question that opens, and to the row that replaced the options.
- One visually hidden `role="status"` region carries the count and the results
  line, held back about 300ms so two quick taps are one announcement. The list
  is never a live region.
- The bar carries the count and reads `See them` until the results heading is
  reached and `Change answers` after it; it is not rendered when the page does
  not scroll.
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
