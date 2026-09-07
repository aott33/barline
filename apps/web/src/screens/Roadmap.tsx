import { useEffect } from "react";
import { CHARTS } from "../charts";
import { AppBar } from "../nav/AppBar";
import { CheckIcon } from "../icons";
import { LIBRARY_HREF } from "../route";

/**
 * The public roadmap at `#/roadmap`: what the app does today, what is being
 * written now, what comes after it, and what is only an idea. Built from
 * docs/releases.md, for someone who has never seen the repository.
 *
 * Two rules from that plan shape everything here. There are no dates, because
 * one team shipping fast beats its own estimate half the time and misses it
 * badly the other half; what replaces a date is the stated order plus one
 * testable done condition per release, in a sentence a visitor can check by
 * trying the app. And the internal work stays off the page: tests, tidying and
 * anything that would describe a weakness out loud get the one plumbing line at
 * the foot and nothing else.
 *
 * The four buckets are sections down the page, not columns. At 390 wide four
 * columns can only be a horizontal scroller or four crushed strips, and this is
 * read on a phone; from 760 up they pair off into two columns, in reading order.
 */

/** A bucket's state, which is also how an item is marked: a tick means it is in the app now. */
export type BucketState = "shipped" | "building" | "next" | "later";

export interface Bucket {
  id: BucketState;
  /** The column heading from the plan. */
  heading: string;
  /** The release this bucket is, in the app's own words. Early access carries no version number, by decision. */
  release: string;
  /** What the bucket means, for someone who has never read a roadmap. */
  lead: string;
  /** The one condition that says the release is finished, testable by a visitor, and rendered after the words "Done when". Later has none, because nothing there is promised. */
  done: string | null;
  items: string[];
}

export const HONESTY =
  "Barline is made by a small team. We will do our best to ship what is on this page, but it is not a promise: we change the order, and the list itself, when we think that is the right call. This page changes when something ships, not on a schedule.";

export const ORDER_LINE =
  "In order: what the app does today, what we are writing now, what comes after that, and what is only an idea.";

export const NO_DATES_LINE =
  "There are no dates here. Each release says what has to be true before it is done, and you can check that yourself by opening the app.";

export const GLANCE_LINE = "Anything with a tick is in the app now. Nothing else is.";

/** The plumbing line: one line covers the whole category, so no internal work needs a card. */
export const PLUMBING_LINE =
  "Some of what we build is plumbing: tests, tidying, and keeping the app fast and safe. It does not get cards on this page.";

/** Trust sits inside the release it gates. It says a review happens and never says what it reviews. */
export const TRUST = [
  "Your charts do not disappear, and the app opens even when something we depend on is slow.",
  "Before we invite more students, an independent security pass and paid hosting for your practice history.",
];

/**
 * How many charts the library holds is a fact the page can read rather than a
 * number to keep in step by hand: the catalogue grows in this very release, and
 * a visitor can count. The token stands in the copy so the fingerprint below
 * covers the sentence and not the count, which moves on its own.
 */
export const COUNT_TOKEN = "{charts}";
export const fillCount = (line: string, count: number): string => line.replace(COUNT_TOKEN, String(count));

/** The one thing Early access cannot do, which is the whole reason the next release exists. */
export const SHIPPED_GAP = "There is still no way to hand a chart to another person. That is what we are building now.";

export const BUCKETS: Bucket[] = [
  {
    id: "shipped",
    heading: "Shipped",
    release: "Early access",
    lead: "In the app today. Open Barline and try any line of it.",
    done: "you can open a chart, loop the bar you cannot play and slow it down, with no account. That is true today, and the library is one tap away.",
    items: [
      "Read proper drum notation on a phone: hands up, feet down, counts above the staff.",
      "Loop the bar you cannot play, slow it down, and hear the counts spoken while it plays.",
      "Answer three questions and get something to practise.",
      "Write your own beat on your phone in six taps.",
      `${COUNT_TOKEN} charts to play, at five levels, all written for this app.`,
      "Sign in and your loops, tempos, favourites and practice days follow you to your other devices.",
      "Signed out, everything still works on the phone in your hands.",
    ],
  },
  {
    id: "building",
    heading: "Building now",
    release: "1.0 Hand it over",
    lead: "One release, being written now. It closes the gap between the lesson and the kit at home.",
    done: "a teacher can write a chart, name it, and send a link a student can open with the tempo and the loop already set.",
    items: [
      "Send a chart to someone with one link.",
      "The link carries the tempo and the loop, so it opens ready to play.",
      "Name a chart once, when you first save it, instead of three rows all reading New chart.",
      "A line from your teacher on the chart, saying what to do with it.",
      "Triplets and the beginner marks in the editor, so the shuffle and the first ghost note can be written too.",
      "More of the editor: other time signatures, repeats, opening a chart you already wrote, and starting from a chart in the library.",
      "Beginner charts open with the counts and the drum names showing.",
      "The app opens and plays with no signal.",
      "The money beat at the first level, on its own.",
      "An eight bar phrase with a fill in bars 4 and 8.",
      "More charts at the first level, especially fills, and the teacher's lesson sheet reading as a groove rather than an exercise.",
    ],
  },
  {
    id: "next",
    heading: "Next",
    release: "1.1 Practice that counts",
    lead: "After that one. It counts the practice that actually happens and pushes the tempo up.",
    done: "you can see your week on one screen, count a session you played with the app quiet on the music stand, and let the app raise the tempo a few beats each time you get through a loop clean.",
    items: [
      "The tempo goes up a few beats each time you get through a loop clean.",
      "Your practice across every chart, on one screen.",
      "I practised this today, in one tap, for the practice you did away from the app.",
      `An order to work through at the start, not ${COUNT_TOKEN} charts and a guess about which one comes first.`,
      "Sign in with Google.",
      "Every chart says where it is saved, and the app offers to keep it for you before you can lose it.",
    ],
  },
  {
    id: "later",
    heading: "Later, not promised",
    release: "No order yet",
    lead: "Ideas we like and have not started. Written down so they are not forgotten, and nothing here is promised.",
    done: null,
    items: [
      "Take a photo of a paper sheet and get a chart you can play.",
      "Record a pass from the phone and listen back.",
      "A practice timer with a target in minutes.",
      "A chart you can print.",
      "A second kit to play the charts through.",
      "Charts grouped by student or by lesson.",
    ],
  },
];

