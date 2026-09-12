import { Suspense, lazy, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import type { Chart } from "@barline/chart-schema";
import { barContexts } from "barline-engrave";
import { FAVOURITES_FILTER, MINE_FILTER, PRACTICED_FILTER, chartMeta, sortCharts, type LevelOrder, filterCharts, findChart, kindLabel, kindsOf, sortByRecentPractice, type LastPractice } from "../charts";
import { FINDER_HREF, LIBRARY_HREF, chartHref, editHref, navigate } from "../route";
import { loopLabel } from "../chart/loop";
import { MY_CHARTS_CAP, countMyCharts, countUnreadableCharts, createMyChart } from "../myCharts";
import { defaultSettings, latestPracticeByChart, loadGlobalSettings, loadSettings, safeStorage, subscribeSettings } from "../settings";
import { ChevronRightIcon, PlusIcon, SortIcon } from "../icons";
import { ChartMetaLine, ChartRow, useFavourites } from "./ChartRow";
import { MY_CHARTS_FULL, MY_CHARTS_NO_STORAGE, useMyCharts } from "./MyCharts";
import { READING_LINE } from "../photo/lines";
import { AppBar } from "../nav/AppBar";
import { useAccount } from "../sync/useAccount";
import { chartHome } from "./chartHome";
import { FIRST_MONTH_START, firstMonthLine } from "../firstMonth";

/**
 * Photo a sheet (M3-121): loaded only when the account may use it, so every
 * other account's page carries no word of it. The probe that decides is asked
 * once per sign-in, here, because this is the screen that would show it.
 */
const PhotoSheet = lazy(() => import("../photo/PhotoSheet").then((m) => ({ default: m.PhotoSheet })));
/** The one line the photo control says that is not a problem, so the note can be a status while it shows. */


/** The chart opened last, with its saved loop and tempo, or null when there is none or it has left the library. */
export function continueFrom(charts: Chart[], storage = safeStorage()): { chart: Chart; summary: string } | null {
  const id = loadGlobalSettings(storage).lastChartId;
  const chart = id ? findChart(charts, id) : undefined;
  if (!chart) return null;
  const meta = chartMeta(chart);
  const s = loadSettings(storage, chart.id, defaultSettings(meta.bpm, false), barContexts(chart));
  // The loop, and the tempo only when the drummer has moved it. The meta line above shows the
  // chart's written tempo, so at the default the two are the same number twice on one card; once
  // the slider has moved they are two different facts, and the one you were practicing at is the
  // one this card is for.
  const loop = s.loop ? loopLabel(s.loop) : "the whole chart";
  const played = s.bpm === meta.bpm ? loop : `${loop} \u00b7 ${meta.tempoGlyph} ${s.bpm}`;
  // On a chart in Your first month the card also says where in the month you are, so it is the resume.
  const month = firstMonthLine(chart.id);
  return { chart, summary: month ? `${month} \u00b7 ${played}` : played };
}

/** The Continue card's chart, kept up to date: the account may change the last chart or its settings while this screen is open. */
function useContinueFrom(charts: Chart[]) {
  const [resume, setResume] = useState(() => continueFrom(charts));
  useEffect(() => {
    setResume(continueFrom(charts));
    return subscribeSettings((change) => {
      if (change.kind === "lastChart" || (change.kind === "chart" && change.chartId === loadGlobalSettings(safeStorage()).lastChartId)) setResume(continueFrom(charts));
    });
  }, [charts]);
  return resume;
}

/** When each chart was last practiced, re-read on every practice change from this device or the account. */
function useLatestPractice(): Map<string, LastPractice> {
  const [latest, setLatest] = useState(() => latestPracticeByChart(safeStorage()));
  useEffect(() => {
    setLatest(latestPracticeByChart(safeStorage()));
    return subscribeSettings((change) => {
      if (change.kind === "practice") setLatest(latestPracticeByChart(safeStorage()));
    });
  }, []);
  return latest;
}

/**
 * The library: the Continue card, the filter block, and one list.
 *
 * A drummer's own charts are a chip in that filter row rather than a second
 * list above it. Mine swaps the source of the list, as Favourites swaps it for
 * a set of ids and Practicing swaps it for the charts with practice history;
 * the kinds narrow whatever the source is. They are all the same single-select
 * row, which is what Mine needs: a chart the drummer wrote carries no tags, so
 * Mine with any kind would be empty by construction.
 *
 * There is no order control. A chip says which charts, the search field says
 * which of those, and each list carries the one order that is right for it:
 * the catalogue and the kinds by level, Practicing by the latest practice day,
 * Mine by the newest change. Order is not a state a person sets, so it is
 * spoken with the list rather than shown as a button.
 *
 * `focus` is set by `/my-charts` from the menu, which is this screen opened on
 * Mine. It says where to look first, and Mine is the one chip the hash can name,
 * so it is the one chip the hash has to keep up with: see `pickKind`.
 */
/** The one line for charts on this device that could not be read: nothing is lost, the entries stay and the account copy survives. */
const unreadableLine = (n: number) => `${n} ${n === 1 ? "chart" : "charts"} on this device could not be read and ${n === 1 ? "is" : "are"} not shown. Nothing was deleted; a copy in your account is unaffected.`;

export function Library({ charts, focus }: { charts: Chart[]; focus?: "mine" }) {
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState(() => (focus === "mine" ? MINE_FILTER : "all"));
  const [note, setNote] = useState<string | null>(null);
  const search = useRef<HTMLInputElement>(null);
  useEffect(() => { document.title = "Library · Bar Line"; }, []);
  // The library stays mounted across a route change, so arriving on /my-charts from the library
  // itself never re-runs the initial state above. Without this, that menu row does nothing at all.
  useEffect(() => { if (focus === "mine") setKind(MINE_FILTER); }, [focus]);
  const kinds = useMemo(() => kindsOf(charts), [charts]);
  const favourites = useFavourites();
  const latest = useLatestPractice();
  const mine = useMyCharts();
  const mineCharts = useMemo(() => mine.map((r) => r.chart), [mine]);
  // When each of the drummer's own charts last saved, for the row's meta line. A catalogue
  // chart is absent from this map and simply says nothing, which is the truth about it.
  const savedAt = useMemo(() => new Map(mine.map((r) => [r.id, r.updatedAt])), [mine]);
  // Where each of the drummer's own charts lives; read on every render, since the account state moves with each flush.
  const [account, actions] = useAccount();
  const photoImport = account.status === "signed_in" && account.chartSync === true;
  /** Whether New chart has two ways to offer. False everywhere photo import is not on, which is everywhere but one account. */
  const canPhoto = photoImport && account.photoImport === true;
  const [choosing, setChoosing] = useState(false);
  /** Seconds the reader has been working, or null when it is not. The line would otherwise sit still for a minute and look stuck. */
  const [reading, setReading] = useState<number | null>(null);
  useEffect(() => {
    if (photoImport && account.photoImport === undefined) void actions.photoAccess();
  }, [photoImport, account.photoImport, actions]);
  const showingMine = kind === MINE_FILTER;
  const showingPracticed = kind === PRACTICED_FILTER;
  // Everything that can be opened from here, in the order Mine then the catalogue.
  const openable = useMemo(() => [...mineCharts, ...charts], [mineCharts, charts]);
  /**
   * Each list carries the one order that is right for it (the catalogue, the kinds and Favourites
   * by level, Practicing by the latest practice day, Mine by the newest change), and the only choice
   * a person makes about order is which end of a by-level list to start from: a button at the head
   * of that list that reads the order it is in and forgets on reload. The product owner's rule.
   */
  const [levelOrder, setLevelOrder] = useState<LevelOrder>("easiest");
  const byLevel = !showingPracticed && !showingMine;
  const shown = useMemo(() => {
    // The catalogue and Mine are the two sources; Favourites and Practicing are cuts across both of
    // them. Each of the three swaps the array rather than narrowing it, so the kind they pass on is
    // "all"; the search field still works over whatever came back, on the title, which is all an
    // untagged chart carries. The order comes with the source, not from a control.
    if (showingPracticed) {
      const practiced = openable.filter((c) => latest.has(c.id));
      return sortByRecentPractice(filterCharts(practiced, query, "all", favourites), latest);
    }
    // Mine arrives newest change first, from the store; the catalogue arrives by level, from CHARTS.
    const source = showingMine ? mineCharts : kind === FAVOURITES_FILTER ? openable : charts;
    const cut = filterCharts(source, query, showingMine ? "all" : kind, favourites);
    return showingMine ? cut : sortCharts(cut, levelOrder);
  }, [charts, mineCharts, openable, showingMine, showingPracticed, query, kind, favourites, latest, levelOrder]);
  // The Continue card follows the last chart opened, whether it came from the catalogue or from Mine.
  const resume = useContinueFrom(openable);
  const noFavourites = kind === FAVOURITES_FILTER && favourites.size === 0;
  const noMine = showingMine && mineCharts.length === 0;
  // Said on the Mine list, where a chart that stopped validating went missing from (M3-36).
  const unreadable = useMemo(() => (showingMine ? countUnreadableCharts(safeStorage()) : 0), [showingMine, mineCharts]);
  // Guarded on the history rather than on the list, so a search that matches nothing inside
  // Practicing falls through to the search empty state, the way Favourites does.
  const noPracticed = showingPracticed && latest.size === 0;
  // What this list is called and how it is ordered, for the announcement and for the list's own name.
  const listName = chipLabel(kind);
  const order = showingPracticed ? "most recent first" : showingMine ? "newest change first" : levelOrder === "hardest" ? "hardest first" : "easiest first";
  // First run: nothing opened and nothing practiced on this device yet, so the finder is offered before the filters.
  const firstRun = !resume && latest.size === 0;
  /**
   * Moving off Mine replaces `/my-charts` with the library's own path. Without
   * it the route goes on claiming a list that is no longer on screen, and the
   * menu's My charts row then does nothing at all the next time it is tapped,
   * because the path it points at is the path we are already on. Replaced rather
   * than pushed, so Back still means back to the screen before rather than back
   * through five filter taps. Only Mine needs this: `/` is the library, and
   * every other chip is a cut of the library, so the path saying so is true
   * whichever one is pressed.
   */
  const pickKind = (next: string) => {
    setKind(next);
    if (focus === "mine" && next !== MINE_FILTER) {
      navigate(LIBRARY_HREF, { replace: true });
    }
  };
  const showAll = () => { setQuery(""); pickKind("all"); };
  // Clear leaves the query and nothing else: the chip a drummer chose survives it, and so does the
  // scroll. showAll above is the empty state's button and drops the chip as well, which would throw
  // someone out of Fills or out of Mine. Focus goes back to the field in the same handler, while the
  // button is still mounted, so the caret is already where the next search starts.
  const clearSearch = () => {
    setQuery("");
    search.current?.focus();
  };
  // Escape is the same press from the keyboard, and only while there is something to clear; on an
  // empty field it is left to bubble.
  const onSearchKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Escape" && query) { e.preventDefault(); clearSearch(); }
  };

  useEffect(() => {
    if (reading === null) return;
    const started = Date.now();
    const tick = window.setInterval(() => setReading(Math.round((Date.now() - started) / 1000)), 1000);
    return () => window.clearInterval(tick);
    // Restarted only when a read begins, never on each tick, or the count would reset every second.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reading === null]);

  /** New chart: a starting point saved and opened in the editor, or the line saying why it could not be. */
  const newChart = () => {
    const record = createMyChart(safeStorage());
    if (!record) {
      setNote(countMyCharts(safeStorage()) >= MY_CHARTS_CAP ? MY_CHARTS_FULL : MY_CHARTS_NO_STORAGE);
      return;
    }
    setNote(null);
    navigate(editHref(record.id));
  };

  return (
    <main className="screen library">
      <AppBar here={showingMine ? "myCharts" : "library"} />
      {resume && (
        <a className="continue" href={chartHref(resume.chart.id)} aria-label={`Continue ${resume.chart.title}, ${resume.summary}`}>
          <span className="continue__body">
            <span className="continue__kicker">Continue</span>
            <span className="continue__title">{resume.chart.title}</span>
            <ChartMetaLine chart={resume.chart} />
            <span className="continue__summary">{resume.summary}</span>
          </span>
          <span className="list__chevron" aria-hidden="true"><ChevronRightIcon /></span>
        </a>
      )}
      {firstRun && (
        <div className="library__first-run">
          <p>New here? Start your first month with the first beat, or answer three questions and get a list to start on.</p>
          <div className="library__first-actions">
            <a className="btn btn--primary" href={chartHref(FIRST_MONTH_START)}>Start here</a>
            <FindLink />
          </div>
        </div>
      )}
      <div className="library__filters">
        {/* Row A: the two ways to get to a chart share one row, search taking the width, because
            searching is the every-visit action and writing a chart the rare one. The finder is not
            here: it has the first run card, the three empty states and its row in the menu, and a
            row it shared with New chart left New chart alone on a first run. The layout workshop of
            8 September.

            Two controls, not three. Photo a sheet sat here beside New chart when it was built and
            squeezed the search field to a word and a half on a phone, so it moved behind New chart,
            which asks which way on the one account that has both. Every other account is one tap to
            a blank chart exactly as before, and its New chart says nothing about a camera. */}
        <div className="library__find">
          {/* The Clear button lives inside the field's own 44px, so a typed search is one press to
              undo and the block is no taller for it. It exists on the raw value rather than the
              trimmed one: a query of only spaces filters nothing and still needs a way out. */}
          <div className={query ? "library__search is-clearable" : "library__search"}>
            <input ref={search} className="field" type="search" placeholder="Search name or feel" aria-label="Search charts"
              value={query} onChange={(e) => setQuery(e.currentTarget.value)} onKeyDown={onSearchKey} autoComplete="off" />
            {query && <button type="button" className="library__clear" aria-label="Clear search" onClick={clearSearch}>Clear</button>}
          </div>
          <button type="button" className="btn library__new" onClick={() => (canPhoto ? setChoosing(true) : newChart())}>
            <PlusIcon />
            <span>New chart</span>
          </button>
        </div>
        {choosing && (
          <NewChartChoice
            onBlank={() => { setChoosing(false); newChart(); }}
            onClose={() => setChoosing(false)}
            photo={
              <Suspense fallback={null}>
                <PhotoSheet
                  readSheet={actions.readSheet}
                  checkChart={actions.checkChart}
                  className="btn library__choice"
                  onNote={(line) => { setChoosing(false); setNote(line); }}
                  onBusy={(busy) => setReading(busy ? 0 : null)}
                />
              </Suspense>
            }
          />
        )}
        {/* Reading a sheet is a status, not an alert: only the line that says something went wrong interrupts.
            The seconds are hidden from a screen reader on purpose: they change every second, and a live region
            that re-announces "Reading your sheet" sixty times is worse than silence. Sighted eyes get the
            movement, which is the whole point of showing them. */}
        {reading !== null ? (
          <p className="library__note library__note--quiet" role="status">
            {READING_LINE}
            <span className="library__ticker" aria-hidden="true">{reading}s</span>
          </p>
        ) : (
          note && <p className="library__note" role="alert">{note}</p>
        )}
        <KindChips kind={kind} kinds={kinds} onPick={pickKind} />
      </div>
      <ListAnnouncement text={listLine(listName, query, shown.length, order)} />
      {shown.length > 0 && (
        /* The list's own header: which list this is and how long it is on the left, the same words
           the announcement says, and the order flip on the right, so the flip has a row to sit in
           and the space beside it carries a fact. Absent on an empty list, which says its own line. */
        <div className="library__head">
          <p className="library__count"><b>{listName}</b><span className="list__sep" aria-hidden="true"> · </span>{countLine(shown.length, query)}</p>
          {byLevel && shown.length > 1 && (
            <button type="button" className="library__order-btn" aria-label={`${levelOrder === "hardest" ? "Hardest" : "Easiest"} first. Change to ${levelOrder === "hardest" ? "easiest" : "hardest"} first`}
              onClick={() => setLevelOrder((o) => (o === "hardest" ? "easiest" : "hardest"))}>
              <SortIcon />
              <span>{levelOrder === "hardest" ? "Hardest first" : "Easiest first"}</span>
            </button>
          )}
        </div>
      )}
      {showingMine && shown.length > 0 && unreadable > 0 && <p className="library__unreadable" role="status">{unreadableLine(unreadable)}</p>}
      {shown.length ? (
        // Named as the chip is, so a screen reader landing in the list is told which list it is.
        <ul className="list" aria-label={kind === "all" ? "Charts" : listName}>
          {shown.map((c) => <ChartRow key={c.id} chart={c} favourite={favourites.has(c.id)} savedAt={savedAt.get(c.id)} home={savedAt.has(c.id) ? chartHome(safeStorage(), account, c.id) : undefined} />)}
        </ul>
      ) : noMine ? (
        <div className="empty">
          {unreadable > 0 && <p className="library__unreadable" role="status">{unreadableLine(unreadable)}</p>}
          <p>Nothing here yet. Write your own beat, or keep a chart your teacher sent, and it lives in the library with the rest.</p>
          <div className="empty__actions">
            <button type="button" className="btn btn--primary" onClick={newChart}>New chart</button>
            <button type="button" className="btn" onClick={showAll}>Show all charts</button>
          </div>
        </div>
      ) : noPracticed ? (
        <div className="empty">
          <p>Nothing practiced yet. Play a chart with the metronome and it turns up here.</p>
          <div className="empty__actions">
            <button type="button" className="btn" onClick={showAll}>Show all charts</button>
            <FindLink />
          </div>
        </div>
      ) : noFavourites ? (
        <div className="empty">
          <p>No favourites yet. Tap the heart on a chart to keep it here.</p>
          <div className="empty__actions">
            <button type="button" className="btn" onClick={showAll}>Show all charts</button>
            <FindLink />
          </div>
        </div>
      ) : (
        <div className="empty">
          <p>No charts match{query.trim() ? ` "${query.trim()}"` : ""}.</p>
          <div className="empty__actions">
            <button type="button" className="btn" onClick={showAll}>Show all charts</button>
            <FindLink />
          </div>
        </div>
      )}
    </main>
  );
}

/** What a filter value is called, in the chip's own words. */
function chipLabel(kind: string): string {
  if (kind === "all") return "Catalogue";
  if (kind === MINE_FILTER) return "Mine";
  if (kind === FAVOURITES_FILTER) return "Favourites";
  if (kind === PRACTICED_FILTER) return "Practicing";
  return kindLabel(kind);
}

/**
 * The line a screen reader hears when the list changes: which charts, how many
 * of them, and the order they are in. The order is a fact about the list rather
 * than a control, so this is where it is said.
 */
function listLine(name: string, query: string, count: number, order: string): string {
  const q = query.trim();
  const subject = q ? `${name} matching ${q}` : name;
  if (count === 0) return `${subject}. No charts.`;
  return `${subject}. ${countWords(count)}, ${order}.`;
}

/** "47 charts", "1 chart". The one count both the announcement and the list header say. */
function countWords(count: number): string {
  return count === 1 ? "1 chart" : `${count} charts`;
}

/** The header's count: the plain count, or with a search typed, how many match it, which is the feedback the field otherwise lacks. */
export function countLine(count: number, query: string): string {
  const words = countWords(count);
  if (!query.trim()) return words;
  return count === 1 ? `${words} matches` : `${words} match`;
}

/**
 * The list changed under the filters, said once, politely. Held back by a
 * moment so two quick chip taps are one announcement and typing in the search
 * field does not chatter, the way the finder announces its results.
 */
function ListAnnouncement({ text }: { text: string }) {
  const [said, setSaid] = useState(text);
  useEffect(() => {
    const timer = setTimeout(() => setSaid(text), 300);
    return () => clearTimeout(timer);
  }, [text]);
  return <p className="visually-hidden" role="status" aria-live="polite" aria-atomic="true">{said}</p>;
}

/**
 * The filter row, and the only axis of choice in the block: the catalogue and
 * Mine are the two sources, Favourites and Practicing are cuts across both,
 * and the kinds are the catalogue's own words. It is wider than a phone and
 * scrolls sideways, so the pressed chip is brought into view whenever it
 * changes. Arriving at `/my-charts` otherwise shows a row reading Catalogue
 * beside a list of the drummer's own charts, which is the state the whole
 * design is meant to make visible.
 */
/**
 * Which way to make a chart, on the one account that has two. It exists because
 * the third control did not fit the row: search, New chart and Photo a sheet
 * together left the search field showing a word and a half on a phone.
 *
 * Only rendered where photo import is on, so an account without it keeps the
 * one tap it always had and is never shown a choice with one option in it.
 */
function NewChartChoice({ onBlank, onClose, photo }: { onBlank(): void; onClose(): void; photo: ReactNode }) {
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => { first.current?.focus(); }, []);
  return (
    <>
      <div className="scrim" onClick={onClose} aria-hidden="true" />
      <div className="sheet" role="dialog" aria-modal="true" aria-labelledby="new-chart-title"
        onKeyDown={(e) => { if (e.key === "Escape") onClose(); }}>
        <div className="sheet__head">
          <h2 id="new-chart-title" className="sheet__title">New chart</h2>
          <button type="button" className="btn btn--quiet" onClick={onClose}>Close</button>
        </div>
        <div className="sheet__body">
          {/* The body is full bleed by design, the way notation help uses it, so a block inside it carries its own gutter. */}
          <div className="library__ways">
            <div className="library__choices">
              <button ref={first} type="button" className="btn library__choice" onClick={onBlank}>
                <PlusIcon />
                <span>Write it in the editor</span>
              </button>
              {photo}
            </div>
            <p className="sheet-note">Reading a photo can take a minute, and nothing is kept until you save it.</p>
          </div>
        </div>
      </div>
    </>
  );
}

function KindChips({ kind, kinds, onPick }: { kind: string; kinds: string[]; onPick(next: string): void }) {
  const strip = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const pressed = strip.current?.querySelector<HTMLElement>('[aria-pressed="true"]');
    // The guard is for jsdom, which has no scrolling of its own.
    if (pressed && typeof pressed.scrollIntoView === "function") pressed.scrollIntoView({ inline: "nearest", block: "nearest" });
  }, [kind, kinds]);
  return (
    <div className="segmented" role="group" aria-label="Which charts" ref={strip}>
      <Chip value="all" label="Catalogue" kind={kind} onPick={onPick} />
      <Chip value={MINE_FILTER} label="Mine" kind={kind} onPick={onPick} />
      <Chip value={FAVOURITES_FILTER} label="Favourites" kind={kind} onPick={onPick} />
      {/* Fourth, beside the other cut across both sources, and before the kinds. */}
      <Chip value={PRACTICED_FILTER} label="Practicing" kind={kind} onPick={onPick} />
      {kinds.map((k) => <Chip key={k} value={k} label={kindLabel(k)} kind={kind} onPick={onPick} />)}
    </div>
  );
}

function Chip({ value, label, kind, onPick }: { value: string; label: string; kind: string; onPick(next: string): void }) {
  return <button type="button" className="segmented__item" aria-pressed={kind === value} onClick={() => onPick(value)}>{label}</button>;
}

/** The way into the practice finder: the first run card and the empty states. The menu carries its own row. */
function FindLink() {
  return <a className="btn" href={FINDER_HREF}>Help me choose</a>;
}
