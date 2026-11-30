import type { KeyboardEvent, RefObject } from "react";

/**
 * What can be tabbed to inside a panel. Links and live buttons, which is every
 * control this app puts in one: `Clear all` goes disabled in the filter sheet
 * and drops out of the cycle while it is, which is what a drummer tabbing
 * would expect of a button they cannot press.
 */
const FOCUSABLE = 'a[href], button:not([disabled])';

/**
 * Escape closes and Tab cycles inside, for a panel that is a dialog over the
 * screen: the menu and the library's filter sheet.
 *
 * `aria-modal` tells a screen reader the rest of the page is not there. It does
 * nothing at all to Tab, so without this the next Tab past the last button
 * lands on the search field behind the scrim, and Escape stops closing the
 * panel with it, since the handler is on the panel rather than the document.
 *
 * Every key stops here: the chart screen listens on the window for Space, C, T
 * and the brackets, and none of those belong to a panel open over it.
 */
export function panelKeyDown(panel: RefObject<HTMLElement | null>, onClose: () => void) {
  return (e: KeyboardEvent<HTMLElement>) => {
    e.stopPropagation();
    if (e.key === "Escape") { e.preventDefault(); onClose(); return; }
    if (e.key !== "Tab") return;
    // Read on the press, not on the render: the ref is still empty on the one that mounts the panel.
    const items = Array.from(panel.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? []);
    if (items.length === 0) return;
    const edge = e.shiftKey ? items[0]! : items[items.length - 1]!;
    if (document.activeElement === edge) {
      e.preventDefault();
      (e.shiftKey ? items[items.length - 1]! : items[0]!).focus();
    }
  };
}