/**
 * The day this page's words last changed, and a fingerprint of those words.
 *
 * The failure mode of a roadmap is a stamp nobody remembers to touch, so the
 * two are checked against each other in the tests: change a line of copy above
 * and the fingerprint no longer matches, the suite fails, and the only way past
 * it is to set both. A build date would move on every deploy and say nothing;
 * this moves when, and only when, the page says something new.
 */
export const LAST_UPDATED = "2026-09-07";
export const COPY_FINGERPRINT = "1a82698e";

/** Every word this page renders, in one place, so the fingerprint covers all of it. */
export function pageCopy(): string[] {
  return [
    HONESTY,
    ORDER_LINE,
    NO_DATES_LINE,
    GLANCE_LINE,
    SHIPPED_GAP,
    ...TRUST,
    PLUMBING_LINE,
    ...BUCKETS.flatMap((b) => [b.heading, b.release, b.lead, b.done ?? "", ...b.items]),
  ];
}

/** FNV-1a over the copy, as eight hex digits. Small, stable across machines, and no dependency. */
export function copyFingerprint(copy: string[] = pageCopy()): string {
  const text = copy.join(" ");
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** "2026-09-07" as "7 September 2026". Written out rather than left to the browser's locale, so every visitor reads the same words. */
export function formatStamp(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  const month = MONTHS[(m ?? 1) - 1];
  return month ? `${d} ${month} ${y}` : iso;
}

/** The whole page. No state, no network, nothing loaded from anywhere. */
export function Roadmap({ chartCount = CHARTS.length }: { chartCount?: number } = {}) {
  useEffect(() => { document.title = "What we are building · Barline"; }, []);

  return (
    <main className="screen roadmap">
      <AppBar back={{ href: LIBRARY_HREF, label: "Library" }} here="roadmap" />
      <header className="roadmap__head">
        <h1 className="roadmap__title">What we are building</h1>
        <p className="roadmap__honesty">{HONESTY}</p>
        <p className="roadmap__lead">{ORDER_LINE}</p>
        <p className="roadmap__note muted">{NO_DATES_LINE}</p>
        <p className="roadmap__note muted">{GLANCE_LINE}</p>
      </header>

      <div className="roadmap__buckets">
        {BUCKETS.map((bucket) => <BucketSection key={bucket.id} bucket={bucket} chartCount={chartCount} />)}
      </div>

      <footer className="roadmap__foot muted">
        <p>{PLUMBING_LINE}</p>
        <p className="roadmap__stamp">Last updated {formatStamp(LAST_UPDATED)}</p>
      </footer>
    </main>
  );
}

function BucketSection({ bucket, chartCount }: { bucket: Bucket; chartCount: number }) {
  const titleId = `roadmap-${bucket.id}`;
  return (
    <section className={`roadmap__bucket roadmap__bucket--${bucket.id}`} aria-labelledby={titleId}>
      <h2 id={titleId} className="roadmap__bucket-title">{bucket.heading}</h2>
      <p className="roadmap__release">{bucket.release}</p>
      <p className="roadmap__bucket-lead">{bucket.lead}</p>
      {bucket.done && <p className="roadmap__done"><span className="roadmap__done-label">Done when</span> {bucket.done}</p>}
      <ul className="roadmap__items">
        {bucket.items.map((item) => <Item key={item} state={bucket.id} text={fillCount(item, chartCount)} />)}
      </ul>
      {bucket.id === "shipped" && <p className="roadmap__gap">{SHIPPED_GAP}</p>}
      {bucket.id === "building" && (
        <div className="roadmap__trust">
          <h3 className="roadmap__trust-title">Trust</h3>
          {TRUST.map((line) => <p key={line} className="roadmap__trust-line">{line}</p>)}
        </div>
      )}
    </section>
  );
}

/**
 * One line of work. The mark is the whole distinction between shipped and the
 * rest: a tick you can go and verify, an open ring for the release being
 * written, a faint ring for the one after it, a dot for an idea. No bar and no
 * percentage, because neither would be a number anyone could stand behind.
 */
function Item({ state, text }: { state: BucketState; text: string }) {
  return (
    <li className="roadmap__item">
      <span className={`roadmap__mark roadmap__mark--${state}`} aria-hidden="true">{state === "shipped" && <CheckIcon />}</span>
      <span className="roadmap__item-text">{text}</span>
    </li>
  );
}
