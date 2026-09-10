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

**D3. Grandfathering is bounded by time, not by headcount.** Anyone signed in
before early access ends keeps everything Bar Line does at that moment, free,
permanently. Features built later that cost money per use, photo import being the
one that exists, are outside it.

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
- **The import cap stays available as a lever** but is about cost rather than
  scarcity: photo import calls a model API and costs money per use, so it is the
  natural premium feature.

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
- When early access ends, which is what closes D3.
- The payment provider, which brings its own security surface and its own
  disclosure. Whoever it is will set cookies and fingerprint the device at
  checkout. That is normal, and the privacy card needs a sentence about it before
  payments go live, per D5.
