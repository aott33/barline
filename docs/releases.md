# Bar Line releases

The plan of record for what ships when, and the source the public roadmap page is
built from. Every open item in `docs/backlog.md` is assigned here to exactly one
release and one category, or to the Cut list. Proposed by the product-owner agent
on 7 September 2026 and accepted by the owner the same day.

Section 7 is the one to read before touching the public page: it says which items
appear, which are reworded, and which must never appear at all.

## 1. The ruling on V1

The reviewer is right, and I would sharpen it. A version number that a drummer
cannot feel is just a build number. "We did a security review and added a second
sign-in button" is not something a teacher would notice on a Tuesday; "you write
the beat at the lesson and the student has it before they get home" is. So V1 is
the release where the lesson loop closes. But sharing alone does not close it: a
chart that arrives called "New chart", with no line saying what to do with it,
written in the only two note values the editor can currently write, is half a
handover. V1 is therefore the release where a teacher can **write** what they
actually teach, **name** it, **say what to do with it**, and **hand it over**, and
the student can open it, read it and play it with no account and no signal. The
security review, the hosting tier and the promise behind "free during early
access" are gates on that release, not its content. Google sign in is a second
door into a room a learner can already walk into with a six digit code, and it
waits for the release that is about not losing your work.

The owner's V0 to V1 framing is right about one thing and I am keeping it: what is
live now is not 1.0, and should not be called it.

The versions, in full: five named releases and one horizon list.

| Name | What it is | State |
|---|---|---|
| **Early access** | Everything live at barline.io today: read a chart, loop a bar, slow it down, find something to practice, keep your own charts, sign in and have it follow you | Shipped |
| **1.0 Hand it over** | The lesson loop closes: a teacher writes a chart and a student receives it | Shipped 8 September 2026 |
| **1.1 Practice that counts** | The app measures the practice that actually happens | Shipped 9 September 2026, 1.1.0 to 1.1.6, then 1.1.x fixes and small improvements to 1.1.20 |
| **1.2 Your own charts** | The charts a drummer writes are as good as the catalogue's: duplicated, described, found, kept, and written in triplets | Shipped 16 September 2026 as 1.2.0, then 1.2.1 the same day with the Key's rests, dots, ties and tuplets, and 1.2.2 on 17 September with the first month as a list and Practice as the squares |
| **1.3 Find something to play** | Finding a chart is one sheet that asks in a drummer's words, and Help me choose is inside it | Shipped 18 September 2026 as 1.3.0, then 1.3.1 the same day keeping the filter across a trip into a chart |
| ~~**2.0 Paper to phone**~~ | ~~A photo of a paper sheet becomes a chart, and writing is what you pay for~~ | Cut 12 September 2026, never started. Photo import is out of the product, and the number is kept for the next step change |
| **Later** | Named, not promised, no order yet | Later |

Four buckets was as few as this work honestly needed at the time. Two would have
forced the practice work into 1.0 and made 1.0 never ship; five would have meant
naming a release for plumbing. 1.3 was named on 18 September 2026 when the batch
after 1.2.2 outgrew a fix number, which is the same test 1.2 was named on.

Update, 8 September 2026: 1.0 shipped, on the owner's call. Every item on its
list is done or was moved off it on measurement, and its done condition is true in
the app. The one gate still open, the hosting tier (M3-42), the owner released from
the list: the tier moves to Pro in November after a couple of months of one
person's testing, and until then the risk is that person's own history, not a
class's. The public page now has three buckets, Shipped, Building now and Later,
because nothing is filed after 1.1 until 1.1 ships, and a Next heading with nothing
under it would be a promise. The hosting line came off the page with the release:
it was an internal note, and what a server does is not a thing a drummer can do.

## 2. Categories

Six, in a drummer's words. Every item carries exactly one.

1. **Write a beat** (the editor)
2. **Hand it to someone** (sharing, links, signing in, where a chart lives)
3. **Charts to play** (the catalogue)
4. **Practice that counts** (history and the week)
5. **Reading it at the kit** (what the page shows, and whether it opens with no signal)
6. **Under the hood** (security, hosting, tests, tidying; mostly not for the public page, see section 6)

## 3. Every open item assigned

Cut after this plan was written: **M3-45 tempo ramp**, on the owner's call on 7
September 2026. Not useful at the moment, and it goes back on the list if it comes
up in practice. It was inherited from the product spec rather than asked for, and
the framing that reached the roadmap was something the app cannot do: a pass is the
transport wrapping round, not the drummer playing.

### 1.0 Hand it over (shipped 8 September 2026)

