import { useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import type { Chart } from "@barline/chart-schema";
import { barContexts, engrave } from "barline-engrave";
import { CHARTS, findChart } from "../charts";
import { MIN_WIDTH } from "../chart/ChartView";
import { ShapeEl } from "../chart/ShapeEl";
import { PlayIcon, StopIcon } from "../icons";
import { AppBar } from "../nav/AppBar";
import { useTransport, type PlayheadFrame } from "../playback";
import { ACCOUNT_HREF, LIBRARY_HREF, ROADMAP_HREF } from "../route";
import { safeStorage } from "../settings";
import { HomeScreenHint } from "./HomeScreenHint";

/** The teacher's lesson sheet (packages/chart-schema/fixtures/teacher-beats.chart.json): its first bar is the hero. */
export const HERO_CHART_ID = "01J9YB2G7QZ4N8S5T1KX3M9VWE";
export const HERO_CAPTION = "Beat 1 from the teacher's lesson sheet.";
export const HERO_NAME = "Beat 1 from the teacher's lesson sheet, quarter note equals 80";

/**
 * The site's own record, which exists for one job: the name a search result shows above the link.
 * Google reads that from a WebSite record on the home page, and where there is none it guesses from
 * the address, which turns barline.io into one word and undoes the rename of 9 September (M3-109).
 * No alternateName: the old spelling is not a name this app answers to.
 */
export const SITE_DATA = {
  "@context": "https://schema.org",
  "@type": "WebSite",
  name: "Bar Line",
  url: "https://barline.io/",
} as const;

/**
 * Structured data for the landing page: the site record above and one WebApplication record for
 * search engines, as a list, since each says a different thing about the same address. The tag is
 * `application/ld+json`, which browsers never execute, so script-src in the CSP does not apply to it.
 */
export const STRUCTURED_DATA = {
  "@context": "https://schema.org",
  "@type": "WebApplication",
  name: "Bar Line",
  url: "https://barline.io/",
  description: "Bar Line is a drum practice app: charts to read, loop and practice, written the way a teacher writes them.",
  applicationCategory: "EducationalApplication",
  operatingSystem: "Any",
} as const;

/** Both records as JSON safe to sit inside a script tag: no `<` survives, so `</script>` cannot appear. */
export const structuredDataJson = () => JSON.stringify([SITE_DATA, STRUCTURED_DATA]).replace(/</g, "\\u003c");

export interface LandingProps {
  /** Reached from the library (`/about`): show the Library back link. */
  back?: boolean;
  /** Open Bar Line: the caller writes the device record and routes to the library. */
  onOpen(): void;
  /**
   * A link in the bar or the menu was followed from the root: the caller writes
   * the device record, so `/` is the library from now on and the Library row
   * in the menu reaches it rather than this page again.
   */
  onLeave?(): void;
}

/**
 * What a first-time visitor sees: one bar of real notation, one sentence,
 * one button. Copy and section order follow docs/landing-page-brief.md. No
 * input element, no animation, nothing loaded from anywhere.
 */
export function Landing({ back = false, onOpen, onLeave }: LandingProps) {
  useEffect(() => { document.title = "Bar Line"; }, []);
  const storage = useMemo(() => safeStorage(), []);
  const chart = useMemo(() => findChart(CHARTS, HERO_CHART_ID) ?? CHARTS[0]!, []);

  // Following any link in the bar or the menu is choosing to go in, so the device is marked as opened first.
  const leave = (e: MouseEvent<HTMLElement>) => {
    if (!onLeave) return;
    const link = (e.target as Element | null)?.closest?.("a[href]");
    if (link?.closest(".appbar")) onLeave();
  };

  return (
    <main className="screen landing" onClickCapture={leave}>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: structuredDataJson() }} />
      {/*
       * The bar and its menu are on this page as on every other, so the first thing anyone sees
       * is not the one screen with no way to the library but the button. Reached from the
       * library the bar carries the Back link and the page keeps its own head; at the root the
       * bar's wordmark is the head, so Bar Line is not written twice down the top of the phone.
       */}
      <AppBar back={back ? { href: LIBRARY_HREF, label: "Library" } : undefined} here="about" />
      {back && (
        <header className="landing__head">
          <h1 className="landing__title">Bar Line</h1>
        </header>
      )}
      <Hero chart={chart} />
      <p className="landing__lead">Bar Line is a drum practice app: charts to read, loop and practice, written the way a teacher writes them.</p>
      <div>
        <button type="button" className="btn btn--primary landing__open" onClick={onOpen}>Open Bar Line</button>
      </div>
      <ul className="landing__points">
        <li className="landing__point">
          <h2>Charts a teacher would write</h2>
          <p>Proper drum notation: hands up, feet down, counts above the staff.</p>
        </li>
        <li className="landing__point">
          <h2>Loop any bar or beat, with a real counting voice</h2>
          <p>Set a loop, slow it down, hear the counts spoken, and bump the tempo a few bpm each pass.</p>
        </li>
        <li className="landing__point">
          <h2>Write a beat and hand it over</h2>
          <p>Write it on your phone, name it, and send one link. Your student opens it with no account, at the tempo and the loop you set.</p>
        </li>
      </ul>
      <HomeScreenHint storage={storage} />
      <footer className="landing__foot muted">
        <p>Nothing is stored on our servers unless you sign in. No analytics, no tracking, no ads.</p>
        <a href={ACCOUNT_HREF}>Account and privacy</a>
        <a href={ROADMAP_HREF}>What we are building</a>
      </footer>
    </main>
  );
}

