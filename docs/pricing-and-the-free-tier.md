# Pricing and the free tier

The decision behind gate M3-47. Written 7 September 2026. Decider: the owner.

**One line: you pay to write, reading is free.**

That sentence is the whole model. Everything below is what it means and what it
rules out.

---

## 1. The five decisions

**D1. The free tier is reading.** The whole catalogue, every chart, for everyone,
signed in or not, permanently. Not a sample of it, not fifteen of them.

**D2. The paid tier is writing.** Writing your own charts and sending them by
link. A free account can write a small number of its own charts; the number is
not fixed here, and the cap is on charts you write, never on charts you read.

**D3. ~~Grandfathering is bounded by time, not by headcount. Anyone signed in
before early access ends keeps everything Bar Line does at that moment, free,
permanently. Features built later that cost money per use, photo import being the
one that exists, are outside it.~~**

**STRUCK 12 September 2026 by the owner.** There is no grandfather clause. The
number stays so the references to it elsewhere still resolve, and so nobody
reinstates this by accident.

It was already dead in substance and nothing had reconciled the two halves of
this document. On 10 September the owner withdrew the commitment in their own
words, recorded in section 4: "remove the early access commitment for now. I
don't want to put myself in a box", and that section says plainly that the
permanent-free promise "is a decision the owner has not made". Every early access
line came off the app the same day. This decision sat here for two more days
saying the opposite, and on 12 September it was read as live and used to argue
that a subscription was unsellable. It is struck rather than revised so that
cannot happen again.

What this changes: nothing is promised permanently to the accounts that already
exist, so there is no class of user who could not be asked to pay. The reasons
not to charge yet are the ones below that never depended on this clause. One
trace survives in public, a line inside the shipped 1.0 section of
`CHANGELOG.md`, which is published as those release notes; rewriting a shipped
section is the owner's call.

**D6. What the paid side is, decided 12 September 2026 by the owner.** Three
things: charts stored in an account, syncing between devices, and the practice
record following you. Practice data is on the paid side with the rest, settled the
same day, so loops, tempos and practice days are kept by the device that recorded
them and go no further without paying.

Everything else is free and stays free: reading the whole catalogue, the whole
editor with no feature held back, as many charts as you like written and kept on
the device, sending any chart by link, the practice record on that device, the
data download, and offline.

Two consequences worth stating out loud. A free account gains nothing over being
signed out, which is deliberate rather than an oversight, so signing in is only
for people who pay. And this supersedes D2's "small number of its own charts": the
free allowance for stored charts is zero, while writing on the device is
unlimited, because signed out is the complete product.

Not decided here: what it costs and what the paid plan is called. Both were
explored on a mockup and neither is settled.

**D4. No ads. Ever. On any tier.** Not a growth lever held in reserve.

**D5. Signing in expands what is stored, never who is watching.** Storing your
loops, tempos, favourites and practice days is the product working. Analytics,
funnels, third party pixels and session recording are a different thing and are
not covered by an account existing. If that ever changes, the promise changes
first, in public, on the privacy card, before the code ships. The line does not
get quietly deleted.

---

## 2. Who pays, and for what

A teacher writes charts at a lesson and sends them. That is the paid job, and it
is the one that needs doing every week.

A student opens the link, reads, loops, practices and keeps the chart. That is
free, and it needs no account. Sharing is a link, not a relationship: the link
carries the chart, so possession of the link is the grant. There is no class
list, no roster and no view of another person's practice, and there does not need
to be one for a student to get their teacher's charts at no cost. It is true by
construction rather than by a rule somebody has to maintain.

A student who wants to write their own charts, past the free allowance, pays the
same way the teacher does.

---

## 3. What this overturns

`docs/barline-product-spec.md` proposed the opposite and is now superseded on
this point. The proposal was a limited catalogue (15 charts), 5 stored imports
and 7 days of practice history on the free tier. All three are dropped:

- **The catalogue cap is dropped.** Charts are compiled into the app at build
  time by `import.meta.glob` in `apps/web/src/charts.ts`, so every chart ships
  inside the JavaScript bundle. A flag hiding some of them is theatre: anyone can
  read the lot from devtools. Making the cap real means moving the catalogue
  server side, which costs the offline story, adds an endpoint for the security
  review to cover, and makes the app slower for the people paying. It also
  contradicts D3, since locking charts later takes something away from the people
  who were told it would not be. And the practice finder would start returning
  results the reader cannot open, which turns the best teaching tool in the app
  into an upsell funnel.
- **The practice history cap is dropped.** A student's own history is the thing
  they came back for. Deleting it to sell it back is the worst available first
  impression.
- ~~**The import cap stays available as a lever** but is about cost rather than
  scarcity: photo import calls a model API and costs money per use, so it is the
  natural premium feature.~~ Gone with the feature on 12 September 2026. There
  is no import of any kind to cap, so the only lever left is the one D2 already
  names, the number of charts a free account may write.

