import { useEffect, useRef } from "react";
import type { PointerEvent as RPointerEvent } from "react";
import type { Grid, Resolution, RowId } from "./grid";
import type { TimeSignature } from "@barline/chart-schema";
import { beatGroups, isCompound } from "barline-engrave";
import { REPEAT_MAX, REPEAT_MIN, hatRow, repeatAllowed, rowLabel, slotLength } from "./grid";

/**
 * The pad a teacher taps: one block per bar, rows top to bottom in staff
 * order, a cell per slot. Cells are 36px at the least, as the owner decided
 * (D1), and a bar of sixteenths scrolls sideways rather than shrinking.
 *
 * A tap toggles a hit. A long press of 400ms opens the marks menu for that
 * cell. Nothing here pinches, drags or double taps: one finger, one gesture.
 */

/** How long a press has to last to be a long press, in milliseconds. */
export const LONG_PRESS_MS = 400;

/** Where a slot falls in the bar, in words: "beat 2", "beat 2 and", "beat 2 e". */
export function slotName(ts: TimeSignature, resolution: Resolution, slot: number): string {
  if (isCompound(ts)) {
    // Counted in eighths, one word each, the way a first-year sheet in six is read.
    const per = resolution === "1/8" ? 1 : 2;
    return `count ${Math.floor(slot / per) + 1}${slot % per ? " and" : ""}`;
  }
  const per = resolution === "1/8" ? 2 : 4;
  const sub = resolution === "1/8" ? ["", "and"] : ["", "e", "and", "a"];
  return `beat ${Math.floor(slot / per) + 1}${sub[slot % per] ? ` ${sub[slot % per]}` : ""}`;
}

/** The count over a slot, as a teacher writes it above the staff: the engraver's own spelling. */
export function slotCountLabel(ts: TimeSignature, resolution: Resolution, slot: number): string {
  if (isCompound(ts)) {
    const per = resolution === "1/8" ? 1 : 2;
    return slot % per ? "+" : String(Math.floor(slot / per) + 1);
  }
  const per = resolution === "1/8" ? 2 : 4;
  const sub = resolution === "1/8" ? ["", "+"] : ["", "e", "+", "a"];
  return sub[slot % per] || String(Math.floor(slot / per) + 1);
}

/** Whether a slot begins a beat: a quarter in simple meter, a dotted quarter in compound, where the beams break. */
export function isBeatSlot(ts: TimeSignature, resolution: Resolution, slot: number): boolean {
  const group = beatGroups(ts)[0]!;
  const per = group.end.sub(group.start).div(slotLength(resolution)).toNumber();
  return slot % per === 0;
}

export interface GridPadProps {
  grid: Grid;
  ts: TimeSignature;
  /** Which of hi-hat or ride the swap control offers next. */
  onSwapHatRow(): void;
  onToggle(bar: number, row: RowId, slot: number): void;
  onLongPress(bar: number, row: RowId, slot: number): void;
  onLabel(bar: number, label: string): void;
  onResolution(bar: number, resolution: Resolution): void;
  onAddBar(after: number): void;
  onDeleteBar(bar: number): void;
  onRepeatStart(bar: number, on: boolean): void;
  onRepeatEnd(bar: number, count: number | null): void;
  /** The cell whose marks menu is open, so it can be marked while the menu is up. */
  open: { bar: number; row: RowId; slot: number } | null;
  canAddBar: boolean;
}