/**
 * Bar 1, engraved by the same engraver at the column's width with counts and
 * labels, drawn in the chart screen's ink. Play loops the bar with the click
 * off through the app's own transport; the sound starts under the tap and
 * never on its own.
 */
function Hero({ chart }: { chart: Chart }) {
  const bar = useMemo<Chart>(() => ({ ...chart, bars: [chart.bars[0]!] }), [chart]);
  const bpm = useMemo(() => barContexts(bar)[0]?.tempo.bpm ?? 80, [bar]);
  const host = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState<number | null>(null);

  useLayoutEffect(() => {
    const el = host.current;
    if (!el) return;
    const measure = () => setWidth(Math.max(MIN_WIDTH, Math.floor(el.clientWidth)));
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const engraved = useMemo(() => (width === null ? null : engrave(bar, { width, counts: true, labels: true, barNumbers: false })), [bar, width]);

  const playhead = useRef<SVGRectElement>(null);
  const boxes = engraved?.boxes;
  const onFrame = (f: PlayheadFrame | null) => {
    const r = playhead.current;
    const box = f && boxes ? boxes[f.bar] : undefined;
    if (!r) return;
    if (!f || !box) { r.setAttribute("visibility", "hidden"); return; }
    r.setAttribute("x", String(box.xAtNumber(f.frac) - 1));
    r.setAttribute("y", String(box.y));
    r.setAttribute("height", String(box.h));
    r.setAttribute("visibility", "visible");
  };
  const transport = useTransport(bar, { bpm, loop: null, countMode: "off", countIn: false, onFrame });
  const playing = transport.state.playing;

  return (
    <figure className="landing__hero">
      <div ref={host} className="landing__stage" style={engraved ? undefined : { minHeight: 136 }}>
        {engraved && (
          <svg className="chart-svg" width={engraved.width} height={engraved.height} viewBox={`0 0 ${engraved.width} ${engraved.height}`} role="img" aria-label={HERO_NAME}>
            {engraved.shapes.map((s, i) => <ShapeEl key={i} s={s} />)}
            <rect ref={playhead} className="playhead" x={0} y={0} width={2} height={0} rx={1} visibility="hidden" />
          </svg>
        )}
      </div>
      <figcaption className="landing__caption muted" aria-hidden="true">{HERO_CAPTION}</figcaption>
      <div className="landing__controls">
        <button type="button" className="btn btn--primary" onClick={transport.play} disabled={playing}><PlayIcon />Play</button>
        <button type="button" className="btn" onClick={transport.stop} disabled={!playing}><StopIcon />Stop</button>
      </div>
    </figure>
  );
}
