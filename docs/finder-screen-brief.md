# Practice finder screen brief

The matching engine is built and tested (`apps/web/src/finder.ts`), and the
questions are content (`packages/chart-schema/taxonomy.json`, key `finder`).
This brief is the screen on top of it, plus the two engine fixes and the content
fixes the drum coach asked for. One story, one pull request, no database
migration, no chart schema change.

Status, 8 September 2026: everything in this brief has shipped. The screen
shipped as M3-8; the one-screen accordion, the two-tap answer and the fold
shipped on 7 September in three commits (8ad9348, 1c6e107 and 4602169) that were
never given backlog ids; the content changes and the retag are in; and the
catalogue slice at the end shipped in batches 3 and 4. "One story, one pull
request" above is history: it took four. The numbers quoted in the rulings were
measured at 23 charts, and today's counts, at 45 catalogue charts and 47 in the
library, are given beside them where they matter.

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
   leaves 98 of the 144 answer combinations empty (re-measured at 47 charts on
   8 September 2026: 34 of 144, so the ruling still holds). Genre matches come first,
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
6. **Selecting and moving on are two taps.** Reversed after the owner used the
   accordion: they prefer it to the four screens it replaced, but they get lost
   when selecting options. Measured at 390x844, one tap on a level answer
   changed eight things in one paint. It unmounted the card that was touched
   before its amber state was ever painted, replaced 471px of screen with the
   next question while the page geometry said nothing had happened, left a live
   answer of that next question under the finger at all four level answers, and
   with the page scrolled it threw the whole screen back to the top. So a tap
   now does one kind of thing. Choosing an answer changes the results and never
   the layout; one button, in a footer row that is always there, folds the
   question and opens the next. The one screen, the accordion, the folding and
   the sticky bar are all kept. What changed is what a single tap does.
7. **Asking for the list folds the whole form.** From the owner, after a pass
   on the two tap version: "clicking see the charts should probably collapse
   all selection?" `See the charts` and `See them` used to take you to the
   results and leave the open question standing above them, so the form still
   held 62 percent of the screen at the moment the person had said they were
   done with it. Now both fold every question to its row. Once the list has
   been asked for, the open question is history, and the form above the results
   is three rows you tap to reopen.
   Folding three questions at once is a large layout change by definition, and
   ruling 6 exists because a large layout change on a tap is what lost people.
   Two things make it safe here and neither of them was true there. The person
   asked for it, on a button whose words name what will appear, so the movement
   is the one they are expecting and their attention has already left the form.
   And nothing in flight is lost: the question that was open keeps its answer,
   folds to the same row it would have folded to on `Next`, and one tap on that
   row opens it again with the answer still on it and the page still. The
   measurements are below, including the one thing this does not fix.

## Entry