export function GridPad({ grid, ts, onSwapHatRow, onToggle, onLongPress, onLabel, onResolution, onAddBar, onDeleteBar, onRepeatStart, onRepeatEnd, open, canAddBar }: GridPadProps) {
  const hat = hatRow(grid);
  return (
    <div className="pad">
      {grid.bars.map((bar, index) => (
        <section key={index} className="pad__bar" aria-label={`Bar ${index + 1}`}>
          <div className="pad__barhead">
            <span className="pad__barno">Bar {index + 1}</span>
            <input
              className="pad__label"
              type="text"
              value={bar.label ?? ""}
              placeholder="Label"
              aria-label={`Label for bar ${index + 1}`}
              maxLength={40}
              onChange={(e) => onLabel(index, e.target.value)}
            />
            <div className="pad__res" role="group" aria-label={`Grid for bar ${index + 1}`}>
              {(["1/8", "1/16"] as Resolution[]).map((res) => (
                <button
                  key={res}
                  type="button"
                  className={"pad__res-btn" + (bar.resolution === res ? " is-on" : "")}
                  aria-pressed={bar.resolution === res}
                  aria-label={res === "1/8" ? `Eighths in bar ${index + 1}` : `Sixteenths in bar ${index + 1}`}
                  onClick={() => onResolution(index, res)}
                >
                  {res === "1/8" ? "8ths" : "16ths"}
                </button>
              ))}
            </div>
            <button
              type="button"
              className="pad__barbtn"
              aria-label={`Delete bar ${index + 1}`}
              disabled={grid.bars.length <= 1}
              onClick={() => onDeleteBar(index)}
            >
              Delete
            </button>
          </div>
          {/* Only where a sign can go or is: a bar inside a passage can carry nothing, and two greyed
              buttons under six of eight bars read as broken rather than as "already inside the repeat". */}
          {(bar.extra?.repeatStart || bar.extra?.repeatEnd || repeatAllowed(grid, index).start || repeatAllowed(grid, index).end) && (
          <div className="pad__repeats" role="group" aria-label={`Repeats for bar ${index + 1}`}>
            <button
              type="button"
              className={"pad__repeat" + (bar.extra?.repeatStart ? " is-on" : "")}
              aria-pressed={!!bar.extra?.repeatStart}
              aria-label={`Repeat from bar ${index + 1}`}
              disabled={!repeatAllowed(grid, index).start}
              onClick={() => onRepeatStart(index, !bar.extra?.repeatStart)}
            >
              Repeat from here
            </button>
            <button
              type="button"
              className={"pad__repeat" + (bar.extra?.repeatEnd ? " is-on" : "")}
              aria-pressed={!!bar.extra?.repeatEnd}
              aria-label={`Repeat to bar ${index + 1}`}
              disabled={!repeatAllowed(grid, index).end}
              onClick={() => onRepeatEnd(index, bar.extra?.repeatEnd ? null : REPEAT_MIN)}
            >
              Repeat to here
            </button>
            {bar.extra?.repeatEnd && (
              <span className="pad__times" role="group" aria-label={`Times bar ${index + 1} is played`}>
                <button type="button" className="pad__step" aria-label={`Play bar ${index + 1} fewer times`} disabled={bar.extra.repeatEnd <= REPEAT_MIN} onClick={() => onRepeatEnd(index, bar.extra!.repeatEnd! - 1)}>-</button>
                <span aria-live="polite">Play {bar.extra.repeatEnd} times</span>
                <button type="button" className="pad__step" aria-label={`Play bar ${index + 1} more times`} disabled={bar.extra.repeatEnd >= REPEAT_MAX} onClick={() => onRepeatEnd(index, bar.extra!.repeatEnd! + 1)}>+</button>
              </span>
            )}
          </div>
          )}
          <div className="pad__scroll">
            <div className="pad__rows">
              <div className="pad__row pad__row--counts">
                <span className="pad__rowname" aria-hidden="true" />
                {bar.cells[grid.rows[0]!]!.map((_, slot) => (
                  <span key={slot} className={"pad__count" + (isBeatSlot(ts, bar.resolution, slot) ? " is-beat" : "")} aria-hidden="true">
                    {slotCountLabel(ts, bar.resolution, slot)}
                  </span>
                ))}
              </div>
              {grid.rows.map((row) => (
                <div key={row} className="pad__row">
                  {row === hat ? (
                    <button type="button" className="pad__rowname pad__rowname--swap" onClick={onSwapHatRow}
                      aria-label={`${rowLabel(row)} row. Switch this row to the ${hat === "hihat" ? "ride" : "hi-hat"}.`}>
                      <span>{rowLabel(row)}</span>
                      <span className="pad__swap" aria-hidden="true">{hat === "hihat" ? "Ride" : "Hats"}</span>
                    </button>
                  ) : (
                    <span className="pad__rowname">{rowLabel(row)}</span>
                  )}
                  {bar.cells[row]!.map((cell, slot) => (
                    <Cell
                      key={slot}
                      label={`${rowLabel(row)}, bar ${index + 1}, ${slotName(ts, bar.resolution, slot)}`}
                      cell={cell}
                      beat={isBeatSlot(ts, bar.resolution, slot)}
                      open={!!open && open.bar === index && open.row === row && open.slot === slot}
                      onTap={() => onToggle(index, row, slot)}
                      onHold={() => onLongPress(index, row, slot)}
                    />
                  ))}
                </div>
              ))}
            </div>
          </div>
        </section>
      ))}
      <div className="pad__add">
        <button type="button" className="btn" onClick={() => onAddBar(grid.bars.length - 1)} disabled={!canAddBar}>Add bar</button>
        <span className="pad__hint">{grid.bars.length} {grid.bars.length === 1 ? "bar" : "bars"}.{grid.bars.length <= 4 ? " One to four is the usual length for a lesson." : ""}</span>
      </div>
    </div>
  );
}

interface CellProps {
  label: string;
  cell: { on: boolean; art: string[] };
  beat: boolean;
  open: boolean;
  onTap(): void;
  onHold(): void;
}

/** One cell. The press timer lives in a ref so a re-render never restarts it. */
function Cell({ label, cell, beat, open, onTap, onHold }: CellProps) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const held = useRef(false);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  const clear = () => { if (timer.current) { clearTimeout(timer.current); timer.current = null; } };
  const down = (e: RPointerEvent<HTMLButtonElement>) => {
    if (e.button !== undefined && e.button > 0) return;
    held.current = false;
    clear();
    timer.current = setTimeout(() => { held.current = true; timer.current = null; onHold(); }, LONG_PRESS_MS);
  };
  // The click that follows a long press is swallowed, so a held cell is not also toggled.
  const click = () => { clear(); if (held.current) { held.current = false; return; } onTap(); };

  const marks = cell.art.length ? `, ${cell.art.join(", ")}` : "";
  return (
    <button
      type="button"
      className={"pad__cell" + (cell.on ? " is-on" : "") + (beat ? " is-beat" : "") + (open ? " is-open" : "")}
      aria-pressed={cell.on}
      aria-label={label + marks}
      onPointerDown={down}
      onPointerUp={clear}
      onPointerLeave={clear}
      onPointerCancel={clear}
      onClick={click}
    >
      <span className="pad__dot" aria-hidden="true" />
      {cell.on && cell.art.length > 0 && <span className="pad__mark" aria-hidden="true">{markGlyph(cell.art)}</span>}
    </button>
  );
}

/** The one glyph a cell has room for: the accent, the open or closed hat, the ghost. */
function markGlyph(art: string[]): string {
  if (art.includes("accent")) return ">";
  if (art.includes("open")) return "o";
  if (art.includes("closed")) return "+";
  if (art.includes("ghost")) return "()";
  if (art.includes("flam")) return "f";
  if (art.includes("crossStick")) return "x";
  return "";
}
