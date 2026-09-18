import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import type { Chart } from "@barline/chart-schema";
import { barContexts } from "barline-engrave";
import { FAVOURITES_FILTER, MINE_FILTER, PRACTICED_FILTER, chartMeta, sortCharts, type LevelOrder, filterCharts, findChart, kindsOf, sortByRecentPractice, type LastPractice } from "../charts";
import { FINDER_HREF, LIBRARY_HREF, chartHref, editHref, listHref, navigate } from "../route";
import { loopLabel } from "../chart/loop";
import { MY_CHARTS_CAP, countMyCharts, countUnreadableCharts, createMyChart } from "../myCharts";
import { defaultSettings, latestPracticeByChart, loadGlobalSettings, loadSettings, safeStorage, saveFinderPad, subscribeSettings } from "../settings";
import { ChevronRightIcon, FilterIcon, PlusIcon, SortIcon } from "../icons";
import { ChartMetaLine, ChartRow, useFavourites } from "./ChartRow";
import { MY_CHARTS_FULL, MY_CHARTS_NO_STORAGE, useMyCharts } from "./MyCharts";
import { AppBar } from "../nav/AppBar";
import { useAccount } from "../sync/useAccount";
import { useSent } from "../sent";
import { KeepCopyCard } from "./KeepCopyCard";
import { hasStoredSession } from "../sync/supabaseBackend";
import { chartHome } from "./chartHome";
import { FIRST_MONTH_NAME, FIRST_MONTH_START, firstMonthLine } from "../firstMonth";
import { FIRST_MONTH_LIST_ID, listLength, shownLists, type ChartList } from "../lists";
import { NO_FILTER, filterIn, filtersSet, justStarting, matchesFilter, narrowed, placeLabel, type LibraryFilter } from "../libraryFilter";
import { openingView, sessionStore, writeView } from "./libraryView";
import { LibraryFilterSheet, filterButtonLabel } from "./LibraryFilterSheet";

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

