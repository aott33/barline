# drum-coach memory

## Review workflow
- Catalogue fixtures live in packages/chart-schema/fixtures/catalogue/ and are validated by both suites (rhythm.test.ts walks catalogue/). Passing tests only proves format rules and tag vocabulary, not musical sense.
- Handed-over PNGs come with a sibling .png.svg; cmp it against a fresh `pnpm render ... 390 --counts --labels` before trusting the picture.
- To look at a render myself: `pnpm -s render <chart> out.svg 390 --counts --labels`, then rasterise with cairosvg from a venv in the scratchpad (no rsvg/PIL on the box). Read the PNG.
- Nothing in engrave.test.ts snapshots the 2026-09-07 batch; the snapshotted catalogue charts are twelve-eight-blues-shuffle, gospel-fill, sextuplet-fill and four-bar-groove. Editing any of those four needs a deliberate snapshot update.
- Catalogue chart JSON round-trips byte-for-byte through `json.dumps(indent=2) + "\n"`, so scripted tag edits leave clean diffs.
- `art` is stored as a list (`"art": ["accent"]`), not a bare string.

## Difficulty calibrations
- Level 2: kick double as "3 e" at 80 in a plain eighth-note beat. Single voice is right; the lone sixteenth kick does not mislead.
- Level 2 sibling (2-sixteenth-kick-a-of-2-e-of-4) used two voices for lone sixteenth kicks; both styles are acceptable at level 2, so the catalogue is not fully consistent. Keep single voice when the double starts on a hi-hat note.
- Single-foot sixteenth kick double, by tempo: 80 is a 2, up to about 120 is a 3, past about 130 it needs heel-toe or a slide and becomes a 4. I moved 3-metal-ride-kick-double-on-4 from 140 to 120 rather than call the chart a 4.
- "kick doubles" means two consecutive sixteenths. Kicks on the e and the a of a beat are not a double (a hi-hat sits between them); tag those syncopation plus hand-foot combinations.
- Displacement: snare moved by an eighth over eighth-note hats and a level-1 kick pattern is a 3, not a 4, whatever the rubric's typical-content column says. A 4 needs sixteenth-level displacement (snare on the e or a) or a shifted kick as well.
- Pad rudiments: sixteenth doubles at 70 with a lead-hand change is a 3. Paradiddle inversions with the accent nailed to the beat at 80 is a 4: the accent lands on a different part of the sticking each bar and on the second note of a double in inversion 4. At 70 both strokes should be wrist strokes; rebound-and-fingers doubles belong at roughly 100 to 110 and up.
- Rubric stretches downward that I have accepted, all because the surrounding beat is level 1 and only one thing is new: one ghost note in a plain backbeat = 2, accented hi-hat downbeats = 2, plain shuffled hi-hat over money-beat feet at 88 = 2, level-1 content at 160 = 2 (tempo alone can move a chart one level).
- A rubric stretch upward I did not take: a two-note snare fill on beat 4 over a plain beat is a 1, even though the rubric's typical-content column puts one-beat fills at 2. Nothing about the hands is new.
- First swing chart: write it at 120, not 132. Feathering four kicks quietly is the first thing to fall apart at speed.

## Playability and notation judgments
- Feathered jazz kick: write it as a ghost so it renders in parentheses. A learner reads the parentheses as "play it, barely hear it", which is exactly the instruction.
- A jazz time chart with no left hand at all is sound at level 3 and is the right first step. Tag limbs RH, RF, LF with no LH, and say in the notes that the left hand is resting on purpose.
- Accent marks on a backbeat that is already the loudest thing in a loud groove are ink for nothing. Removed them from the metal chart along with the "accents" tag.
- The count row prints every triplet syllable ("1 trip let") and every sixteenth syllable ("4 e + a") even where nothing plays. For shuffles and for finding the a that is right, so leave it.
- Sticking marks on just the two notes of a first fill sit cleanly under a single-voice groove chart and do not grow the page. Mark sticking only where it is the new thing.

## Finder notes
- matchesAnswer ANDs every filter inside one answer. "My feet" is (kick doubles | hi-hat foot | four on the floor) AND (RF | LF), so limbs RF alone does not surface a chart: dropping a technique tag really does remove a chart from an answer. Same for "Faster hands", which is kind rudiment AND one of single strokes / double strokes / paradiddle.
- Genre only ranks, and a chart with no genre matches every genre answer, so pad rudiments always come back.
- Default sort is difficulty then tempo, so a fast chart sinks to the bottom of its level. That is what keeps 2-punk-eighths-160 at 160 from being the first thing a beginner sees.
- Coverage after the 2026-09-07 batch: thinnest answers are "Fills and breaks" (2, 2, 2, 1 charts across the four level bands) and "My feet" at 4 to 5 (one chart). Genres metal/punk and latin/reggae have two charts each, both at levels 2 and 3.

## Taxonomy gaps to raise with the product owner
- No word for a shuffle or triplet feel. Authors reach for "tempo control" as a placeholder; I emptied techniques on 2-shuffle-hihat-backbeat instead. feel=shuffle already carries it, but the focus question cannot ask for it.
- No "kick placement", even though the teacher's own lesson sheet (teacher-beats.chart.json) is tagged with it. Charts about where the kick sits have no honest feet technique and fall out of "My feet".
- "Faster hands" lists single strokes, double strokes and paradiddle only, so a flam or drag study is invisible to it. Add flams, drags and buzz roll to that answer.

## Terms defined
- shuffle: a beat counted in threes where you play the first and third of each three and leave the middle out.
- one drop: a reggae beat with nothing on beat 1, the rim and the kick landing together on beat 3.
- feathered kick: a jazz bass drum note played so softly you feel it more than hear it.
- cross-stick: the stick laid flat across the drum, tip on the head and shoulder on the rim, for a wood-block click instead of a backbeat.
- inversion (of a rudiment): the same sticking loop started one note later, so the doubles move to a different part of the beat.
- flam: two sticks landing almost together, one just before the other, from two different stick heights.

## Practice history and heat maps (7 September 2026, ruling on M3-50)

The no-streaks position now reads as "no streak counters and no year view", not
"no visual history at all". A grid is a record; a streak is a score you can
break. Those are different objects and only the second is banned outright.

The window length is the lever, more than opt-in: a year grid and an eight week
grid are different things, because four days a week is 209 empty squares out of
365 and reads as permanent absence, while at eight weeks a gap reads as last
month.

Denominators are the shaming device in practice copy. "22 days practised", never
"22 of 56" and never a percentage.

A grid measures attendance. Minutes are the input; the tempo a learner can hold
clean is the outcome. Prefer showing tempo movement per chart over showing
minutes, because it survives a missed fortnight intact.

The adult and child cases differ over who else reads the screen, not over
fragility: on a child's phone a practice record becomes a document a parent and
a teacher read.
