import { useEffect, useRef } from "react";
import type { Term } from "../words";

/**
 * What one word means, in the sheet the Key uses: the word, the coach's line,
 * and the sentence of how it feels where there is one. A tap to open and a tap
 * to close, over the chart, so playback carries on and the drummer is back on
 * the staff without leaving the page.
 */
export function WordSheet({ word, term, onClose }: { word: string; term: Term; onClose(): void }) {
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => { closeRef.current?.focus(); }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  return (
    <>
      <div className="scrim" onClick={onClose} aria-hidden="true" />
      <div className="sheet sheet--word" role="dialog" aria-modal="true" aria-labelledby="word-title">
        <div className="sheet__head">
          <h2 id="word-title" className="sheet__title">{word}</h2>
          <button ref={closeRef} type="button" className="btn btn--quiet" onClick={onClose}>Close</button>
        </div>
        <div className="sheet__body">
          <p className="word-sheet__line">{term.line}</p>
          {term.more && <p className="word-sheet__more">{term.more}</p>}
        </div>
      </div>
    </>
  );
}