/** The lists with a door here (M3-135): the ones a chart of has been opened, newest first, re-read as charts open and practice lands. */
function useShownLists(): ChartList[] {
  const [lists, setLists] = useState(() => shownLists(safeStorage()));
  useEffect(() => {
    setLists(shownLists(safeStorage()));
    return subscribeSettings((change) => {
      if (change.kind === "list" || change.kind === "lastChart" || change.kind === "practice") setLists(shownLists(safeStorage()));
    });
  }, []);
  return lists;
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

export function Library({ charts, focus }: { charts: Chart[]; focus?: "mine" | "find" }) {
  /**
   * The screen opens on what this tab was last showing (M3-150). The library
   * unmounts the moment a chart opens, so without this a drummer who set three
   * rows, opened the wrong chart and pressed back had to set them again.
   */
  const opening = useRef(openingView(sessionStore(), safeStorage())).current;
  const [query, setQuery] = useState(opening.query);
  // Where a chart lives, one of four, and what it is, any number of things: two states now, where
  // one string used to hold both and could therefore hold only one of them at a time.
  // The route wins over what the tab was showing: /my-charts means Mine, whatever was set before.
  const [filter, setFilter] = useState<LibraryFilter>(() =>
    focus === "mine" ? { ...opening.filter, place: MINE_FILTER } : opening.filter);
  // Where a chart lives is the filter's first row now, not a row of chips of its own (M3-143).
  const place = filter.place;
  // `/find` is the library with the questions open (M3-146), which is where Help me choose lives now.
  const [sheetOpen, setSheetOpen] = useState(focus === "find");
  const [askFirst, setAskFirst] = useState(focus === "find");
  const [note, setNote] = useState<string | null>(null);
  const filterBtn = useRef<HTMLButtonElement>(null);
  const search = useRef<HTMLInputElement>(null);
  useEffect(() => { document.title = "Library · Bar Line"; }, []);
  // The library stays mounted across a route change, so arriving on /my-charts from the library
  // itself never re-runs the initial state above. Without this, that menu row does nothing at all.
  useEffect(() => { if (focus === "mine") setFilter((f) => ({ ...f, place: MINE_FILTER })); }, [focus]);
  // The same for the questions: the library stays mounted across a hash change, so arriving on
  // `/find` from the library itself never re-runs the initial state above.
  useEffect(() => { if (focus === "find") { setAskFirst(true); setSheetOpen(true); } }, [focus]);
  const favourites = useFavourites();
  const latest = useLatestPractice();
  const lists = useShownLists();
  const mine = useMyCharts();
  const mineCharts = useMemo(() => mine.map((r) => r.chart), [mine]);
  // When each of the drummer's own charts last saved, for the row's meta line. A catalogue
  // chart is absent from this map and simply says nothing, which is the truth about it.
  const savedAt = useMemo(() => new Map(mine.map((r) => [r.id, r.updatedAt])), [mine]);
  // Where each of the drummer's own charts lives; read on every render, since the account state moves with each flush.
  const [account] = useAccount();
  // When each of your own charts was last sent from this device (M3-128), for the row's second line.
  const sent = useSent();
  const showingMine = place === MINE_FILTER;
  const showingPracticed = place === PRACTICED_FILTER;
  // Everything that can be opened from here, in the order Mine then the catalogue.
  const openable = useMemo(() => [...mineCharts, ...charts], [mineCharts, charts]);
  /**
   * Each list carries the one order that is right for it (the catalogue, the kinds and Favourites
   * by level, Practicing by the latest practice day, Mine by the newest change), and the only choice
   * a person makes about order is which end of a by-level list to start from: a button at the head
   * of that list that reads the order it is in and forgets on reload. The product owner's rule.
   */
  const [levelOrder, setLevelOrder] = useState<LevelOrder>(opening.order);
  const byLevel = !showingPracticed && !showingMine;
  /**
   * The list for a filter: the place picks the source, the search field cuts it, the filter's rows
   * cut it again, and the order comes with the source rather than from a control. Taking the filter
   * as an argument is what lets the sheet count a draft ("Show 7 charts") without anything moving
   * behind it.
   */
  const listFor = useCallback((f: LibraryFilter) => {
    const cut = (source: Chart[], kind: string) =>
      filterCharts(source, query, kind, favourites).filter((c) => matchesFilter(c, filterIn(f)));
    if (f.place === PRACTICED_FILTER) {
      const practiced = openable.filter((c) => latest.has(c.id));
      return sortByRecentPractice(cut(practiced, "all"), latest);
    }
    // Mine arrives newest change first, from the store; the catalogue arrives by level, from CHARTS.
    const source = f.place === MINE_FILTER ? mineCharts : f.place === FAVOURITES_FILTER ? openable : charts;
    const kept = cut(source, f.place === FAVOURITES_FILTER ? FAVOURITES_FILTER : "all");
    return f.place === MINE_FILTER ? kept : sortCharts(kept, levelOrder);
  }, [charts, mineCharts, openable, query, favourites, latest, levelOrder]);
  const shown = useMemo(() => listFor(filter), [listFor, filter]);
  // Written on every change rather than on the way out: there is no way out to hook, since a chart
  // row is a link and the screen is gone by the time anything of ours could run.
  useEffect(() => { writeView(sessionStore(), { filter, query, order: levelOrder }); }, [filter, query, levelOrder]);
  /**
   * What the place holds before the search field and the filter cut it, which is where the sheet
   * reads the kinds on hand. The catalogue's kinds alone were wrong: a chart of your own can be
   * tagged an exercise, which no catalogue chart is, so that answer would not exist and the chart
   * would sit in Mine unreachable by the one row that could reach it, dropping out of every other
   * answer with nothing saying why. Before the query too, so opening the row never shows a list
   * that has already emptied itself.
   */
  const placeSource = useCallback((where: string) => {
    if (where === PRACTICED_FILTER) return openable.filter((c) => latest.has(c.id));
    if (where === MINE_FILTER) return mineCharts;
    if (where === FAVOURITES_FILTER) return openable.filter((c) => favourites.has(c.id));
    return charts;
  }, [openable, latest, mineCharts, favourites, charts]);
  // The Continue card follows the last chart opened, whether it came from the catalogue or from Mine.
  const resume = useContinueFrom(openable);
  const noFavourites = place === FAVOURITES_FILTER && favourites.size === 0;
  const noMine = showingMine && mineCharts.length === 0;
  // Said on the Mine list, where a chart that stopped validating went missing from (M3-36).
  const unreadable = useMemo(() => (showingMine ? countUnreadableCharts(safeStorage()) : 0), [showingMine, mineCharts]);
  // Guarded on the history rather than on the list, so a search that matches nothing inside
  // Practicing falls through to the search empty state, the way Favourites does.
  const noPracticed = showingPracticed && latest.size === 0;
  // What this list is called and how it is ordered, for the announcement and for the list's own name.
  const listName = placeLabel(place);
  // A filter that cannot apply where you are standing is not on, whatever the sheet is holding.
  const filtersHere = filtersSet(filterIn(filter));
  // The head names the place itself, so it says "filtered" only about the rows under it. The pad is
  // said in words beside it, on the coach's ruling: it is the one filter a drummer did not set this
  // visit and the one whose cost is a chart they cannot play a note of.
  const filtered = narrowed(filterIn(filter));
  const said = [filtered ? "filtered" : "", filter.pad ? "pad only" : ""].filter(Boolean).join(", ");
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
  const leaveMine = (next: LibraryFilter) => {
    if (focus === "mine" && next.place !== MINE_FILTER) navigate(LIBRARY_HREF, { replace: true });
  };
  // The empty state's way out: back to the whole catalogue, with the search and the filters dropped,
  // since any of the three can be the reason nothing is on screen.
  const showAll = () => { setQuery(""); setFilter(NO_FILTER); leaveMine(NO_FILTER); };
  const clearFilters = () => { setFilter(NO_FILTER); leaveMine(NO_FILTER); };
  // Applying closes; so does cancelling, and cancelling changes nothing. Focus goes back to the
  // button that opened it either way, which is where the thumb already is.
  const closeSheet = () => { setSheetOpen(false); setAskFirst(false); filterBtn.current?.focus(); };
  /** The three questions, from the first run card and from the empty states, which is what `/find` was. */
  const askMe = () => { setAskFirst(true); setSheetOpen(true); };
  const applyFilter = (next: LibraryFilter) => {
    setFilter(next);
    if (next.pad !== filter.pad) saveFinderPad(safeStorage(), next.pad);
    leaveMine(next);
    closeSheet();
  };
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
            {/* The card says which kind of chart the way the row does: a chart of your own reads its bars and meter, not the tempo alone. */}
            <ChartMetaLine chart={resume.chart} savedAt={savedAt.get(resume.chart.id)} sentAt={savedAt.has(resume.chart.id) ? sent[resume.chart.id] : undefined} />
            <span className="continue__summary">{resume.summary}</span>
          </span>
          <span className="list__chevron" aria-hidden="true"><ChevronRightIcon /></span>
        </a>
      )}
      {/* The lists you hold (M3-135): one row of doors under where you were, above the shelf. The coach's
          ruling of 17 September: a list is the sheet on the stand, so it sits with the charts, one tap from
          the front door, and never on the Practice screen. A row says the name and the length and nothing of
          where you are in it, which the Continue card and the chart head already say. Absent on a first run,
          where Start here is the door, and until a chart in a list has been opened. */}
      {!firstRun && lists.length > 0 && (
        <section className="lists">
          <h2 id="lists-head" className="lists__head">Your lists</h2>
          <ul className="list lists__rows" aria-labelledby="lists-head">
            {lists.map((l) => (
              <li key={l.id} className="list__item">
                <a className="list__link" href={listHref(l.id)}>
                  <span className="list__body">
                    <span className="list__title">{l.name}</span>
                    <span className="list__meta lists__length">{listLength(l)}</span>
                  </span>
                </a>
                <span className="list__chevron" aria-hidden="true"><ChevronRightIcon /></span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {/* The one offer to keep a copy (M3-22) takes the first-run card's slot once there is practice here; signed out only.
          The account state starts signed out and settles after a lookup, so a stored session counts as signed in on the
          first paint too, the way the first visit check reads it: the card must never flash for a drummer whose account holds it. */}
      {!firstRun && <KeepCopyCard storage={safeStorage()} signedIn={account.status === "signed_in" || hasStoredSession(safeStorage())} />}
      {firstRun && (
        <div className="library__first-run">
          <p>New here? Start your first month with the first beat, or answer three questions and get a list to start on.</p>
          <div className="library__first-actions">
            <a className="btn btn--primary" href={chartHref(FIRST_MONTH_START)}>Start here</a>
            <FindLink onAsk={askMe} />
          </div>
        </div>
      )}
      <div className="library__filters">
        {/* Row A: the two ways to get to a chart share one row, search taking the width, because
            searching is the every-visit action and writing a chart the rare one. The finder is not
            here: it has the first run card, the three empty states and its row in the menu, and a
            row it shared with New chart left New chart alone on a first run. The layout workshop of
            8 September. */}
        <div className="library__find">
          {/* The Clear button lives inside the field's own 44px, so a typed search is one press to
              undo and the block is no taller for it. It exists on the raw value rather than the
              trimmed one: a query of only spaces filters nothing and still needs a way out. */}
          <div className={query ? "library__search is-clearable" : "library__search"}>
            <input ref={search} className="field" type="search" placeholder="Search name or feel" aria-label="Search charts"
              value={query} onChange={(e) => setQuery(e.currentTarget.value)} onKeyDown={onSearchKey} autoComplete="off" />
            {query && <button type="button" className="library__clear" aria-label="Clear search" onClick={clearSearch}>Clear</button>}
          </div>
          {/* New chart loses its word beside a search field, which it can afford, and keeps it for a screen reader. */}
          <button type="button" className="btn library__icon" aria-label="New chart" onClick={newChart}><PlusIcon /></button>
          {/* The badge is load-bearing: an icon with filters on behind it and nothing saying so reads as lost charts. */}
          <button type="button" className={filtered ? "btn library__icon is-on" : "btn library__icon"} ref={filterBtn}
            aria-label={filterButtonLabel(filterIn(filter))} aria-haspopup="dialog" aria-expanded={sheetOpen}
            onClick={() => setSheetOpen(true)}>
            <FilterIcon />
            {filtered && <span className="library__badge" aria-hidden="true">{filtersHere}</span>}
          </button>
        </div>
        {note && <p className="library__note" role="alert">{note}</p>}
      </div>
      <ListAnnouncement text={listLine(listName, query, shown.length, order, said)} />
      {/* The list's own header: which list this is and how long it is on the left, the same words the
          announcement says, and the order flip on the right, so the flip has a row to sit in and the
          space beside it carries a fact. It renders on an empty list too, now that the chips no longer
          name the place: otherwise nothing on the screen says where the drummer is standing. */}
      <div className="library__head">
        <p className="library__count"><b>{listName}{said ? `, ${said}` : ""}</b><span className="list__sep" aria-hidden="true"> · </span>{countLine(shown.length, query)}</p>
        {byLevel && shown.length > 1 && (
          <button type="button" className="library__order-btn" aria-label={`${levelOrder === "hardest" ? "Hardest" : "Easiest"} first. Change to ${levelOrder === "hardest" ? "easiest" : "hardest"} first`}
            onClick={() => setLevelOrder((o) => (o === "hardest" ? "easiest" : "hardest"))}>
            <SortIcon />
            <span>{levelOrder === "hardest" ? "Hardest first" : "Easiest first"}</span>
          </button>
        )}
      </div>
      {showingMine && shown.length > 0 && unreadable > 0 && <p className="library__unreadable" role="status">{unreadableLine(unreadable)}</p>}
      {/* The Your first month card, which used to live on the finder's results (M3-146). It follows
          the filter rather than the first run, because the first run card goes the moment a chart is
          opened and a drummer who answered Just starting is still just starting in week two. */}
      {shown.length > 0 && justStarting(filter) && (
        <section className="library__start">
          <p>{FIRST_MONTH_NAME}: twelve charts in the order a teacher hands them over, one leading to the next.</p>
          <div className="library__start-actions">
            <a className="btn btn--primary" href={chartHref(FIRST_MONTH_START)}>Start here</a>
            <a className="library__all" href={listHref(FIRST_MONTH_LIST_ID)}>See all twelve</a>
          </div>
        </section>
      )}
      {shown.length ? (
        // Named as the chip is, so a screen reader landing in the list is told which list it is.
        <ul className="list" aria-label={place === "all" && !filtered ? "Charts" : listName}>
          {shown.map((c) => <ChartRow key={c.id} chart={c} favourite={favourites.has(c.id)} savedAt={savedAt.get(c.id)} home={savedAt.has(c.id) ? chartHome(safeStorage(), account, c.id) : undefined} sentAt={savedAt.has(c.id) ? sent[c.id] : undefined} />)}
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
            <FindLink onAsk={askMe} />
          </div>
        </div>
      ) : noFavourites ? (
        <div className="empty">
          <p>No favourites yet. Tap the heart on a chart to keep it here.</p>
          <div className="empty__actions">
            <button type="button" className="btn" onClick={showAll}>Show all charts</button>
            <FindLink onAsk={askMe} />
          </div>
        </div>
      ) : (
        <div className="empty">
          <p>{noMatchLine(query, filtered)}</p>
          <div className="empty__actions">
            {filtered
              ? <button type="button" className="btn" onClick={clearFilters}>Clear filters</button>
              : <button type="button" className="btn" onClick={showAll}>Show all charts</button>}
            <FindLink onAsk={askMe} />
          </div>
        </div>
      )}
      {/* Mounted only while it is open, the way the menu is: the draft is then seeded where state is
          seeded, and a reopening cannot paint one frame of the draft that was just cancelled. */}
      {sheetOpen && (
        <LibraryFilterSheet filter={filter} askFirst={askFirst}
          kindsFor={(draft) => kindsOf(placeSource(draft.place))}
          countFor={(draft) => listFor(draft).length} onApply={applyFilter} onCancel={closeSheet} />
      )}
    </main>
  );
}

/**
 * The one line an empty list says, which names whichever of the three things
 * emptied it. Never Show all charts as the way out of a filtered list: that
 * means the catalogue, and the drummer may be standing in Mine.
 */
export function noMatchLine(query: string, filtered: boolean): string {
  const q = query.trim();
  if (q && filtered) return `No charts match "${q}" with these filters.`;
  if (q) return `No charts match "${q}".`;
  return filtered ? "No charts match these filters." : "No charts match.";
}

/**
 * The line a screen reader hears when the list changes: which charts, how many
 * of them, and the order they are in. The order is a fact about the list rather
 * than a control, so this is where it is said.
 */
function listLine(name: string, query: string, count: number, order: string, said = ""): string {
  const q = query.trim();
  const named = said ? `${name}, ${said}` : name;
  const subject = q ? `${named} matching ${q}` : named;
  if (count === 0) return `${subject}. No charts.`;
  return `${subject}. ${countWords(count)}, ${order}.`;
}

/** "47 charts", "1 chart". The one count both the announcement and the list header say. */
function countWords(count: number): string {
  return count === 1 ? "1 chart" : `${count} charts`;
}

/** The header's count: the plain count, or with a search typed, how many match it, which is the feedback the field otherwise lacks. */
export function countLine(count: number, query: string): string {
  // Never "0 charts": the line under it says what emptied the list, and a zero here only repeats it.
  if (count === 0) return "No charts";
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


/** The way into the three questions: the first run card and the empty states, which open the sheet on them. */
function FindLink({ onAsk }: { onAsk(): void }) {
  return <button type="button" className="btn" onClick={onAsk}>Help me choose</button>;
}
