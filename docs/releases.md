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

The versions, in full: three named releases and one horizon list.

| Name | What it is | State |
|---|---|---|
| **Early access** | Everything live at barline.io today: read a chart, loop a bar, slow it down, find something to practice, keep your own charts, sign in and have it follow you | Shipped |
| **1.0 Hand it over** | The lesson loop closes: a teacher writes a chart and a student receives it | Shipped 8 September 2026 |
| **1.1 Practice that counts** | The app measures the practice that actually happens | Shipped 9 September 2026, 1.1.0 to 1.1.6, then 1.1.x fixes and small improvements to 1.1.17 |
| **2.0 Paper to phone** | A photo of a paper sheet becomes a chart, and writing is what you pay for | Named 11 September 2026, not started |
| **Later** | Named, not promised, no order yet | Later |

Four buckets is as few as this work honestly needs. Two would force the practice
work into 1.0 and make 1.0 never ship; five would mean naming a release for
plumbing.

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
- M3-22 One offer to sign in, once there is something worth keeping (a small enhancement after 1.1)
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

### 2.0 Paper to phone (named 11 September 2026)

**Write a beat**
- M3-7 Photo import spike (the first reading is in `docs/photo-import-spike.md`; the spike now leads straight into M3-121)
- M3-121 A photo of a paper sheet becomes a chart, for one account while testing (the owner's, by an allow list held in the API's environment, never in the repo)
- M3-9 Tag your own charts, by asking almost nothing (moved in from the 1.1 small enhancements on the owner's call)

**Hand it to someone**
- M3-22 One offer to sign in, once there is something worth keeping (moved in from the 1.1 small enhancements on the owner's call)

**Under the hood**
- M3-52 One entitlement flag on an account, then M3-53 Take payment: the subscription, on the M3-47 decision that you pay to write and reading is free

### Later

- M3-x Organic reach after the testing period (Under the hood). One marker line, never sliced. Path routes, redirects and pre-rendered pages are a router rewrite for readers who do not exist yet.
- M3-59 Triplets in the editor (Write a beat). Split out of M3-17 on measurement: 8 charts carry a tuplet and exactly one, the shuffle, is blocked by nothing else, so it is worth less than its place in the old item suggested. Still wanted, because the shuffle and the 12/8 blues are month-two material. Moved off the public page's 1.0 list on 7 September, since leaving it there promised a release it is no longer in.

### Cut

- **M2-1 Postgres schema from the catalogue schema doc.** Delivered under the Supabase plan. Superseded with an unticked box, so it reads as open work when it is not. Tick it and close it.
- **M2-2 Accounts with email magic link.** Same: shipped as M2-20. Close the box.
- **M2-37 Teacher's picks.** Replaced by M3-27. A beginner handed a library this size does not need a badge on some of them, they need an order with a next at the end of each chart. Do not build both.
- **M2-39 Public user count.** A migration, a trigger, a security definer function and a threshold constant, to render a line that shows nothing under fifty users. With one teacher's class it may never render at all. The landing page is not a reason to build database plumbing.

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

### Later

Named so they are not forgotten and not promised: organic reach (M3-x). Photo
import of a paper sheet (M3-7) sat here until 11 September 2026, when the owner
named 2.0 and it became that release's point. Also sitting here without backlog ids, from the
teaching review: recording a pass from the phone, a printable PDF, a second sampled
kit, and grouping charts by student or lesson. The practice timer moved out of this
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

### 2.0 Paper to phone (named 11 September 2026)

In one line, a teacher photographs the paper sheet they already wrote, it opens
as a chart the student can loop and play, and writing is what Bar Line charges
for.

Done condition, in one testable sentence: 2.0 is done when you can photograph
a paper drum sheet with your phone and it opens as a chart you can correct,
name, loop and send. Sliced on 11 September 2026 in
`docs/2-0-paper-to-phone-brief.md`; the story that makes the sentence true is
M3-121.5, and its merge cuts 2.0.0, for the one account the photo is on for.

Named by the owner on 11 September 2026, after 1.1.17. The owner weighed 1.2
against 2.0 and chose 2.0: a version a drummer can feel, the way section 1
argues V1 had to be. Reading a chart from a photo is the thing the teacher asked
for at the first review (retyping sheets is what slows them down), and taking
payment is the model settled in `docs/pricing-and-the-free-tier.md`, so the two
belong to the same release: the paid side exists so the expensive thing can.

The two items that are the point are these:
- **M3-121 A photo of a paper sheet becomes a chart.** The spike (M3-7, first
  reading in `docs/photo-import-spike.md`) read eleven of twelve drum lines of
  the teacher's sheet exactly, cold. The build is the spike done properly: the
  photo goes to the API, the API asks a model, the answer comes back as a chart
  the validators accept and the editor can correct, and nothing is stored that
  the drummer did not keep. While it is being tested it is switched on for one
  account only, the owner's, by an allow list the API reads from its own
  environment; the address is never in the repo, and nobody else sees the
  button. Every call has a cost cap and a go line, the condition the product
  review set on M3-7.
- **M3-52 and M3-53, the subscription.** One entitlement flag on an account,
  then a checkout that sets it. You pay to write; reading stays free for
  everyone, signed in or not, on every decision in the pricing note. Photo
  import is outside the early access grandfather clause by that note's D3,
  since it costs money per use.

Riding along, on the owner's call of 11 September: M3-9, so a chart you wrote
or photographed turns up in Help me choose without a tagging chore, and M3-22,
one offer to sign in once there is something worth keeping, which a photographed
chart is.

2.0 does not include:
- Photo import for anyone but the owner until the testing period ends. The
  public page does not carry it until then; a promise of a feature one person
  can use is not a promise.
- Reading a photo into anything the chart schema cannot hold. A sheet with
  notation the engraver does not draw is refused with a plain reason, not
  half imported.
- Google sign in (M2-32), organic reach (M3-x), a second kit, a printable PDF.
  Later stays Later.
- Ads, on any tier, ever (D4).

The gates are the ones already written for the pieces: M3-47 is settled, and
M3-53's own disclosure (a checkout provider sets cookies and fingerprints the
device) goes on the privacy card before the checkout ships, on D5. The free
number of charts a free account may write is still open and is 2.0's to close.

The public page changes when the product owner has sliced the release, not
before: the two lines already under Building now (M3-9 and M3-22) stay, and the
photo and the subscription go up when there is something a visitor could try.

Opening the repo is not happening for now. The owner asked on 10 September 2026
whether to open source the project and settled it the same day: not at this
point. The shape that was worked out, if it ever comes back, was the engraver
and the chart schema as a separate MIT repo, keeping the app, the API and the
catalogue closed, and it would need a LICENSE file first, since the repo has
none and only `packages/engrave/package.json` claims a licence. Nothing is
filed and nothing is promised.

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
- M3-21 is "Every chart says where it is saved." M3-22 is not on the page: the
  half about offering to keep it for you was dropped in the pruning, and it
  belongs to 1.1 anyway.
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
the day early access ends. M3-47 is now decided and that date is what closes its
grandfather clause, so it is still unset on purpose. It belongs on the pricing note
rather than the roadmap.
