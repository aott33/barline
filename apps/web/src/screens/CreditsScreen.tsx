import { useEffect } from "react";
import { AppBar } from "../nav/AppBar";
import { LIBRARY_HREF } from "../route";
import { KIT } from "../playback/sampleKit";

/**
 * Credits (M3-115): whose recordings the kit plays. The drum sounds are
 * Naked Drums by Wilkinson Audio under Creative Commons Attribution 4.0,
 * and attribution is the licence's one condition, so this page is not
 * optional and is not buried: it is a row in the menu on every screen.
 *
 * What it says comes from the kit's own manifest, written by the build
 * script beside the samples, so the credit on this page and the files in
 * the bundle cannot name different libraries.
 */

export const CREDITS_TITLE = "Credits";

/** What was done to the recordings, which the licence asks to be said when it is more than nothing. */
export const CHANGES_LINE = "Trimmed, mixed to one channel with a little of the overheads, and encoded as MP3. Three velocity layers and two round robins per drum are kept from the original's five and ten.";

export function CreditsScreen() {
  useEffect(() => { document.title = "Credits · Bar Line"; }, []);
  const c = KIT.credit;
  return (
    <main className="screen practice">
      <AppBar back={{ href: LIBRARY_HREF, label: "Library" }} here="credits" />
      <section className="practice__card" aria-labelledby="credits-title">
        <p className="practice__kicker">Credits</p>
        <h1 id="credits-title" className="practice__title">Whose sounds these are</h1>
        <div className="words">
          <section className="words__group" aria-labelledby="credits-kit">
            <h2 id="credits-kit" className="words__group-title">The drum kit</h2>
            <ul className="words__list">
              <li className="words__word">
                <span className="words__term">{c.name}, by {c.by}</span>
                <p className="words__line">
                  Every drum and cymbal you hear is a recording from <a href={c.source}>{c.name}</a>, used under the <a href={c.licenceUrl}>{c.licence}</a> licence.
                </p>
                <p className="words__more">{CHANGES_LINE}</p>
              </li>
              <li className="words__word">
                <span className="words__term">The rest</span>
                <p className="words__line">The cowbell, tambourine, clap and the two aux voices are not in that library, so they are still the synthesised placeholder. The click and the counting voice are Bar Line's own.</p>
              </li>
            </ul>
          </section>
        </div>
      </section>
    </main>
  );
}