The spec's line that the tempo ramp is subscription only is stale for a different
reason: the tempo ramp was cut from the backlog on 7 September.

---

## 4. The copy this decision produces

**Overturned 10 September 2026 by the owner, for the two lines about price.**
Every early access pricing line is off the app. The owner's words: "remove the
early access commitment for now. I don't want to put myself in a box." What was
on the landing page and in the menu made two promises at once, that today is
free and that signing in before a date nobody has set keeps it free
permanently, and the second one is a decision the owner has not made. The lines
below are what those places used to say, kept so the next person to write pricing
copy can see what was tried. D1 to D5 still stand as decisions; what changed is
that they are not on a public page while they are undecided in detail.

The Offer in the landing page's structured data went with them: `price: "0"` in
JSON-LD is the same promise as the sentence, made in the one place nobody would
think to look and read by search engines rather than people. The record keeps its
name, url, description, category and operating system.

The privacy lines are a separate promise and stay, in the landing footer and in
the menu, unchanged.

WAS on the landing page, replacing "Free while Bar Line is in early access. Early
users keep what they have.":

> Free while Bar Line is in early access. Sign in before it ends and everything
> Bar Line does today stays free for you. No ads, ever.

Landing footer, replacing "Nothing is stored about you unless you sign in. No
analytics, no tracking.":

> Nothing is stored on our servers unless you sign in. No analytics, no tracking,
> no ads.

The change from "about you" to "on our servers" is a correction. Signed out, the
app stores plenty on your device, and the old wording could be read as denying
it. The second sentence carries no "unless", on purpose, and that is D5 on the
page.

Menu, WAS, replacing "Free while Bar Line is in early access. Nothing is stored
about you unless you sign in.":

> Free while Bar Line is in early access. Nothing is stored on our servers unless
> you sign in.

The menu now carries the second sentence alone:

> Nothing is stored on our servers unless you sign in.

**There is still no pricing page and nothing links to one.** The feature list a
paid tier withholds cannot be written until 1.0 is written, and a placeholder
promise on a live page is worse than no link at all. This decision is what the
copy has to be true to, not a page to publish.

---

## 5. Why not the alternatives

**A headcount cap on grandfathering ("the first 500 accounts").** Rejected. It
fails the reader at the moment they are deciding, because a visitor cannot tell
whether they are number 400 or 600. Making it honest means publishing a live
counter, and a counter reading "23 of 500" is the worst possible advert for a
young app. It also solves the wrong problem: a free account costs a few kilobytes
of practice rows, and the real cost is per use API calls, which D3 already
excludes. Ending early access is the better brake, because the date is the
owner's and can be pulled with the actual numbers in view.

**A teacher account with a student roster.** Rejected, and it was never needed.
See section 2, and `docs/releases.md`: sharing is a link, not a relationship.

---

## 6. Still open, and the owner's to settle

- How many charts a free account can write. Needs a real number before any
  enforcement is built, and it is worth watching what the teacher actually writes
  in a month first.
- When early access ends. It no longer closes a grandfather clause, since D3 is struck, but it is still the one date the owner controls and it bounds any price that applies to new accounts only.
- The payment provider, which brings its own security surface and its own
  disclosure. Whoever it is will set cookies and fingerprint the device at
  checkout. That is normal, and the privacy card needs a sentence about it before
  payments go live, per D5.

Four more, opened on 12 September 2026 when photo import was cut. Named so they
are settled once rather than relitigated every time money comes up. Decider on
all four: the owner.

- **Whether the subscription is deferred rather than re-justified.** The
  recommendation is yes. Photo import was never what justified charging, since D2
  settled the axis on 7 September, four days before 2.0 was named. What photo
  import carried was the moral argument, a cost per use. That is gone, the bills
  left are flat, and one person writes charts. Three things independent of any
  grandfather clause say wait: four of the six paid features are unbuilt, storage
  cannot be sold honestly until the database tier has backups, and a free
  allowance set now would be a guess. Four things have to be true before payment is taken, all of them: early
  access has an end date, there is a feature built after that date or a bill that
  grows with users, more than one person writes charts weekly, and the privacy
  card carries the checkout provider sentence.
- **That the paid axis is the number of charts stored in an account, never editor
  capability.** The editor ships in the bundle and a shared chart travels in the
  link with no server of ours involved, so a wall in front of writing or sending
  is a client-side flag guarding a client-side feature, which is the theatre this
  note already rejected when it killed the catalogue cap. The one enforceable
  point is the API's write to the `charts` table, where the database already
  counts rows per account. A capability split also contradicts D2, which says a
  free account writes a small number of charts rather than none.
- **That no cap ever reaches a chart already written.** The practice history cap
  was dropped because deleting a student's own record to sell it back is the worst
  available first impression. A teacher's own charts are the same thing, so a cap
  applies to accounts made after early access ends and never locks what is
  already there.