**Write a beat**
- M3-13 Ask for a chart title once, on the first save (shipped 7 September, with M3-10)
- M3-10 What Save does in the editor (shipped 7 September: Save is a state, not a word that fades)
- M3-14 A teacher's line of instruction on a chart (shipped 8 September)
- M3-5 Editor, second cut: meters, repeats, and copy a catalogue chart (shipped 8 September; opening your own chart already worked and left the title on 7 September)
- M3-17 The beginner marks and sticking in the editor (re-scoped on measurement 7 September; triplets split out as M3-59, two voices as M3-60)
- M3-60 Two voices in the editor: hands on up stems, feet on their own (shipped 7 September, the largest single unlock in the catalogue)

**Hand it to someone**
- M3-6 Share a chart with one link (shipped 7 September)
- M3-16 A share link carries the tempo and the loop (shipped 7 September)
- M3-51 Save a chart that arrived by link into your own charts (shipped 7 September)
- M3-21 My charts says where a chart lives (shipped 8 September)

**Charts to play**
- M3-23 The money beat, level 1, on its own (shipped 8 September)
- M3-24 An eight-bar phrase with a fill in bars 4 and 8 (shipped 8 September)
- M3-25 The teacher's lesson sheet is a groove, not an exercise (shipped 8 September)
- M3-26 Catalogue batch 4: depth at level 1, especially fills (shipped 8 September; the coach's remaining wish list is M3-63, which is not 1.0)

**Reading it at the kit**
- M3-18 Beginner charts open the way the reference render looks (shipped 8 September)
- M3-44 The app opens with no network (shipped 7 September)
- M3-106 Tune the timing of the counting voice and the screen by ear (filed and shipped 9 September as 1.1.1, in the 1.1 list on the owner's call)

**Under the hood**
- M3-39 Security review, scoped to everything since the last one (GATE, done 8 September: one blocking finding, fixed with it; M3-67 and M3-68 before a class is invited)
- M3-42 The Supabase tier (was a GATE; released from 1.0 by the owner on 8 September, the tier moves in November 2026)
- M3-47 What free during early access means, in writing (GATE, SETTLED 7 September 2026)
- M3-28 A write the account will never accept is dropped, not retried forever (GATE, done 7 September)
- M3-41 A body size cap before validation on the API (shipped 7 September)
- M3-31 A sign-in link renders the app even when the account service is slow (shipped 8 September)
- M3-36 A chart that stops validating does not vanish in silence (shipped 8 September)
- M3-29 The client checks a chart against the schema, not a shape guess (the schema's bounds shipped 8 September; the validator itself is not 1.0 on the general review's verdict)
- M3-34 Every fixture engraves at three widths (shipped 8 September)
- M3-43 Bring the backlog and the changelog up to date with what shipped (done 8 September)

### 1.1 Practice that counts (shipped 9 September 2026)

**Practice that counts**
- M3-20 Your practice across every chart, one screen (shipped 9 September)
- M3-19 I practiced this today, one tap (shipped 9 September, on the coach's wording ruling of the same day)
- M3-49 A practice timer with a target in minutes (moved up from Later on 7 September 2026: 1.1 is where practice gets counted, and the timer is how minutes exist at all; shipped 9 September, target 10 minutes by the coach's ruling)
- M3-55 What your tempo did, per chart (half shipped 9 September inside M3-50's own sentence; the per-chart list is Later)
- M3-50 Your last eight weeks as squares, off by default (the coach ruled on 7 September: build with conditions, the year view refused as a landing view, no streak counters, and the window is the biggest single lever; shipped 9 September as 1.1.6 on every condition, and 1.1 closed with it)

**Hand it to someone**
- M3-22 One offer to download everything, once there is something worth keeping (a small enhancement after 1.1; rewritten 12 September 2026, because signing in no longer saves anything under D6)
- M2-32 Sign in with Google (moved to Later by the owner on 9 September 2026)
- M3-40 Decide the Supabase auth flow before Google sign in is enabled (GATE on M2-32, settled 7 September: PKCE)

**Write a beat**
- M3-9 Tag your own charts, by asking almost nothing (a small enhancement after 1.1)

**Charts to play**
- M3-27 An ordered first month, not a curated list (shipped 9 September as Your first month, twelve charts in the coach's order)
- M3-48 Tap a word you do not know and read what it means (shipped 9 September as Drum words, 1.1.3, the tap itself cut)

**Under the hood**
- M3-96 Update from the menu when a new build is waiting (shipped 9 September)
- M3-30 CI fails when the schema, the TypeScript types and the Pydantic models drift apart
- M3-32 Split settings.ts into one file per store
- M3-33 A small browser suite for the measurements jsdom cannot make
- M3-35 The adapter's error mapping is tested against real PostgREST replies
- M3-37 A linter for TypeScript
- M3-38 A check that the deployed database is at the migration the code expects
- M3-46 Bring the drum-coach's memory file up to date

### 1.2 Your own charts (shipped 16 September 2026)

Named by the owner on 16 September 2026 when the batch after 1.1.20 outgrew a
fix number. Everything in it is about the charts a drummer writes.

- M3-126 Duplicate a chart (shipped 15 September)
- M3-128 What you sent, and when (shipped 15 September, corrected the same day so a closed share sheet does nothing)
- M3-22 One offer to download everything, once there is something worth keeping (shipped 15 September)
- M3-9 Tag your own charts, by asking almost nothing, in four slices: the limbs on save (1.1.20), your charts in Help me choose, what a chart is and what music, the subdivision on save (shipped 15 September)
- M3-114 The app never says the timer belongs to one chart (shipped 15 September)
- M3-129 The timer's reset arrow says start over while it ends the session (shipped 15 September)
- M3-59 Triplets in the editor (shipped 16 September, moved up from Later on the owner's call)
- M3-135 Your first month as a list, and where every list lives (shipped 17 September as 1.2.2)
- M3-136 The practice screen is the squares, not a list of days (shipped 17 September as 1.2.2, on the owner's report)

### 1.3 Find something to play (shipped 18 September 2026)

Named by the owner on 18 September 2026 when the batch after 1.2.2 outgrew a fix
number: a drummer's first move in the app works differently, and a screen went.
Everything in it is about finding a chart to play.

- M3-138 The site has no icon in a search result, and the wrong name (shipped 18 September)
- M3-139 The library's top row, and where a chart lives (shipped 18 September)
- M3-140 The filter sheet, with Help me choose inside it (shipped 18 September)
- M3-143 Where a chart lives goes into the sheet (shipped 18 September, on the owner's question about two controls narrowing one list)
- M3-144 Help me choose gets the sheet's card (shipped 18 September, on the owner's report that the questions were hard to tell apart)
- M3-145 Help me choose becomes a view in the sheet, writing the filters (shipped 18 September, on the owner's reading that the wizard is the filters in a student's words)
- M3-146 What it is and What to work on merge, and the finder screen closes (shipped 18 September, on the drum-coach's ruling)
- M3-150 The library forgets the filter the moment you open a chart (shipped 18 September as 1.3.1, on the owner's report within the hour of 1.3.0)

### 2.0 Paper to phone (named 11 September 2026, UN-NAMED 12 September 2026)

Cut on the owner's decision. M3-7 and M3-121 are in the Cut list below. M3-52 and
M3-53 move to Later, on a thin paid box rather than on anything about the editor. M3-9
and M3-22 shipped in 1.2. The number 2.0 is still kept for the next step change.

### Later

- M3-x Organic reach after the testing period (Under the hood). One marker line, never sliced. Path routes, redirects and pre-rendered pages are a router rewrite for readers who do not exist yet.
- M3-131 Per-beat triplets and the sextuplet grid (Write a beat). Filed 16 September 2026 when M3-59 shipped triplets as a whole-bar grid: a straight bar with one triplet beat, and a 1/24 grid, are a different shape of grid.

### Cut

- **M2-1 Postgres schema from the catalogue schema doc.** Delivered under the Supabase plan. Superseded with an unticked box, so it reads as open work when it is not. Tick it and close it.
- **M2-2 Accounts with email magic link.** Same: shipped as M2-20. Close the box.
- **M2-37 Teacher's picks.** Replaced by M3-27. A beginner handed a library this size does not need a badge on some of them, they need an order with a next at the end of each chart. Do not build both.
- **M2-39 Public user count.** A migration, a trigger, a security definer function and a threshold constant, to render a line that shows nothing under fifty users. With one teacher's class it may never render at all. The landing page is not a reason to build database plumbing.
- **M3-7 and M3-121, photo import.** Cut 12 September 2026 on the owner's decision, after being built and tested rather than on paper. The spike read eleven of twelve drum lines exactly, the build was switched on for the owner's account, real sheets were photographed, and it came back out in PR 84. The workshop that followed found the reading was never the weak part: four separate losses sat between the model and the editor, all four were fixed, and the sheet still did not read reliably (`docs/photo-import-findings.md`). A commercial recognition engine was then evaluated and ruled out, because it does not support handwritten music and the teacher's handwritten sheets are the whole benchmark set (`docs/photo-import-opuscan.md`). Chart import of any kind is now out of the product, which also closes the MIDI, MusicXML and Guitar Pro paths for good rather than leaving them unplanned. Two findings outlive the feature and are not cut with it: a reader of any page should answer the chart format rather than the editor's grid, and the pickup bar needs `bar.pickup` in the format and the editor whatever reads the page, which no longer waits on a reader at all.

Two related cuts that are not top level ids, recorded so they are not rediscovered
as gaps: the `profiles` table named inside M2-17 is dropped on purpose (the email
lives in auth and no screen shows a name), and the three trailing drum-coach
wording passes inside M2-21, M2-24 and M2-27 are folded into the copy pass that
comes with M3-13 and M3-14 rather than carried as three fragments nobody will
schedule.

## 4. The three releases in detail

### Early access (shipped)

A drummer can read proper drum notation on a phone, loop the bar they
cannot play, slow it down, count out loud with it, find something to practice by
answering three questions, write their own beat, and sign in so their loops,
tempos, favourites and practice days follow them to the next device. 47 charts
in the library, 45 of them the catalogue, plus the teacher's lesson sheet and the
ghost note example.

What early access does not include is the whole reason 1.0 exists: there is no way to give
a chart to another person.

### 1.0 Hand it over (shipped 8 September 2026)

In one line, your teacher writes the beat at the lesson, names it, writes what to
do with it, and sends you a link that opens with the right tempo and the right
bars looped, on your phone, in a garage with no signal.

The three items that are the point are these:
- **M3-6 Share a chart with one link.** Without this there is no release. A
  catalogue chart already opens from a link in a fresh browser; a chart a teacher
  wrote does not leave their account.
- **M3-13 Ask for a chart title once.** Three charts from one lesson are three
  rows reading "New chart". A chart with no name is a note to self, not a handover.
- **M3-17 Triplets and the beginner marks in the editor.** Month two is currently
  unwritable: no shuffle, no one drop, no first ghost note, no waltz. A teacher
  using the app for half of what they teach and paper for the rest soon uses paper.

Riding along are M3-10, M3-14, M3-5, M3-16, M3-21, the four catalogue items, the
two reading items, and the ten under the hood items. Every one of them is here
because a stranger is about to open a chart cold: the beginner defaults (M3-18),
the app opening with no signal (M3-44), a shelf deep enough to hold a beginner for
more than a week (M3-26), and a chart that never disappears without a word (M3-36).

Start with M3-13 and M3-10 together (one decision, one small change), then
M3-6, then M3-5 and M3-17.

1.0 does not include:
- Google sign in, or any second sign in method. The six digit code works.
- A teacher account, a class list, a student roster or any view of another person's
  practice. Sharing is a link, not a relationship.
- A week view of practice, or one tap practice logging. Both 1.1.
- Photo import of a paper sheet.
- Payment of any kind, or a free tier limit applied to anybody.
- Path routes, pre-rendered pages or anything aimed at search engines.

Two risks are worth naming. 1.0 is the biggest release on this page and everything after it is
smaller, which is what makes it 1.0. The editor pair (M3-5 and M3-17) is the part
most likely to run long, and it is the only place I would cut: if 1.0 slips, M3-17
moves to 1.1 and 1.0 ships with a teacher able to hand over first month material
only. M3-6 and M3-13 never move. The second risk is that the security review
(M3-39) finds work, which is why it starts early in the release and not the week
before it ships.

### 1.1 Practice that counts (shipped 9 September 2026)

In one line, you can see your whole week on one screen, and count the practice you
did with the phone on the music stand and Play never pressed.

The two items that are the point are these:
- **M3-20 Your practice across every chart, one screen.** A teacher reconstructing a
  student's week by opening charts one at a time is spending lesson time on
  admin. The rows already exist and are already summed across devices.
- **M3-19 I practiced this today, one tap.** Most beginner practice happens on an
  acoustic kit with the phone as a music stand, and today all of it counts as zero.

Riding along are M3-22 and M2-32 (two ways of not losing your work), M3-9, M3-27,
M3-96 (one tap to move to a new version instead of a cache clear), and the seven
under the hood items that are the tidying 1.0 will have earned.

Update, 9 September 2026: 1.1.0 shipped, on the owner's call. M3-20, M3-19 and
M3-49 are built, with M3-27 and M3-96 and the three follow-ups from the reviews
of the screens (M3-103, M3-104, M3-105), so the done condition is true in the
app. The product owner had recommended moving the rest of the list to the next
named release; the owner kept it in 1.1 instead, so the remaining items (M3-55,
M3-50, M3-22, M2-32 behind its gate, M3-9, M3-48 and the under the hood items)
ship as later 1.1 versions, and the public page keeps a 1.1 bucket under Building
now with those lines, its done line saying the main goal is in the app. The owner
also named the one thing to watch: how the all-charts screen reads with many days
logged, to be fixed after.

Update, 9 September 2026, later the same day: 1.1 is done, on the owner's call.
1.1.6 carries M3-50, built on every condition of the coach's ruling with the
coach's own copy, and the done condition has held since 1.1.0. Google sign in
(M2-32) is off the list and in Later, a second door into a room the six digit
code already opens. M3-55 is half delivered inside the squares' own sentence
and the rest sits in Later; M3-22 and M3-9 follow as small enhancements in
1.1.x versions without a named release; the under the hood items stay
internal. What comes after 1.1 is fixes and small improvements, not a named
release, and the public page says so under Building now.

1.1 does not include:
- Streaks, badges or scores. The practice screen's plain list is the standard
  and it stays. The one challenge, M3-50's year of practice as a grid of squares,
  the coach ruled on 7 September and it shipped on 9 September as eight weeks of
  squares under the list, off by default, with no streak counter of any kind and a
  sentence about tempo rather than minutes.
- Recording yourself from the phone microphone. Real project, storage and privacy
  attached, not a feature to bolt on here.
- Routines, that is a string of charts played through in order. It shares a
  mechanism with M3-27 and can follow it later.
- Any e-kit input or hit scoring.

One risk is worth naming. M3-19 and the pass counter can disagree, so the week view has to
show a hand logged day and a played day without one contradicting the other. That
was a wording decision for the drum-coach before the screen was built, and the coach
ruled on 9 September 2026: only a played pass knows a tempo, a tap is a claim and a
timer is a clock, so a tapped day reads "logged by hand", a timed day "12 min on the
timer", and a tap on a day with passes is absorbed because the passes prove it. Built
that day. M2-32 must not start before M3-40 is answered.

### 1.2 Your own charts (shipped 16 September 2026)

In one line, a chart you wrote is as good as one from the catalogue: you can
duplicate it and change one thing, say what it is and what music it belongs
to, find it in Help me choose beside the catalogue's answers, see when you
last sent it, keep a copy of everything after your first week, and write a
shuffle on a triplet grid.

Named by the owner on 16 September 2026, once the batch after 1.1.20 was
plainly more than fixes. The limbs and the counting grid are worked out from
the notes on save and never asked; the two things the notes cannot say, what
the chart is and what music, are two rows of chips on the chart screen; and
Help me choose reads all four, with your charts as their own section under the
catalogue's list, exempt from the level question only. Triplets came up from
Later on the owner's call, as a whole-bar grid in simple meters, and the
notation expert's rule for the counting grid retagged six catalogue charts on
the way. Two copy fixes rode along: the practice timer says whose minutes it
counts, and its reset arrow became a Stop button.

1.2 does not include per-beat triplets or a sextuplet grid (M3-131), sets of
charts (M3-127), or a corrected link updating a kept copy (M3-75). They wait on
the owner.

### Later

Named so they are not forgotten and not promised: organic reach (M3-x). Photo
import of a paper sheet (M3-7) sat here until 11 September 2026, when the owner
named 2.0 and it became that release's point. It was built, tested on real
sheets, taken back out in PR 84 and cut from the product on 12 September 2026.
It is not here any more and it is not anywhere: see the Cut list below. Four of these got ids on 12 September 2026, because they are what the paid plan
would be selling beyond storage and sync, and the owner will not charge for a box
that is mostly empty: M3-125 a chart you can print, which had been promised on the
public page since before it had an id (shipped 15 September 2026, as browser
print of one page fitted to A4 and Letter alike), M3-126 duplicate a chart and change one
thing, M3-127 sets of your own charts and a set in one link, and M3-128 what you
sent and when. The Later entry used to say "grouping charts by student", and the
wording went with the id: a set is a folder of your own charts with a name you
typed, never a roster. Still sitting here without backlog ids, from the teaching
review: recording a pass from the phone, and a second sampled kit. The practice timer moved out of this
list into 1.1 on 7 September 2026. Joined on 9 September 2026, when 1.1 closed:
Google sign in (M2-32, its gate M3-40 already settled), and the rest of M3-55, the
per-chart line of what your tempo did. Also M3-111, a target in passes beside the
timer's target in minutes, filed by the owner on 9 September as a small enhancement
after 1.1: the practice controls' next candidate, not a release. It is deliberately
not on the public page, on the owner's call of 10 September: the two lines under
Building now (M3-9 and M3-22) are groomed items with a decided shape, and M3-111
had three open questions about how it works, so it goes up when the coach and
the product owner have sliced it. All three were answered later the same day: the
owner ruled that it replaces the timer rather than sitting beside it, and the coach
ruled the number, the words and what happens at the target, so the shape is decided
and whether it goes on the public page is the owner's to say. None of these
should be filed as stories until there is a named release to hold them, M3-111
excepted, since it is one row in a screen that already exists. M3-9 and M3-22
left this list on 11 September 2026 for 2.0.

### 2.0 Paper to phone (named 11 September 2026, UN-NAMED 12 September 2026)

**Cut. The release this was is gone, and the number is not spent.**

2.0 was photo import plus the subscription. On 12 September 2026 the owner
decided that photo import is out of the product, so the release lost the thing it
was named for. The history is worth keeping, because it was cut on evidence
rather than on a guess.

What happened, in order. The spike read a real sheet well, eleven of twelve drum
lines exactly and cold. The build went up behind an allow list for one account.
The owner photographed their own sheets, Bar Line refused them, and the same
photograph read almost perfectly in an ordinary chat window. So the reading was
never the weak part. Four losses sat between the model and the editor, each
hidden behind the last, all four were fixed in one morning, and the sheet still
did not read reliably (`docs/photo-import-findings.md`). The feature came back out
in PR 84. A commercial recognition engine was evaluated after that and ruled out,
because it does not support handwritten music and the teacher's handwritten
sheets are the whole benchmark set (`docs/photo-import-opuscan.md`).

**The number stays free.** 2.0 is not re-used for smaller work. Section 1's test
is that a drummer can feel the version, and that test works in reverse: a 2.0
that turns out to be triplets and a code on the screen teaches people that the
numbers mean nothing. Keep it for the next step change.

**What the subscription does now.** M3-52 and M3-53 move to Later rather than
into the next release, and the reason is that there is not yet enough in the paid
box to charge for. What photo import carried was the moral argument for charging,
a cost per use, and with it gone the bills left are flat.

An earlier draft of this section blamed D3, the grandfather clause, and that was
wrong. D3 was struck on 12 September: the owner had already withdrawn the early
access commitment on 10 September, so nothing is promised permanently to existing
accounts and there is no class of user who could not be asked to pay. The reasons
to wait do not need it. Four of the six paid features are unbuilt. Storage cannot
be sold honestly until the database tier has backups, because the current one has
none. One person writes charts, so a free allowance set now would be a guess. And
the privacy card needs the checkout provider sentence before payment goes live,
per D5.

**What the paid axis is, when it returns.** The count of charts stored in an
account, never editor capability. Three reasons, and the first settles it. A
paywall on the editor cannot be enforced: the editor ships in the bundle and a
shared chart travels in the link with no server of ours involved, so the wall is
a client-side flag in front of a client-side feature, which is the theatre the
pricing note already rejected when it killed the catalogue cap. The one place a
wall can stand is the API's write to the `charts` table. Second, a capability
split contradicts D2's own sentence, which says a free account writes a small
number of charts rather than none. Third, there is no full editor to sell: what
shipped is a deliberate first cut, scoped as the minimum a teacher needs, and
every available split removes something this plan has already argued a beginner
chart needs, so it would downgrade the chart a student reads rather than withhold
a luxury.

**The next release is not named, and no number is claimed.** The owner has not
settled it as of 12 September 2026, so nothing below is assigned and nothing is
promised. What follows is the strongest candidate and the reasoning for it, to be
accepted, changed or dropped.

That candidate is triplets (M3-59) as the lead. It is already on the public page
as "Triplets, so you can write a shuffle", so it promises nothing new, and a
teacher who could not write a shuffle or a 12/8 blues could. Around it: M3-63
catalogue batch 5, M3-116 the code so a chart is handed over in the room, M3-75
so a corrected link updates the copy the student kept, and M3-9 and M3-22, which
are already public under Building now.

The honest case against it is that it would be smaller than 1.0 and 1.1, and the
brief for M3-59 measures its catalogue value as modest. Its value is on the
writing side, which is the side the paid plan is about, so it is a reasonable
place to spend a release whether or not it gets a number of its own.


**Three things the dead photo work leaves behind**, none of which needs a reader
and all of which are filed rather than lost with the photo docs: `bar.pickup` on
bar 1 (M3-122), an `art` value of `buzz` so `tremolo` means measured (M3-123),
and `simile` able to say two or four bars (M3-124).

## 5. What is already true but unnamed

The live app has no version label anywhere, and the honest retrospective label is
one word, not a series: **Early access**. Everything from the first engraved staff
to the finder is one continuous thing that only one small group of people has used.

Do not retrofit version numbers to the past. Carving M1, M2 and M3 into 0.1,
0.2 and 0.3 would be invented tidiness: a version number is a promise made to the
people who were there, and for those builds nobody was. The dated changelog at the
foot of `docs/backlog.md` is already the honest history, written in sentences a
drummer can read, and it is better than a number would be. Done, 7 September: the
roadmap page's Shipped section carries sentences and not ids or versions ("Read
proper drum notation on a phone.", "Write your own beat on your phone, and name it
when you save it.", "Sign in and your practice follows you to your other devices."),
under the release name Early access.

One thing proposed here was built later, on 8 September with the release record:
the menu footer carries the version a phone is running ("Bar Line 1.0.0", read from
`apps/web/package.json`), so a student reporting a problem can say which app they
have. `CHANGELOG.md` at the root is the release record, newest first, in a drummer's
words, and says how a version is cut: 1.0.x for a fix to 1.0, 1.1 for the next
named release here. The only date in the app is still the roadmap page's Last
updated stamp.

## 6. The gates

A gate is not a feature. It is a condition that has to be true before a release is
allowed out, and it does not appear as a card a visitor can look forward to. Named
here because a gate that is not named gets skipped.

**Gates on 1.0**

- **M3-39 Security review, second pass.** 1.0 is the release where a document one
  person wrote is opened by another person, so the sharing path is new attack
  surface on top of five things that widened since the last review: a second public
  origin holding the service role key, an unauthenticated and unbounded validate
  endpoint, user written documents rendered through the engraver, a file import
  path, and a larger public surface. The scope list is already written in the
  technical review. Do not start cold, and do not leave it until the last week.
- **M3-42 The Supabase tier. DEFERRED by the owner on 7 September, revisit
  November 2026.** This was M2-16's own stated condition and it has arrived. A
  paused free project is a student who signs in and finds nothing, and no story
  anywhere describes what the app shows in that state. 1.0 invites a class of
  students onto their own history; do not do that on a plan that sleeps. The owner
  will test alone on Free for a couple of months and move to Pro after that, which
  keeps this a gate on 1.0 rather than on today: the risk while it is deferred is
  one person's own testing, not a class. Free pauses a project after one week of
  inactivity and carries no backups; Pro is $25 a month. Capacity is not the
  deciding factor at either tier. **Released from the 1.0 gate list on 8
  September 2026**, when the owner called 1.0 ready: the tier still moves in
  November, and the line about it came off the public page as an internal note.
- **M3-47 What free during early access means. SETTLED 7 September 2026.** You pay
  to write, reading is free. The whole catalogue stays free for everyone, signed in
  or not; a free account writes a small number of its own charts; grandfathering is
  bounded by when early access ends rather than by a headcount; no ads, ever. The
  spec's free tier limits (15 charts, 5 imports, 7 days of history) are overturned,
  not deferred: charts are compiled into the bundle, so capping the catalogue is
  theatre anyone can read past in devtools, and capping a student's own history is
  the worst available first impression. The decision, the rejected alternatives and
  the copy are in `docs/pricing-and-the-free-tier.md`. The landing and menu copy
  shipped with it. What remains is not a gate on 1.0: how many charts a free
  account writes, and when early access ends. Both are the owner's, and both are
  better answered after watching a month of real writing.
- **M3-28 A permanent refusal is dropped and reported, not retried forever.** Filed
  as a finding, behaves like a gate: an account at its row cap blocks its own queue
  permanently and silently, while showing an ordinary waiting state. 1.0's promise
  is that what you write reaches the other person's phone.

**Gate on 1.1**

- **M3-40 The Supabase auth flow. SETTLED 7 September 2026: PKCE.** The client was
  on the implicit flow, which puts tokens in the URL fragment; an external
  provider's redirect would not have passed through the emailed link's device
  binding. Decided and shipped ahead of M2-32 and on its own, so a break in the
  emailed link path is attributable. The exchange now needs a verifier the device
  stored when it asked, so the device binding is enforced by the flow itself. One
  thing still outstanding before Google: a real sign-in test on a preview, which
  no test in the repo can stand in for.

Two decisions block nothing and should still be written down: who the first
users are and roughly how many (it is what settles M2-39), and the `profiles`
table being dropped on purpose. Decider on both: the owner.

## 7. What should not be on a public page at all

**Belongs on the page as it stands, in a drummer's words already**

M3-6, M3-13, M3-14, M3-16, M3-17, M3-5, M3-23, M3-24, M3-26, M3-27, M3-19, M3-20,
M3-48, M2-32. These are already written as things a person can do and need no
translation.

**Belongs on the page, reworded**

As built on 7 September, and pruned the same day so the page says the thing rather
than the argument behind it (`apps/web/src/screens/Roadmap.tsx`):

- M3-18 is "Beginner charts open with the counts and the drum names showing."
- M3-44 is "Once you have opened it, it works in a garage with no signal.", under
  Shipped since 7 September. The first draft said "opens and plays with no signal",
  which is not true of a first visit and cannot be, so the line names the boundary.
- M3-21 is "Every chart says where it is saved." M3-22 was not on the page when
  this was written, because the half about offering to keep it for you was
  dropped in the pruning. It went up later under Building now, and on 12
  September 2026 its line changed from offering to sign in to offering the
  download, for the reason in its brief.
- M3-25 is part of the catalogue line, not a card of its own. Nobody outside the
  repository knows what a kind tag is.
- M3-36 and M3-31 are not on the page. The trust line proposed for them was cut
  with the rest of the framing, and the page's tests now forbid any line about
  internal work rather than asking for a softer one.
- M3-42 was one line under Building now, "Hosting that cannot pause while a student
  is signed in.", with no heading, until 1.0 shipped on 8 September; the owner had
  it removed as an internal note, and a test now keeps the words hosting, pause and
  server off the page. M3-39 is not on the page at all: the line saying
  a review happens was cut on 7 September as a worry a visitor did not have. The
  tests keep every backlog id and the wording of the under the hood items (the
  endpoint, the caps, the queue) off the page; the word security is simply not
  there. There is no Trust heading.
- M3-47 does not belong on the roadmap at all, it belongs on a short pricing note
  linked from it, because it is an answer rather than a plan. Settled on 7
  September; the answer is in `docs/pricing-and-the-free-tier.md`, and there is
  still deliberately no pricing note and nothing linking to one, because the
  feature list a paid tier withholds cannot be written until 1.0 is.

**Should not appear anywhere public**

M3-28, M3-29, M3-30, M3-32, M3-33, M3-34, M3-35, M3-37, M3-38, M3-41, M3-43,
M3-46, M3-x, and M2-39 (cut anyway). Splitting a 1215 line file, adding a linter,
a CI drift check and golden renders are the price of the work, not the work; a
visitor reading them learns that the team talks to itself in public. M3-41 is the
important one on that list: a public card saying "add a size cap to the
unauthenticated validate endpoint" is a description of how to attack the service.
It ships silently.

There is no line for the category at all. The first draft carried one sentence saying
some of the work is plumbing and does not get cards; it was deleted on 7 September
rather than shortened, because the right way to keep internal work off a public
page is to leave it off, not to write about leaving it off. A test fails if the
words plumbing or tidying come back, and another fails if any of the ids or the
wording above reaches the page.

## 8. Dates

There are no dates on the page. A small team shipping fast will beat its own estimate
half the time and miss it badly the other half, and a public roadmap is read as a
promise by exactly the people you least want to disappoint, which here is one
teacher and their students. The page says outright that the order and the list can
change, which is the same admission a date would quietly break.

What replaces them, so the page does not read as vague, is four things:

1. **Order, stated as fact.** Three sections since 1.0 shipped, four while it was
   being written: Shipped, Building now, Later, not promised. A visitor learns the sequence, which is the thing they actually want
   to know, and the sequence is true.
2. **A done condition per release, in one testable sentence.** "1.1 is done when
   you can see your whole week of practice on one screen, and log the practice you
   did with Play never pressed." A visitor can check that themselves by trying it.
   1.0's was "a teacher can write a chart, name it, and send a link a student can
   open with the tempo and the loop already set", and it came true on 8 September
   2026. That is stronger than a month, because a date tells you when to look and a
   condition tells you what you are looking for.
3. **A last updated date on the page, and only that one date.** The page carries
   "Last updated 8 September 2026" in its footer, and a test ties the date to a
   fingerprint of every word on the page, so changing the copy without moving the
   date fails the suite. There is no link to the changelog: the changelog lives in
   this repository and names backlog ids, and the page's tests keep the word off
   it. A page updated last week is not vague; a page with an untouched date from
   four months ago is, which is the real argument for keeping the page short
   enough to update.
The done condition on the page is one sentence and stays one sentence. It ran to
three on 9 September, when 1.1 closed, and the two extra sentences said what the
bucket's own heading (Fixes and small improvements) says directly above them; at 253
characters it was double the longest other line on the page. Trimmed back on 10
September on the owner's call. The unslop text scanner reports the page clean either
way, which is the scanner saying what it says of itself: saying nothing at length is
the one tell a regex cannot see, so length is measured by eye against the rest of
the page.

4. **One sentence of honesty at the top.** The page carries the short form, chosen
   on 7 September 2026 when four paragraphs of framing were cut to two lines:
   "Made by a small team. Roughly this order, no dates, and it changes when we
   learn something." followed by "A tick means it is in the app now." A test holds
   the two under 200 characters together. The longer wording the owner first
   approved ("we will do our best to ship what is on this page, but it is not a
   promise ...") was the draft this replaced; the earlier draft before that said
   one drummer, and the site speaks as a team.

The only place a date is worth writing is the one the owner controls completely:
the day early access ends. It is still unset on purpose. It no longer closes a
grandfather clause, since D3 was struck on 12 September, but it is the one date
the owner controls and it bounds any price meant for new accounts only. It belongs on the pricing note
rather than the roadmap.
