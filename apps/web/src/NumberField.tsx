import { useRef, useState, type KeyboardEvent, type ReactNode } from "react";

/**
 * A number you can type: tap it and the phone brings up its number pad. Every
 * number a drummer sets in the app goes through this one field (the tempo in
 * the dock and in the editor, the repeat line's bars and count, the timer's
 * target), so they all behave the same way and none of them makes anyone
 * pick from a list or hold a button to get from 80 to 140.
 *
 * `type="text"` with `inputMode="numeric"` and a digits pattern is what
 * brings up the plain number pad on a phone; a real number input brings up
 * a keyboard with a decimal point and, on some phones, spinner arrows that
 * fight the minus and plus beside it. Digits only are accepted while typing;
 * the value is committed on Enter, on Done or when the field loses focus,
 * and is held to `min` and `max`. Escape, or an empty field, puts the old
 * value back. The arrow keys move by 1, or by 5 with Shift, the way the
 * stepper buttons and the chart screen's shortcuts do. The font is 16px so
 * an iPhone does not zoom the page when the field takes focus.
 */
export interface NumberFieldProps {
  value: number;
  min: number;
  max: number;
  onChange(value: number): void;
  /** What the number is, for a screen reader: "Tempo in beats per minute". */
  label: string;
  /** Shown before the digits: the tempo glyph. */
  prefix?: ReactNode;
  /** Shown after the digits: "min". */
  suffix?: string;
  /** How many digits the field is sized for. */
  digits?: number;
  className?: string;
  tabIndex?: number;
  id?: string;
  /** Told when the field takes and gives up focus, so a parent can guard the screen while the number pad is up. */
  onFocusChange?(focused: boolean): void;
}

export const clampTo = (v: number, min: number, max: number): number => Math.min(max, Math.max(min, Math.round(v)));

export function NumberField({ value, min, max, onChange, label, prefix, suffix, digits = 3, className, tabIndex, id, onFocusChange }: NumberFieldProps) {
  // The text while the field is being typed into; null shows the value itself.
  const [draft, setDraft] = useState<string | null>(null);
  const cancelled = useRef(false);

  const commit = () => {
    onFocusChange?.(false);
    if (cancelled.current) { cancelled.current = false; setDraft(null); return; }
    if (draft === null) return;
    setDraft(null);
    const n = Number.parseInt(draft, 10);
    if (!Number.isFinite(n)) return;
    const next = clampTo(n, min, max);
    if (next !== value) onChange(next);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); return; }
    if (e.key === "Escape") { e.preventDefault(); cancelled.current = true; e.currentTarget.blur(); return; }
    if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      e.preventDefault();
      const by = (e.shiftKey ? 5 : 1) * (e.key === "ArrowUp" ? 1 : -1);
      setDraft(null);
      const next = clampTo(value + by, min, max);
      if (next !== value) onChange(next);
    }
  };

  return (
    <span className={"numfield" + (className ? ` ${className}` : "")}>
      {prefix !== undefined && <span className="numfield__prefix" aria-hidden="true">{prefix}</span>}
      <input
        id={id}
        className="numfield__input"
        type="text"
        inputMode="numeric"
        pattern="[0-9]*"
        enterKeyHint="done"
        autoComplete="off"
        aria-label={label}
        value={draft ?? String(value)}
        style={{ width: `${Math.max(2, digits) + 0.5}ch` }}
        tabIndex={tabIndex}
        onFocus={(e) => { setDraft(String(value)); e.currentTarget.select(); onFocusChange?.(true); }}
        onChange={(e) => setDraft(e.currentTarget.value.replace(/\D/g, "").slice(0, Math.max(digits, 3)))}
        onBlur={commit}
        onKeyDown={onKeyDown}
      />
      {suffix && <span className="numfield__suffix">{suffix}</span>}
    </span>
  );
}