Three ways in, all to `#/find`, all labelled `Help me choose`: the door at the
top of the library's filter sheet, above the three rows, with the line `Three
questions, and a list to start on.` under it; the first run card; and the same
button in the library's empty states, beside `Show all charts` or `Clear
filters`. First run is the library with no Continue card and no practice day: a
card above the filters offering `Start here` and `Help me choose` together. The
landing page is not touched; its copy is snapshot tested and the finder is for
someone already in the library.

The menu row and the button in the filter block both went on 18 September 2026
(M3-139). The top row of the library is search, `New chart` and the filter
button now, and the questions are reached from inside the sheet: a drummer who
cannot answer `Level` is the one who wants them, and that is where they are
standing when they find out. The questions are not a fourth row in the sheet,
on the drum-coach's ruling: they rank where a filter excludes, they drop your
last answer rather than showing you nothing, and they end in a reason rather
than a count, so a `Show 12 charts` button could never be true of them.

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
`Change`. One loose end: `finder.ts` documents an optional `short` field on a
question for that name and says it belongs in `taxonomy.json` beside `text`,
but `taxonomy.json` does not carry it, so `Finder.tsx` uses its own hardcoded
`SHORT_NAMES` fallback. Either add the field to the three questions or drop the
claim from the comment. An unanswered folded question reads `Any` and `Choose`, because an
unanswered question filters nothing. So what the person sees is one heading,
its four to six options and two one-line rows, which is the volume a wizard
step had, with the list under it rather than a screen away.

Choosing an answer moves nothing. The question stays open, the card stays
exactly where the finger left it and turns amber, and what changes is the
count, the line and the list below. The block ends in a footer row that is
always rendered and always one target high, so what appears in it never shifts
the list under it: `Clear` on the left once there is something to clear, and on
the right the one button that moves the flow on. That button reads `Skip this
question` with nothing chosen, `Next: what to work on` and `Next: what music`
once there is an answer, and `See the charts` on the last question. It folds
this question to its row and opens the next one, answered or not, and it is the
only tap on the form that moves the page, on a button whose words say what will
appear. On the last question there is nothing left to open, so `See the charts`
asks for the list instead, which is the one move on this screen that folds more
than one question at a time.

Genre takes more than one answer, so its cards toggle and stay amber. The count
cannot move there, because genre ranks rather than excludes, so the amber card
and the `Clear` appearing are the registration signal, and the reordered list
with `Other styles` under it is the change. With the footer row always present,
choosing a style no longer pushes the count and the whole list 54px down.

Tapping a folded row opens that question and folds the others. The app moves
the page only when what the control named is not already on the screen, and
then only far enough to park it under the app bar. That is one rule and it
covers both landings, because folding is usually enough on its own: a question
that opens takes the space the one above it left, and the count heading comes
up by the height of the questions that folded. So the page stays where it is on
almost every tap. It moves in three cases: a question that opens off the bottom
of the screen, a count heading still below the fold on a short phone, and a
fold that shortens the page so far under a scrolled screen that the browser has
to move it, which can leave the folded rows half behind the app bar with the
top one out of reach. Focus is moved by hand wherever the tapped control is
destroyed, and every move is `preventScroll`. Without it the browser scrolls
the target into view, and a tap taken with the page scrolled throws the screen
back to the top: measured, a scroll of 360 to 0 and the results heading 391px
down the screen from one tap on an answer.

Measured in a browser at 390x844, tapping an answer with the page at the top
now moves the results heading 0px at all three questions, where it moved 26px,
31px and 54px before, and the card that was tapped is still under the finger
wearing its amber state. With the page scrolled to 360 while answering, the
scroll stays at 360, where it went to 0 before. `Clear` with the page scrolled
moves nothing either, and leaves the finger over the empty half of the footer
row.

Measured the same way, `See the charts` at the end of a pass with the page at
the top: the questions go from 523px to 148px, which is 62 percent of the
screen down to 18; the count heading from y=719 to y=343 and the first chart
from y=808 to y=433, so four charts are on the screen where a sliver of one
was; the page height from 1334 to 959; and the scroll stays at 0, where it used
to go to 490, the bottom of the document, taking the questions with it to
y=-363 where none of them could be tapped at all. Now the three rows sit at
y=127 to y=275, clear of the app bar, and tapping one reopens that question in
place with the page still: scroll 0 before and 0 after, and the finger left on
the question's own heading, which is not a control. On the sticky bar, `See
them` does exactly the same. This end state is the state the screen already
arrives in when you come back with answers stored, so a pass now ends where a
return visit begins.

One thing the two taps do not buy back completely. When the footer button folds
a question and the next one opens, the finger can still end up over a live
answer of that next question: measured, dead space 6px from the nearest answer
going from level to focus, and directly over `Anything` going from focus to
music. No layout or scroll rule fixes that, because the finger's distance into
the question that opens is set by the height of the question that just folded,
which is content. What the split does buy is that this can now only follow a
deliberate press on a button that says what it will do, and never a tap on an
answer. Tapping an answer twice is a normal gesture, since it is how an answer
is taken back off; pressing `Next` twice is not.

The fold has the same shape of residual, and it is worth naming exactly. After
it, a chart row is under the finger. That cannot be otherwise: filling the
screen with the list is what the tap is for, so once the form is three rows
everything below y=413 is the list, and both buttons sit well below that. Which
part of the row is what matters. A row is a link everywhere except its heart,
which is a 44px target from x=298 to x=342, and `See the charts` runs from
x=240 to x=374, so the heart's column is the middle third of the button.
Measured across all 105 answer sets at 390x844, pressing it lands on a chart
row every time, and on 39 of the 105 the heart is under part of the button's
width. The same measurement on the build without the fold is 40 of 105, so the
fold neither causes this nor makes it worse: it comes with the list arriving
under the finger, and the list arrived under the finger before. Taking the two
columns off each other is the row component's business, and the library has the
same rows, so it is not a finder change.

A second press is what would do the damage, and what it would do is bounded. A
press on the heart marks that chart as a favourite, which fills the heart where
you can see it and comes off with a press in the same place. A press on the
rest of the row opens the chart, which is where the button was taking you and
which Back undoes. What it is never, with the page at the top, is a control
that changes an answer: the folded rows are the top 148px under the app bar and
no question is open. The exception is a press taken with the page already
scrolled far enough that the button itself is up in that band. Measured at
390x844 with the page at 400 of a possible 490, `See the charts` sits at y=229
and the fold leaves a folded row under it, so a second press would reopen that
question. It is visible, it is one tap to undo, and getting there means
scrolling the form nearly off the top and then reaching back up to a button
that is tucked under the app bar.

On arrival with nothing answered, question 1 is open and the intro line reads
`Three questions, tap what fits. Skip any of them.`, which is what the step
counter said. It goes on the first tap that folds a question rather than on the
first answer, because an answer is not allowed to move anything and losing the
line would shift the whole form up by its height at the first tap of the pass.
With answers stored, all three are folded and the results are near the top:
coming back is a glance, not a re-run. A question that was never answered folds
to `Any` and `Choose`, whether it was skipped, left alone or open when the list
was asked for, because an unanswered question filters nothing and `Any` is the
honest word for that. Asking for the list with nothing answered at all is
allowed and leaves three `Any` rows over the whole catalogue.

With everything folded there is no `Clear` on the screen, which is right:
`Clear` belongs to the question it clears and is one tap away on that
question's row. `Start over` is the only thing that opens a question without
being told which, and that is what it says it does. It clears the answers and
the pad toggle and opens question 1, so the form goes back to 518px and the
intro line comes back, which is the first visit again. Folding does make it
easier to reach, because it brings the bottom of a short page on to the screen:
measured at 390x667 with four charts, `Start over` sits at y=573 after the
fold, where before it was off the bottom, and the question it opens then puts
the `Music` row under the finger. Pressing `Start over` twice is not a gesture
anyone makes by accident, and the second press only opens a question.

One bar is pinned to the bottom of the viewport, 56px plus the safe area,
carrying the live count and one tap between the list and the form: `See them`
until the results heading is reached, `Change answers` after it. That is the
answer to the owner's complaint. The bar goes away when the page does not
scroll and in landscape, where the count is a heading anyway, and it stands
down while the count heading is on the screen, so the same number is never
shown twice.

`See them` and `See the charts` are one intention said twice, so they do one
thing: fold every question and go to the count heading. `Change answers` is not
the same intention and does not fold anything; it is a scroll back to a form
that is already three rows. Where the two go apart is only in how often they
are reachable. Measured at 390x844, the count heading never sits lower than
y=745, and the bar stands down while the heading is between the app bar and the
bar itself, so `See them` never appears at that height and `See the charts` is
the only way to ask. At 390x667 the heading is below the fold and `See them` is
there from the first paint, which is why both have to fold.

## No answers, partial answers, empty results

The count is a heading over the list, `12 charts`, and the same number is on the
bar, so a partial set is a normal outcome and the person watches it move. A
question is skipped by moving past it, on the footer button that reads `Skip
this question` while nothing is chosen, and leaving a question folded skips it
too. `Clear` in the footer is the way back to no answer, which tapping the
chosen option again also does but nothing on the screen said. No answers at all means the
whole catalogue in the finder's order, under the line `Every chart, easiest
first.`

An empty result is never shown for a set of answers. Drop answers in a fixed
order, genre first, then focus, until the list has charts, and say what went in
the line above it:
`Nothing yet in funk at your level, so here is everything at your level. Easiest first.`
The two ways the list can still be empty are not answers, so they read as what
they are: with the pad toggle on, `Nothing in the library for a pad yet.` and
`Show every chart`; with no catalogue at all, `No charts to practice yet.` and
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
library keeps its search field and its chip row, and the finder writes neither
of them. Two audiences for one catalogue: the filters are for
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
off the URL: the catalogue was 23 charts when this was decided (47 in the
library on 8 September 2026) and a taxonomy label in a hash query is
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
5, 1, 0, 0 across the four bands to 9, 8, 7, 4 (measured at 23 charts; at
today's 47 it is 18, 19, 13, 4). `Reading music` filtered on
`kind: ["exercise"]`, which exactly one chart carries, and that chart is
mis-tagged; filtering on single voice notation is the right rule anyway and
returns 11 (at 23 charts; 29 of today's 47, and 27, 17, 2, 1 across the bands).

Add to `terms`:
`"fill": "a short break where you leave the beat and play across the drums"`.

Retag `packages/chart-schema/fixtures/catalogue/1-ride-beat-hihat-foot.chart.json`
from `"kind": "exercise"` to `"kind": "groove"`. It is a groove. Done; and the
teacher's lesson sheet was retagged the same way under M3-25 on 8 September
2026, so no chart in the catalogue is `kind: exercise` now and the library's
Exercises chip went with it.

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
- [x] M3-12 Practice finder on one screen: the questions in an accordion above the results, where selecting an answer and moving on are two separate taps | done 7 September 2026, commits 8ad9348 and 1c6e107 | frontend dev
- [x] M3-13 Practice finder: asking for the list folds every question, so the results get the screen and the form above them is three rows | done 7 September 2026, commit 4602169 | frontend dev

The two ids above are this brief's own and collide with the backlog's M3-12 (a
reference document is not a chart for a student) and M3-13 (ask for a chart
title once). The two finder stories were never given backlog ids; they shipped
under the three commits named, and the backlog's M3-12 and M3-13 are different
work. Read the ids here as local to this brief.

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
- Choosing an answer changes the results and nothing else: the question stays
  open with the same three parts in it, the card that was tapped is still there
  with `aria-pressed="true"`, the other two questions stay folded, and the intro
  line stays where it is.
- One question is open at a time, and only the footer button moves the flow on:
  it reads `Skip this question`, `Next: what to work on`, `Next: what music` and
  `See the charts` in those four cases, it folds this question to its row and
  opens the next one whether or not it was answered. Opening a folded row folds
  the others, and `Clear` leaves the question open with no answer.
- Asking for the list folds every question: `See the charts` on the last
  question and `See them` on the bar both leave no question open, three summary
  rows in taxonomy order carrying the answers given, focus on the count heading,
  and the answers untouched on the device. A question that was open and
  unanswered folds to `Any` and `Choose` like any other. Tapping a row after
  that reopens it with its answer still chosen.
- The page moves only when what the control named is not on the screen: opening
  a question that is already in view does not scroll, and neither does asking
  for the list once the fold has brought the count heading up. It does scroll
  when the count heading is below the fold, and it puts the folded rows back
  under the app bar when the fold has left them clipped behind it.
- `Clear` is not on the screen while everything is folded, and `Start over`
  still clears the answers and the pad toggle and opens question 1.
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
  toggle is on, and `No charts to practice yet.` otherwise.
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
  of the question that opens, to the footer button beside a `Clear` that has
  gone, and to the results heading on `See the charts` and on `See them`, which
  is where a keyboard user lands once the questions are rows. Every move passes
  `preventScroll`, which is asserted, so a tap never scrolls the page out from
  under the finger.
- One visually hidden `role="status"` region carries the count and the results
  line, held back about 300ms so two quick taps are one announcement. The list
  is never a live region.
- The bar carries the count and reads `See them` until the results heading is
  reached and `Change answers` after it; it is not rendered when the page does
  not scroll. `See them` folds exactly as `See the charts` does; `Change
  answers` folds nothing and only scrolls back to the rows.
- Signed out throughout; no horizontal scroll at 390px, screenshot in the pull
  request.

Out of scope: removable chips on the results, saving a finder pass as a library
view, and the new catalogue charts.

## The next slice

Done. Shipped in catalogue batch 3 (7 September 2026: six charts for the genres
the library had none of, and the teacher's pass over the fourteen new charts)
and batch 4 (8 September 2026, M3-23 to M3-26: the money beat on its own, an
eight-bar phrase with fills, the level 1 and 2 fills, the pad ladder and the
retag of the teacher's sheet). Measured on 8 September: `Fills and breaks` is 5,
4, 2, 1 across the four bands, `Making it sound less stiff` 2, 7, 10, 6, `Faster
hands` 5, 6, 3, 1, and no level and focus pair is empty. The coach's remaining
wish list is M3-63 in the backlog.

As written:

The drum coach measured the catalogue against the finder and found the holes:
no jazz, no latin and no reggae; nothing with accents or ghost notes at level 1
or 2, so `Making it sound less stiff` returns nothing for the beginner most
likely to pick it; no fills at level 1; and one hands only chart, so the pad
toggle has almost no library. Eleven charts fill those, for the catalogue author
and a coach review, as their own slice.


## The questions as a picker card (M3-144, 18 September 2026)

The owner, after the filter sheet shipped: the wizard is hard to read and hard
to tell the questions apart, so give it the sheet's style.

They were three loose cards of equal weight, each question the same size as
every other, with the open one marked by nothing but an italic display heading.
Nothing said which one you were answering, and nothing tied the three together
as one set of three.

They are one card now, in the same classes the filter sheet uses, so one gesture
has one look and neither screen can drift from the other:

- `.picker` is the card, `.picker__row` a row, `.picker__ask` the question in a
  student's words under the row that names it in one word, `.picker__options`
  the answers, `.picker__option` an answer with its mark, its name and its hint.
  The sheet's own chrome, the scrim and the panel and the head and the foot,
  stays `filters`. Everything a drummer taps to choose something is `picker`.
- The open row keeps its place in the card, heavier and on the card's own
  background, with the question and the answers under it. Shut, it reads its one
  word and the answer in the accent colour.
- A dot where one answer is taken, a tick box where several are, which is the
  Music question and nothing else. The shape says it before a tap has to prove
  it.
- The row names are one word and the answers are a sentence, the other way round
  from the sheet, so on this screen the answer takes the width.

The accordion's scroll and focus discipline is untouched: the question heading
is still the focus target and still what the page measures itself against, now
under `.picker__ask`.


## The screen closes (M3-146, 18 September 2026)

`/find` is not a screen any more. The owner's reading, and it was the right one:
the wizard abstracts away the filter questions to make them easier, so it
belongs in the same dock and it should be setting the filters. M3-145 put the
questions in the sheet; this closes the screen behind them.

`apps/web/src/screens/Finder.tsx` and its tests are gone, and with them the
ranking engine they were the only caller of: `rankCharts`, `ownResults`,
`findCharts`, `resultsLine`, `ownCountLine`, `withOwnCount`, `answerGloss`,
`matchesOwn`, `chosenAnswers` and `startingOnly`. `finder.ts` keeps what the
library leans on: the questions from the taxonomy, `matchesAnswer`, `chartDrums`,
`PAD_ANSWER` and `GENRE_GROUPS`, which the chart screen's own tags use.

The path still works. `/find` and every one of the wizard's old routes land on
the library with the questions open, because they were linked from outside the
app and from drummers' own bookmarks.

### Where the four things on it went

On the drum-coach's ruling of 18 September:

- **The reason line.** Its ladder half died with the ladder. Its teaching half,
  the gloss that said what an answer looks for, is the hint under each answer,
  which is where it is read before the tap rather than after.
- **Other styles.** Died cleanly. It existed only because genre ranked rather
  than filtered, and nothing ranks now.
- **Start here.** Survives as a rule about the applied filter rather than about
  the first run: the first level answer alone, with nothing else set, puts the
  Your first month card at the top of the list. The library's first-run card
  could not carry it, because that card goes the moment a chart is opened and a
  drummer who is just starting is still just starting in week two.
- **Pad only, no kit.** Survives as the last row, `Playing on`, one choice of
  two. It is the one filter written to the device, on the ruling that the wrong
  music is a good evening and the wrong kit is a chart you cannot play a note
  of, and the price of that stickiness is that the head above the list says
  `pad only` in words rather than leaving it to the badge. It is also the one
  row read from the notation rather than from a tag.

### One row where there were two

`What it is` held a cataloguer's words for the kinds; `What to work on` holds a
student's words for the same charts. They are one row now, taking the six
answers, with tick boxes since it can only widen a list. A kind on the shelf
that none of the six names is offered beside them: the etude as `Longer written
studies`, the exercise as `Drills and exercises`. `workOnOptions` is tested to
reach every chart in the catalogue, which is what stops one going missing behind
the row.
