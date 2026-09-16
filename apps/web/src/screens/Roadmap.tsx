import { useEffect } from "react";
import { CHARTS } from "../charts";
import { AppBar } from "../nav/AppBar";
import { CheckIcon } from "../icons";
import { LIBRARY_HREF } from "../route";

/**
 * The public roadmap at `/roadmap`: what the app does today, what is being
 * written now, what comes after it, and what is only an idea. Built from
 * docs/releases.md, for someone who has never seen the repository.
 *
 * Two rules from that plan shape everything here. There are no dates, because
 * one team shipping fast beats its own estimate half the time and misses it
 * badly the other half; what replaces a date is the stated order plus one
 * testable done condition per release, in a sentence a visitor can check by
 * trying the app. And the internal work stays off the page: tests, tidying and
 * anything that would describe a weakness out loud get no card and no line
 * explaining their absence, which the tests pin.
 *
 * The buckets are sections down the page, not columns. At 390 wide columns can
 * only be a horizontal scroller or crushed strips, and this is read on a phone;
 * from 768 up Shipped takes the left column and the other two stack on the
 * right, and from 1024 up the three are three columns, left to right, the way
 * a roadmap board reads (the grid rules are in styles.css). There were four
 * while 1.0 was being written; 1.0 shipped on 8 September 2026 and 1.1 on 9
 * September, and what follows is fixes and small improvements rather than a
 * named release, so the page has three: what shipped, the small things being
 * written, and the ideas with no order yet.
 */

/** A bucket's state, which is also how an item is marked: a tick means it is in the app now. */
export type BucketState = "shipped" | "building" | "later";

export interface Bucket {
  id: BucketState;
  /** The column heading from the plan. */
  heading: string;
  /** The release this bucket is, in the app's own words. Early access carried no version number, by decision; 1.0 is the first release that has one. */
  release: string;
  /** The one sentence that says this release is finished, on the release being written. Everything else carries none. */
  done: string | null;
  items: string[];
}

export const HONESTY =
  "Made by a small team. Roughly this order, no dates, and it changes when we learn something.";

export const GLANCE_LINE = "A tick means it is in the app now.";

/**
 * How many charts the library holds is a fact the page can read rather than a
 * number to keep in step by hand: the catalogue grows in this very release, and
 * a visitor can count. The token stands in the copy so the fingerprint below
 * covers the sentence and not the count, which moves on its own.
 */
export const COUNT_TOKEN = "{charts}";
export const fillCount = (line: string, count: number): string => line.replace(COUNT_TOKEN, String(count));

export const BUCKETS: Bucket[] = [
  {
    id: "shipped",
    heading: "Shipped",
    release: "1.1 Practice that counts",
    done: null,
    items: [
      "See what you have practiced and when, on one screen, without opening each chart.",
      "Log a session in one tap, for the practice you did away from the app.",
      "A practice timer that counts down to a target in minutes.",
      "Your last eight weeks as squares, off until you turn them on, and how far your tempo moved.",
      "Your first month: an order to work through when you are starting out.",
      "Update in one tap from the menu when a new version is ready.",
      "Tune the timing of the counting voice and the screen to what you hear.",
      "Read proper drum notation on a phone, with the counts and the drum names showing on a beginner chart.",
      "Loop the bar you cannot play, slow it down, and hear the counts out loud.",
      "Answer three questions and get something to practice.",
      "Write your own beat on your phone, and name it when you save it.",
      "Ghost notes, flams, cross-stick, which hand plays, and the feet on their own stems.",
      "3/4, 6/8 and 12/8, repeat marks, and any catalogue beat as the start of your own.",
      "A line from your teacher on the chart.",
      "Send a chart with one link, at the right tempo and with the right bars looped, and keep one that was sent to you with no account.",
      "A chart you can print, one page for the folder or the stand.",
      "Duplicate a chart and change one thing.",
      "Each chart of your own says when you last sent it.",
      "After your first week, one offer to keep a copy of your practice, your charts and your settings as a file.",
      "Your own charts turn up in Help me choose, without you having to tag them.",
      "Say what a chart of yours is, a groove or a fill, and the music it belongs to, and Help me choose answers with it.",
      "The practice timer says which chart its minutes go to.",
      "A chart you wrote says whether it counts in eighths or sixteenths, the way a catalogue chart does.",
      "The timer's Stop button says what it does.",
      "Triplets, so you can write a shuffle.",
      "Once you have opened it, it works in a garage with no signal.",
      "The first beat everyone learns as its own chart, an eight bar phrase with fills, and more charts at the first level.",
      `${COUNT_TOKEN} charts to play, at five levels.`,
      "Sign in and your practice follows you to your other devices.",
      "Signed out, everything still works.",
      "Every chart you write says where it is saved.",
    ],
  },
  {
    id: "building",
    heading: "Building now",
    release: "Fixes and small improvements",
    done: "1.1 is done: you can see your whole week of practice on one screen, and log the practice you did with Play never pressed.",
    items: [
      "Fixes and small improvements as drummers report them.",
    ],
  },
  {
    id: "later",
    heading: "Later, not promised",
    release: "No order yet",
    done: null,
    items: [
      "Record a pass from the phone and listen back.",
      "A second kit to play the charts through.",
      "Your charts in sets, and a set sent as one link.",
      "Sign in with Google.",
      "How far your tempo moved on each chart, one line per chart.",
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
export const LAST_UPDATED = "2026-09-15";
export const COPY_FINGERPRINT = "7b905456";

/** Every word this page renders, in one place, so the fingerprint covers all of it. */
export function pageCopy(): string[] {
  return [
    HONESTY,
    GLANCE_LINE,
    ...BUCKETS.flatMap((b) => [b.heading, b.release, b.done ?? "", ...b.items]),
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
  useEffect(() => { document.title = "What we are building · Bar Line"; }, []);

  return (
    <main className="screen roadmap">
      <AppBar back={{ href: LIBRARY_HREF, label: "Library" }} here="roadmap" />
      <header className="roadmap__head">
        <h1 className="roadmap__title">What we are building</h1>
        <p className="roadmap__honesty">{HONESTY}</p>
        <p className="roadmap__note muted">{GLANCE_LINE}</p>
      </header>

      <div className="roadmap__buckets">
        {BUCKETS.map((bucket) => <BucketSection key={bucket.id} bucket={bucket} chartCount={chartCount} />)}
      </div>

      <footer className="roadmap__foot muted">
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
      {bucket.done && <p className="roadmap__done">{bucket.done}</p>}
      <ul className="roadmap__items">
        {bucket.items.map((item) => <Item key={item} state={bucket.id} text={fillCount(item, chartCount)} />)}
      </ul>
    </section>
  );
}

/**
 * One line of work. The mark is the whole distinction between shipped and the
 * rest: a tick you can go and verify, an open ring for the release being
 * written, a dot for an idea. No bar and no percentage, because neither would
 * be a number anyone could stand behind.
 */
function Item({ state, text }: { state: BucketState; text: string }) {
  return (
    <li className="roadmap__item">
      <span className={`roadmap__mark roadmap__mark--${state}`} aria-hidden="true">{state === "shipped" && <CheckIcon />}</span>
      <span className="roadmap__item-text">{text}</span>
    </li>
  );
}
