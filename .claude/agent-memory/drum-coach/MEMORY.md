# drum-coach memory

## Review workflow
- Catalogue fixtures live in packages/chart-schema/fixtures/catalogue/ and are validated by both suites (rhythm.test.ts walks catalogue/). Passing tests only proves format rules and tag vocabulary, not musical sense.
- Handed-over PNGs come with a sibling .png.svg; cmp it against a fresh `pnpm render ... 390 --counts --labels` before trusting the picture.
- The finder mapping exists only as spec (taxonomy.json `finder`); apps/web/src/charts.ts is a plain text filter. Judge mappings against the spec.

## Difficulty calibrations (2026-09-05)
- Level 2: kick double as "3 e" at 80 in a plain eighth-note beat. Single voice is right; the lone sixteenth kick does not mislead.
- Level 2 sibling (2-sixteenth-kick-a-of-2-e-of-4) used two voices for lone sixteenth kicks; both styles are acceptable at level 2, so the catalogue is not fully consistent. Keep single voice when the double starts on a hi-hat note.
- Displacement: snare moved by an eighth over eighth-note hats and a level-1 kick pattern is a 3, not a 4, whatever the rubric's typical-content column says. A 4 needs sixteenth-level displacement (snare on the e or a) or a shifted kick as well.
- Pad rudiments: sixteenth doubles at 70 with a lead-hand change is a 3. At 70 both strokes should be wrist strokes; rebound-and-fingers doubles belong at roughly 100 to 110 and up. Do not prescribe rebound in the notes for slow tempos.
- "hand-foot combinations" is being used as filler on grooves whose kick is elementary; push to drop it unless the coordination is the point.

## Finder notes
- Rudiment charts have no genre (3-pad-double-strokes is the first). The finder must treat empty genre as matching all, otherwise picking any genre hides every pad study.
- Comparison tags: 1-four-on-the-floor [four on the floor, tempo control] 84; 1-ride-beat-hihat-foot [hi-hat foot] 80, limbs incl LF; 3-paradiddle-kick-1-3 [paradiddle, accents, hand-foot combinations] 100.

## Terms defined
- (none yet beyond taxonomy plainTerms)
