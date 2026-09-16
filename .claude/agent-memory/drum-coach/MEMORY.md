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
- The finder's level bands overlap (1-2, 2-3, 3-4, 4-5). A 2 has the widest reach and a 1 reaches only beginners, so a beat whose content is level 1 and whose tempo is under about 100 should be rated 1 and not nudged to 2 to look respectable. Tempo moves a chart up one level at most; it is never used to pad a rating.
- `kind` is a hard filter in the finder and `difficulty` only a band, so kind outranks difficulty for whether a chart is ever seen. Only tag exercise when the chart genuinely is not a groove. As of 2026-09-08 no chart is kind exercise.
- Rate at the hardest bar and name that bar in `notes`. A notes paragraph that only gives a level cannot be argued with; one that says "bar 8 is the hardest bar" can.
- Level 1 fills, calibrated 2026-09-08: a two-note snare fill on 4 is a 1; four snare eighths on 3 and 4 at 80 is still a 1 (twice as long, no faster, the right hand just moves to the snare). Keep the kick on 3 under the first note so the feet do not stop; a level 1 student cannot yet leave out a kick they have played for seven bars.
- An eight-bar phrase of level 1 content at 80 (money beat, two-note fill in bar 4, half-bar fill in bar 8, crash on 1 of bars 1 and 5) is a 1. Length and counting are not rubric items; the hardest bar is bar 8 and it is level 1 content.
- Level 2 fills: four sixteenths on the snare on beat 4 at 84 is a 2 (first sixteenths the hands play in a groove chart). A whole bar of eighths around the kit at 84 with no hi-hat and no kick is a 2 (pulse has to come from counting). Both are rated at bar 4.
- Pad ladder, calibrated 2026-09-08: eight on a hand at 60 is a 1. Eighth-note doubles at 76 (wrist strokes, no bounce) is a 2. Unaccented single paradiddle in eighths at 72 is a 2. Then flam study 2, sixteenth doubles 3, paradiddle plus kick 3, inversions 4.
- Catalogue spread after the 2026-09-08 batch: 11 at level 1 (counting the teacher's sheet), 17 at 2, 12 at 3, 6 at 4, 1 at 5. Fills are 7: two at 1, three at 2, one each at 3 and 4.

## Playability and notation judgments
- Feathered jazz kick: write it as a ghost so it renders in parentheses. A learner reads the parentheses as "play it, barely hear it", which is exactly the instruction.
- A jazz time chart with no left hand at all is sound at level 3 and is the right first step. Tag limbs RH, RF, LF with no LH, and say in the notes that the left hand is resting on purpose.
- Accent marks on a backbeat that is already the loudest thing in a loud groove are ink for nothing. Removed them from the metal chart along with the "accents" tag.
- The count row prints every triplet syllable ("1 trip let") and every sixteenth syllable ("4 e + a") even where nothing plays. For shuffles and for finding the a that is right, so leave it.
- Sticking marks on just the two notes of a first fill sit cleanly under a single-voice groove chart and do not grow the page. Mark sticking only where it is the new thing.
- A simile sign repeats the bar before it, crash included. When bar 1 carries a crash on 1, bar 2 is written out in full and bar 3 can be simile. Same for bar 5 and 6 of an eight-bar phrase with a crash at 5.
- Bar text for fills: "fill on 4", "fill on 3 and 4", "one-bar fill". Say where the fill is; a bare "fill" reads as an abbreviation next to its siblings.
- A whole-bar fill at level 2 has no kick in it; say so in the notes, because the previous rung told the student to keep the kick going under the fill.
- At 390 wide the engraver puts one bar per system for any bar with a crash or a fill, so an eight-bar phrase is six systems and a four-bar fill chart puts bar 3's simile sign at the start of system 2 on its own. Section labels on bar 1 and bar 5 ("Bars 1 to 4", "Bars 5 to 8") are the chart-side fix for losing your place; the simile placement is an engraver matter for the notation-expert.
- Pad charts write every bar out with sticking under every note, even when bar 2 equals bar 1. A simile sign on a rudiment sheet hides the sticking, which is the whole reading.
- Landscape on a phone is the best reading of a chart the app has; the dock covers the bottom system at 390 tall.
- Difficulty on a library card is five dots with no number or word. A teacher scanning for level 2 work is counting pips.

## UI from the music stand (8 September 2026 review of the built app, phone 390 wide)
- Screenshots to judge: the tall captures come in downscaled; crop them at full resolution with Pillow from a venv in the scratchpad (`python3 -m venv cropvenv && pip install pillow`) before reading the grid or a repeat row.
- Chart screen at 390x844: header (title, three-line subtitle, meta, Edit a copy, hint) pushes the first system to about 350 css px down, so a student opens the chart and sees one system. The dock is two rows (nav pill of six plus transport, --dock-h 100px plus toolbar) and covers the bottom quarter; padding-bottom clears it, so the last system does scroll free. First change I asked for: Edit a copy out of the header (Menu or beside How to practice this) and the hint folded into the Loop button.
- Landscape 844x390 shows the whole eight bars in two systems above the dock. The title row (100 px) is the only thing worth removing while playing. The Notation toggle is a question-mark icon there, which reads as help.
- Editor at 390: the preview (six systems, about 1100 css px for eight bars) sits between the controls and bar 1's grid; each bar's block is about 600 css px, so an eight-bar chart is about 4500 css px of scroll. Tempo lives at the top only; the editor dock is Undo, Redo, bin (confirms), Play, Saved.
- Repeat row under every bar, greyed on bars inside the passage: judged not acceptable at eight bars (400 css px of disabled buttons; moving the end from 8 to 4 means unsetting on bar 8 first). Asked for one chart-level line by the meter control, or the row only on bars where a button is live.
- Switching meter (grid.ts setTimeSignature) keeps the leading slots and drops the rest silently: 4/4 to 6/8 cuts cells 7 and 8 of every bar, bar 8's fill loses its last two notes, and the status line only says "Changes not saved". Switching back pads with empties; only Undo restores. The bpm number is kept across the unit change, so a 4/4 at 80 becomes dotted quarter = 80, which is a fast six, not the ballad.
- The 6/8 grid reads as six even cells with 1 and 4 bold and no gap; the preview beams 3+3 with counts 1 to 6 and the dotted-quarter tempo glyph. Fine as a first cut; a gap after cell 3 would match the beam break.
- Finder sort (finder.ts:82) is difficulty, quarter tempo, then title. At level 1 the tie at 80 is alphabetical, so the eight-bar phrase and the kick variations come before the money beat, and the half-bar fill before the one-beat fill. Until M3-27, tie-break by bar count before title (2-bar grooves, then 4-bar fills, then the 6- and 8-bar sheets).
- Practice screen empty state has two sentences that disagree ("Set a loop and press Play" then "Press Play. A pass counts..."); a loop is not needed to record.
- 1-ride-beat-hihat-foot is rated 1 with four limbs (ride, snare, kick, hi-hat foot on 2 and 4). By my calibration a fourth limb is the new thing and that is a 2; not re-rated during the UI review, flagged for a catalogue pass.

## Finder notes
- matchesAnswer ANDs every filter inside one answer. "My feet" is (kick doubles | hi-hat foot | four on the floor) AND (RF | LF), so limbs RF alone does not surface a chart: dropping a technique tag really does remove a chart from an answer. Same for "Faster hands", which is kind rudiment AND one of single strokes / double strokes / paradiddle.
- Genre only ranks, and a chart with no genre matches every genre answer, so pad rudiments always come back.
- Default sort is difficulty then tempo, so a fast chart sinks to the bottom of its level. That is what keeps 2-punk-eighths-160 at 160 from being the first thing a beginner sees.
- Coverage after the 2026-09-08 batch: "Fills and breaks" is 5, 4, 2, 1 across the four level bands (was 2, 2, 2, 1). "My feet" at 4 to 5 is still one chart. Genres metal/punk and latin/reggae have two charts each, both at levels 2 and 3.

## Taxonomy gaps to raise with the product owner
- No word for a shuffle or triplet feel. Authors reach for "tempo control" as a placeholder; I emptied techniques on 2-shuffle-hihat-backbeat instead. feel=shuffle already carries it, but the focus question cannot ask for it.
- Ruled 2026-09-08: the teacher's sheet now carries "hand-foot combinations" instead of the invented "kick placement", and that is honest: beats 2 to 6 put the kick on an and (or on every beat) against steady hand eighths, which is coordination. The money beat carries `[]` and should keep it: kick on 1 and 3 only joins a hand note that is already there, nothing to coordinate. The two charts should not agree. Rule: tag hand-foot combinations when the kick lands somewhere other than on 1 and 3 under a steady hand, or when the kick pattern is the lesson.
- "hand-foot combinations" is in no finder answer, so it is descriptive only. The sheet still does not answer "My feet". Suggest to the product owner: add it to the "My feet" techniques list, or add "kick placement" to the taxonomy and that answer.
- "tempo control" remains on 1-quarter-note-hats, 1-four-on-the-floor, 1-eighth-note-kick-and-of-2, 1-crash-on-one-two-bar-phrase and 2-three-four-beat as filler. The money beat shipping with `[]` is the precedent; those five should follow in a tag-only cleanup.
- "Faster hands" lists single strokes, double strokes and paradiddle only, so a flam or drag study is invisible to it. Add flams, drags and buzz roll to that answer.

## Tags: placeholders and vocabulary
- `techniques` may be empty. Both validators accept `"techniques": []`; 2-shuffle-hihat-backbeat and 1-money-beat ship that way. Never reach for a filler tag.
- Neither validator checks `tags.techniques` or `tags.genre` against taxonomy.json, so an invented term passes both suites and silently drops the chart out of any finder answer naming it. Check tags against taxonomy.json by hand on every review.
- One invented term still live: "triplet fill" on example-ghost-groove.chart.json (a non-catalogue fixture).
- "single strokes" on a groove or fill chart has no finder effect ("Faster hands" ANDs it with kind rudiment); it is descriptive and the fill charts all carry it. "crash placement" belongs on any chart whose point includes landing a crash on 1 after a fill.
- The schema does not constrain `id` beyond string. Several catalogue ids use L, O or U, which ULID excludes. Not a chart concern; mentioned to the tech lead.
- Techniques in the taxonomy that no chart uses: drags, rimshot, double kick, hi-hat splash, cymbal choke, metric modulation. Genres with one chart: jazz, metal, punk, reggae, latin, gospel, country, electronic, soul. hip-hop and world have none.

## Catalogue as a teaching sequence
- After the 2026-09-08 batch the month-one path exists end to end: quarter hats, money beat, kick variations (teacher's sheet, now a groove), four on the floor, half time, one-beat fill, half-bar fill, eight-bar phrase with fills and crashes, and eight on a hand on the pad. Fills step 1, 1, 2, 2, 3, 4 with no jump.
- Every catalogue groove is still two bars; the eight-bar phrase is the only chart of homework shape. More of that shape (twelve-bar, or an eight with a kick variation) is the next thing missing at level 1 to 2.
- Still missing from the shelves I named: a level 2 half-time hip-hop beat (hip-hop has no chart), a level 2 straight 6/8 or waltz that is not a shuffle, any double-time feel, and anything at level 5 beyond the gospel etude.
- Kind counts: 29 groove (with the teacher's sheet), 8 rudiment, 7 fill, 1 etude, 0 exercise. The library's kind chips are derived from the charts present, so the Exercises chip is simply gone.

## App behaviour that changes what I write
- The chart's `notes` field is shown on the chart screen under the notation, headed "How to practice this" (M3-15, shipped 7 September). The first sentence a student reads is the rating reason, so write it as something a student can use.
- Counts default off and drum labels default on only above a wide viewport, so a level 1 chart opens on a phone with neither. docs/renders/teacher-beats.png has both.
- `bar.text` renders as an italic note above the bar and is the only place for a per-bar instruction. The editor cannot write it.
- The library lists every *.chart.json under fixtures with no filter on rights.status, so the conventions sheet and the ghost-groove example show to students.
- The editor writes 4/4 only, eighths or sixteenths, one voice or hands up and feet down, with accent, ghost, flam, cross-stick, open and closed hi-hat, sticking, a Label per bar and the "How to practice this" line. No triplets and no meter change; repeats, simile, endings and bar text it cannot write but carries through untouched. M3-5 (meters, repeats, copy a catalogue chart) is ruled below.
- Play always loops: `setLoop(null)` loops the whole chart, so a chart never plays once and stops. Repeats are expanded first, so a written repeat only changes how long one pass is (and therefore the pass counter and the practice record), never whether playback stops.
- The count row is derived by `countLabels` in `packages/engrave/src/rhythm.ts`: quarter-beat meters (2/4, 3/4, 4/4) count "1 + 2 +" or "1 e + a"; compound and irregular meters count every eighth, so 6/8 is "1 2 3 4 5 6", 12/8 "1 2 ... 12" and 7/8 "1 2 3 4 5 6 7". That is the first-year spelling and needs no engraver change. Every catalogue chart writes repeatStart on bar 1 and repeatEnd on its last bar: x4 for two-bar grooves, x2 for four- and eight-bar charts, x4 for pad sheets; only the triplet fill uses endings.
- Practice is recorded only when the transport wraps a pass; a student with the phone on the stand and Play never pressed records nothing.

## Terms defined
- shuffle: a beat counted in threes where you play the first and third of each three and leave the middle out.
- one drop: a reggae beat with nothing on beat 1, the rim and the kick landing together on beat 3.
- feathered kick: a jazz bass drum note played so softly you feel it more than hear it.
- cross-stick: the stick laid flat across the drum, tip on the head and shoulder on the rim, for a wood-block click instead of a backbeat.
- inversion (of a rudiment): the same sticking loop started one note later, so the doubles move to a different part of the beat.
- flam: two sticks landing almost together, one just before the other, from two different stick heights.
- money beat: the everyday rock beat, hi-hat on every eighth, kick on 1 and 3, snare on 2 and 4.
- backbeat: the snare on 2 and 4, the beat you clap to.
- eight on a hand: eight strokes with one hand, then eight with the other, the first stick control exercise.
- double stroke: two strokes in a row with the same hand, both the same volume.
- half-bar fill: a fill that takes beats 3 and 4, half the bar, before you land back on 1.
- pass: one time through the loop from start to end; the app counts a pass only when it reaches the end.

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

## A teacher's line on a chart (8 September 2026, ruling on M3-14)
- A whole-sheet line ("count out loud, five minutes a day") is what I write on nearly every sheet; a direction over a bar is one sheet in four. The student reads the thing next to the notes at the kit; the whole-sheet line is read once at setup. Tempo and loop already travel in the link (M3-16), so the line is for the how, not the numbers.
- Ruled: editor gains a textarea writing chart.notes, labelled "How to practice this", placeholder "Count out loud. Five minutes a day, hi-hat first, then add the kick.", below the grid, two lines growing to three, maxLength 200. Same heading in editor, chart screen and catalogue; no "From your teacher", the app cannot know who wrote it.
- Ruled: no per-bar direction control. Label (bar.section, 12pt italic) and bar.text (10pt italic) land in the same header row above the bar and read the same on a stand; a teacher types "fill on 4" into Label. If ever built: "Cue", placeholder "fill on 4", maxLength 24.

## Editor, second cut (8 September 2026, ruling on M3-5)
- Meters written in year one, most to least: 4/4 (nearly everything), 6/8 (the slow ballad beat, hats on six eighths, kick 1, snare 4), 3/4 (waltz, country), 12/8 (slow blues, month two). 2/4 I write only as a short bar inside a 4/4 chart, never as a chart's meter; 5/4 and 7/8 are year two at the earliest (the catalogue's 7/8 is a level 4). Ruled: the time signature control offers "4/4", "3/4", "6/8", "12/8" in that order, one choice for the whole chart like voicing, no per-bar changes. 3/4 alone is not enough: it is the cheap one (same quarter counting as 4/4) and the rarer one; 6/8 must ship with it. 12/8 rides along on the same compound machinery and is the meter of the catalogue's own blues, which "Edit a copy" would otherwise refuse.
- 12/8 over 6/8: one bar of 12/8 is one bar of the song, backbeat on groups 2 and 4; the same beat in 6/8 takes two bars with the snare on group 2 of each and reads as a ballad in six. Keep both.
- Count row per meter: 3/4 "1 + 2 + 3 +" (sixteenths "1 e + a 2 e + a 3 e + a"); 6/8 "1 2 3 4 5 6"; 12/8 "1 2 3 4 5 6 7 8 9 10 11 12". "1 + a 2 + a" is the spelling for a student who already feels the two big beats, and by then the printed counts are off. Grid cell headers use the same words as the count row and draw the group divider after cell 3 in 6/8 (and 3, 6, 9 in 12/8), where the beams break.
- Compound tempo: 6/8 and 12/8 write `{bpm, unit: "1/4", dots: 1}` and the stepper shows the dotted-quarter glyph, never quarter = N. New 6/8 chart default: hats on all six eighths, like 4/4's eight.
- Repeats on my own sheets: a two-bar beat gets the dots and no number; "loop it" is spoken. A number goes on only when the length matters (a phrase that has to be eight bars twice before a fill, or a pad sheet). An eight-bar phrase gets dots at bar 1 and bar 8 around the whole phrase. First and second endings are not on a first-year sheet; "three times then the fill" is written out as four bars. Ruled: no endings in the editor; a copied chart's endings pass through untouched.
- Editor repeat control, superseded on review (M3-72): one chart-level line under the preview, "Repeat bars [1] to [8], play [2] times" with steppers and Remove, not a row per bar. Count 2 to 8, default 2, which prints dots only (the engraver adds xN only above 2). A new chart has no repeat. Repeats are ink plus pass length; no play-once mode.
- Copying a catalogue chart: button "Edit a copy" in the slot "Edit this chart" uses for own charts, shown only when `gridFromChart` accepts the chart; otherwise the editor's existing refusal line stands in its place. The copy is saved at once (New chart precedent) and opens in the editor with the title selected; status line "Copied to My charts. Now give it a name." Title unchanged (no "Copy of"), notes cleared, tags dropped, bars and everything on them kept, rights original and private. No provenance on the library row: the My charts section and the saved time already say whose it is, and after one tap the origin is not true any more.


## Click, count-in, titles and level words (8 September 2026, rulings on M3-65, M3-71, M3-74)
- Click rule, no per-chart judgement: the click lands on `beatGroups(ts)` starts in every meter, at every tempo. 4/4 four quarters, 3/4 three, 6/8 two dotted quarters, 12/8 four, 7/8 [2,2,3] three uneven clicks, 5/4 [3,2] two. Never on the eighth in compound: the tempo mark is in dotted quarters, the hi-hat already plays the six, and a click that doubles the hi-hat gives nothing to lean on. A slow 6/8 (dotted quarter 50 to 60) still clicks in two; the student who needs the six turns on As written. Beat one stays louder.
- Count-in rule: one bar of beats in the same unit; two bars when a bar has fewer than three beats (2/4, 6/8, 5/4 as [3,2]), so a count-in is never two clicks. 4/4 four, 3/4 three, 12/8 four, 6/8 four across two bars, 7/8 three uneven. Beginners do not get the eighths clicked in; the Beats voice says the group numbers (6/8 "1 2", 12/8 "1 2 3 4") and As written speaks every syllable, both settled.
- Teacher's sheet title ruled: "The money beat and five kick variations", subtitle "Six one-bar beats: hi-hat on every eighth and snare on 2 and 4 in all of them, only the kick moves". Section labels "Beat 1" to "Beat 6" stay: the number is what gets said across the room ("play beat 3") and the count row above already shows where the kick is. author and rights.author "Teacher" is a role, fine.
- Library level word ruled: "Level 1" to "Level 5" on the row, never the taxonomy labels (a teacher says "level 2 work"; "Advancing" and "Advanced" are the same word at a glance on a phone). Taxonomy labels belong in a legend or the finder, as "Level 2, Getting comfortable". Sort control: "Easiest first", "Hardest first".
- Dock ruled: the four-state count button is "Metronome" (Off, Click, Beats, Written), so "Metronome Off" beside "Count-in ON" reads as two controls. The landscape notation toggle shows the word "Key" (text, no question mark), aria-label "Notation key"; a question mark on a stand reads as app help, and what a drummer wants is the symbol key.

## Editor one bar at a time and the single dock (8 September 2026, review of M3-72, M3-73, M3-74)
- Editor layout now: header, meter, Counts, voicing, preview capped under half the phone height (scrolls to the open bar, dashed box round it, tap a bar to open it), the repeat line, then a list of collapsed bar rows ("Bar 4 ... 8ths") with one open grid; dock at the bottom is Undo, Redo, tempo stepper, Play, Saved. Delete chart moved to the Menu drawer under a rule, red text.
- The open grid and the preview are 700 css px apart when bar 8 is open (preview at about 240 to 630, bar 8's grid at about 1330), so on a phone you never see the note appear when you tap a cell. Asked for the preview to pin under a scrolled-away header, or the tap to scroll the open bar's header to sit right under the preview.
- Collapsed rows show only Label (bar.section). bar.text ("fill on 4") and simile are invisible in the list and Label is empty on an open bar that carries text, so on a copied catalogue chart "the bar with the fill" cannot be found from the list. Asked for the row to print section then text, and "as bar 2" on a simile bar.
- The editor preview prints no bar numbers; the chart screen does. Asked for the same numbers so "Bar 8" in the list and the eighth system tie together.
- The dashed highlight box clips the bar's header row (the italic text sits on the dashed line in bar 8). The box must include the label row.
- The repeat line wraps at 390 as "Repeat bars - 1 + to - 8 + , play" / "- 2 + times Remove"; wrap before "play" so the second line is a phrase.
- Chart screen dock is one row: Loop OFF, Metronome OFF, Count-in ON, minus, tempo, plus, Play; the handle above it opens a sheet whose first row is Back, Favourite, History, Key, settings, Rewind, then tempo (slider, Written, 75%, 50%, Tap tempo), loop. Landscape puts those six as icons left of the same dock and the whole eight bars fit in two systems.
- Judged: Back and the Key behind the handle is acceptable. Back also lives top-left in portrait and in the dock in landscape, and the drum labels (CR HH SD BD) now print on the first system at 390, which does most of the Key's work; one pull of the handle teaches the row. Rewind in the sheet is fine only if stop then Play restarts from the loop start; if Play resumes, Rewind belongs in the dock.
- The toggles' second line says OFF/ON, but the amber fill already says that. Second line should carry the mode (Click / Beats / Written) and the loop range ("Bars 3 to 4"); saves the width for the tempo minus and plus, which are the most-pressed targets after Play at the kit.
- "Keys: T taps, the up and down arrows nudge by 1" is laptop copy on a phone; show only with a keyboard.
- Still missing from my first review: "Tap a bar to start a loop." is still a header line above the first system in portrait (asked for it to live in the Loop button). Where "Edit a copy" went is unverified (not in the header any more, not in the visible sheet).
- Landscape: the sticking under the last system (R L R L) touches the dock's top edge; needs about 10 px more bottom padding.
- Library rows: "Level 4" plus five dots on the meta line works; when the meta wraps, line 2 starts with a stray separator dot ("· Level 4"). Put Level first or drop the separator at a line start.
- Reviewing captures: the editor's fixed dock lands mid-page in a full-page capture and covers the grid's count header and Crash row; it is a capture artefact, not a layout bug.

## Practice that counts and Your first month (9 September 2026, rulings for 1.1)
- Your first month, ruled and built (M3-27): twelve charts, ten at level 1 and two small level 2 steps, in `apps/web/src/firstMonth.ts`. Order: quarter-note hi-hat beat, money beat, eight on a hand (the daily warm-up from then on), four on the floor, kick on the and of 2, the teacher's sheet, crash on 1, one-beat snare fill, half-bar snare fill, eight-bar phrase, four sixteenths on beat 4, half-time feel. First thing after: the ride beat with the hi-hat foot on 2 and 4, which is really level 2 content by the fourth-limb rule whatever its tag says. Not in month one: the kick double on 3 (foot doubles in week four stiffen an ankle), open and accented hi-hat, pad doubles and paradiddle, shuffle, 3/4, punk at 160, the one-bar fill round the kit.
- Ready-for-next signal is time, never a score: about a minute at the written tempo with nothing stopping, said as four passes for two and four bar charts and two passes for the six and eight bar ones. The card states it and never checks it.
- Only a played pass knows a tempo. A tap is a claim, a timer is a clock. Neither writes a tempo, and neither ever widens the range M3-55 will read as progress.
- Hand logged day line: "logged by hand"; timer day line: "12 min on the timer"; a tap on a day with passes is absorbed. Total lines count days of any kind, passes only from passes, and add minutes now that a timer makes them real. No denominators, no streaks, never "missed" or "0 days".
- Timer default 10 minutes, choices 5, 10, 15, 20, 30. One sound and "10 minutes done." at the target, and the timer keeps counting: at the kit you finish the phrase. One chart per timer; while it runs, passes on that chart add passes and tempo but no seconds.

## Sheet, tap and timer read from the stand (9 September 2026, second ruling, on the build)
- Measured at 390x844 from 2x captures: the sheet opens to 55vh (464 css px). Tools row about 90, Practice as built 318 (tap 44, five chips wrapping to two rows 100, Start timer 44, note 76), so the TEMPO heading lands on the dock row and the slider is under it while the tempo readout's label promises "Show tempo slider". A two-row Practice (tap row, timer row, no paragraph) is about 140 and brings the whole Tempo section back above the row; on a 667 tall phone the slider still shows. Tempo first would hide the tap row on a 667 phone, which is why Practice stays first.
- Ruled: the tap stays first in the sheet, one row, two taps from opening the chart (handle, tap), no fold. A remembered fold was refused: a third tap for the student it is for, nothing visible gained for the Play-only student. "Undo visible all day" means Undo stands beside the mark wherever the mark is shown; it never meant a control on the chart page.
- Ruled: one remembered target ("10 min", tap it to show the five), the five never at rest. Start timer, Start here and Next chart are plain buttons; Play is the only amber button on the chart screen and its sheet. The four-line explanation paragraph goes; the History empty states already say how a day counts.
- Ruled: the head is month line, title, subtitle, meta and nothing else. Timer line, loop hint and pass-lost alert move to a one-line status strip on the dock's grab bar (alert, then selection hint, then timer); the hint shows only while a bar is selected, never "Looping bars 3 to 4" at rest (the Loop button says that). Landscape hides the month line and keeps the timer on one line in the title row.
- Numbers: at rest the staff sits at 320 to 357 css px on a two-bar chart; the timer line adds 26, the hint 36 (min-height 2.7em). The money beat's three-line title puts its staff at about 371 to 408 before either; shorten that title to "The money beat" (catalogue change, the subtitle already describes it).
- Next card: open, under the paragraph, heading "Next in your first month" (the eyebrow's words repeated said nothing at the fold), plain button.
- All-charts screen before a parent sees it: chart title on its own line and the record under it in muted type (titles carry commas); week line order days, minutes, passes; "finished at 80 bpm" with the unit; a Back to Library in the app bar; empty-state copy should say where the tap is (behind the handle above Play).
- Defect found: styles.css hides .dock__sheet-tools inside the landscape query (line 1284) but the base rule at line 1703 comes later with equal specificity and wins, so the landscape side panel repeats the dock's icon row and loses about 100 px of a 330 px panel.
- Resolved from the 8 September list: the "Tap a bar" hint left the head; the Loop button's second line says "tap bar". Edit a copy sits under the notation.
- For the product owner: a forgotten timer writing four hours is a false record a parent reads. Suggest forgotten at twice the target (ceiling one hour at the 30 min target) and an undo of those minutes beside OK.

## Squares copy (9 September 2026, M3-50 copy before build)
- Spelling in the app is "practiced" (weekLine, the tap button), so the squares copy says practiced too, whatever the backlog line spells.
- Heading "Last eight weeks"; control is an aria-pressed button, "Show the last eight weeks as squares" / "Hide the squares", sitting where the squares appear, under the list, remembered on this device only.
- "Moved" is bpmLast on a chart's first passes day in the window to bpmLast on its last, either direction, needs two days with passes. bpmLast not bpmHigh: the finish is the tempo you were willing to play, the high includes the one you fell off at. Not min to max because a range has no direction.
- One chart per sentence, picked by most days with passes in the window, tie by latest lastAt. Never by passes: a two-bar groove racks up passes four times faster than an eight-bar chart.
- Shapes: "{days} practiced. {Title} went from {a} to {b} bpm." / "..., and {n} other charts changed tempo." / "{Title} held at {bpm} bpm." / "{Title} is at {bpm} bpm." (one day) / "{days} practiced, {min} min on the timer." / "{days} practiced, logged by hand."
- Returning line triggers at 14 days since the last day with anything, reads the whole record not the window, sits in the week line's slot above the list whether the squares are on or off: "Last time you finished {Title} at {bpm} bpm. Start a little under that." / "Last time was {Title}. Start at a tempo you can play clean."
- No weekday or month labels on 12px squares; one caption line orients ("Today is the bottom right square...") and the list below carries the dates.

## Reading a photographed sheet: good draft, refusal, scoring (12 September 2026, on the Opuscan question)
Photo import was cut from the product later the same day, so the scoring and the go line below are archive. The one-bar proofreading test, the absence-versus-presence rule and the definition of a good draft stand on their own and apply to any draft a person has to confirm.
- The one-bar proofreading test, which generalises the earlier visible-wrongness ruling to any reader: put the draft beside the paper and read one bar. If the difference shows inside that bar, hand it over. If it is only findable by comparing the whole page, or by noticing something absent, refuse. Wrongness is a presence, loss is an absence, and drummers proofread presences.
- By that test: a dropped drum line is invisible loss, refuse (it also survives the listening check, since hands without the kick plays back as a coherent hands-only pattern). Two drums collapsed onto one line is the worst case on the list, refuse: every note present, every bar sums, it grooves, and the student learns the wrong limb going to the wrong place. A rhythmically valid bar that is not the bar on the page is visible, hand it over and band it, because a student checks a bar by the shape of the groove and hears it on the first loop. A bar read at the wrong note value is visible too (the count row, the tempo mark, and it feels like half speed). A wrong meter or a barline cut in the wrong place stays a refusal, and now there is a reason: each bar looks fine alone and the error lives in where the bars were cut.
- One row read as two drums is visible (you see a tom note you did not write) and is handed over. Only the collapsing direction is loss.
- Cheap absence check that needs no correct reading: the teacher's sheets carry drawn row labels. Count rows on the page against distinct drums in the draft. A row on the paper with no note anywhere in the draft is a refusal with a plain reason.
- A draft is good when you can confirm it by playing it, not by proofreading it. Measurable as three conditions, all required: every drum row drawn on the page has at least one note in the draft; meter, bar count and bar order match, with a pickup kept short rather than padded; and at most about a quarter of note-carrying cells need changing with no structural edit. A structural edit means re-reading, which fails the headline test.
- Worse than typing from scratch, in order: anything missing, because you cannot proofread for an absence; a clean-looking chart with one wrong thing in it, which gets practiced where a mess gets binned in ten seconds; anything that sends you back to the top of the page.
- Typing a sheet in is itself reading practice, and for a beginner that is not waste. The time this feature saves is the teacher's, on sheets they wrote and already know. Measure it on the teacher.
- Score per sheet, not per drum line. Per-line accuracy averages absences in with errors, so eleven of twelve reads the same whether the twelfth is a wrong kick or a whole missing row, and it has no notion of the sheet being usable. Per sheet record a verdict of Keep, Bin or Refused, corrections as cells added, removed and moved with structural edits counted separately, absences in their own column, whether a sheet was handed over that should have been refused, and seconds both ways against typing. Keep per-line accuracy as a debugging number that never appears in the go line.
- Go line: Keep on at least 12 of 15, zero absences, zero handed over that should have been refused, and the photo path faster on the sheets it kept. One silent wrong sinks it on its own.
- The 15 sheets are chosen to cover what the teacher writes, not to be uniformly easy: two with a pickup, two with more than two labelled rows, two with handwritten margin text, one in 6/8 or 12/8, one with a triplet or shuffle bracket, one with two labelled exercises on a single staff line (the shape that caused the wrong-barline loss), and two photographed the way a photo really happens, at an angle under kitchen light on lined paper.
- Do not rebuild a per-call confidence gate. A benchmark decides about a reader once, and an engine's failures are systematic where a model's are scattered, which makes the per-call version even less informative than it already was.
- On a dedicated recognition engine: drum notation is optical music recognition's weakest corner, since one staff uses vertical position for instrument rather than pitch, with x heads, diamond heads, two voices on one staff and articulations that change the instrument. Read "supports engraved notation" as a claim about pitched music until a drum page proves otherwise. A student's handwritten assignment is the only paper that is both practiced daily and not already a file; method book pages are a shelf rather than a week's work and are someone's copyright, and a downloaded PDF needs a PDF import rather than a camera.

## Speech to chart, ruled against (12 September 2026)
- The one-bar proofreading test needs a referent that sits still. A photograph brings one and a spoken request does not, and an intention edits itself to match the draft: a person reading back a chart of what they said twenty seconds ago will accept it. So a spoken request is harder to confirm than a photographed one while looking easier, which is the dangerous part.
- Absence is worse in speech than on paper. An unmentioned hi-hat and a deliberate hats-less beat are the same object, where a drawn row label proves intent. The row-count check has nothing to count.
- Beginner request vocabulary, ranked by how often it is actually said: a song title (forbidden here and unactionable), a want ("something less stiff", "something faster"), mouth sounds (consonants map to drums, syllables carry no clock so no rhythm survives), humming, then counts. The only fully actionable form is the one a first-month student cannot yet say, and the want maps to the finder that already exists. You cannot ask a beginner to say the word they opened the app to learn.
- A teacher can say it fluently, but dictation only beats the grid on a page of variations where one thing moves, using a "same but" form. One bar is about twelve taps and no proofread, so dictation loses there. The week's page carries things that are not notes (the order, the circled bar, "count out loud", "get it to 84 by Tuesday"), so speech reaches about a sixth of an assignment.
- If speech is ever built: show the transcript as an editable sentence, because it is the only document a draft can be proofread against, and it catches mishearing ("the and of 2" against "the a of 2", one syllable and a sixteenth) even though it cannot catch "I meant bar 3". Output a finder query rather than a chart, because the worst outcome is then the wrong chart out of 45 correct ones, which a student spots in one loop and fixes with a tap.
- Ranked above any input feature for a first-month student: nothing about input at all (they need the next chart, and the ordered first month is that), then the six sound examples in the drum words brief, then more charts of homework shape. A week's assignment is eight to twelve bars and the catalogue stops at eight.

## Keep a copy offer (15 September 2026, ruling on M3-22)
- Trigger: five distinct practice days of any kind (pass, timer or tap, the same "anything on it" rule as the squares), counted across charts from `listPracticeDays`, not `latestPracticeByChart` (that is per chart). Five is a first week: by then a tempo has moved on a chart and the record is something a student would miss. A saved own chart lost as the trigger (fires on day one with an empty record, and writing is the rare action); returning after a gap lost (14 days off is after the loss risk, and the returning line already owns that moment).
- Home: the library, in the first-run card's slot under Continue, which is empty once practice exists. Never on the chart screen (sticks in hand) and never as a dialog.
- Once only: gone after one download or one Not now, a device flag like the home screen hint. Signed out only; signed in the account holds it.
- Copy rule I applied: name what is in the file, say "as they are today" so nobody reads it as a backup that keeps itself, and one plain sentence about why (a browser can clear it) with no alarm words.

## Own charts in the finder, first slice of M3-9 (15 September 2026)
- Section heading "Your charts": the finder speaks to the person ("your level"), so the section does too. "Mine" is the chip (the person's word for a filter), "My charts" is a place in the menu; neither is a heading over a list the app is handing over.
- Count never folded into the heading: "Your charts, 3" at arm's length reads as chart number 3. Count opens the line as words ("3 charts"), the heading slot holds the name.
- Line, level answered: "3 charts. No level on a chart you wrote, so they show at every level. Newest first." No level answered: "3 charts, newest first." A second list in a different order must always say its order, because the catalogue list just said easiest first.
- Focus the app cannot read from notes (steady beat, fills, less stiff, faster hands): no section, no line. A standing "cannot answer this yet" under the most-used focus is a permanent apology and a heading with nothing under it, which reads as a bug on a phone. The wonder costs one trip to My charts.
- Under the catalogue is right: this week's sheet on top, the student's own scribbles under it. The risk is discovery, so the sticky bar count and the live announcement should say the section exists once ("and 3 of yours").

## The Key: rests, dots, ties, tuplets (16 September 2026, ruling for the owner)
- Full ruling in the scratchpad file key-rests-coach-ruling.md of that session; the substance: rests get their own group "Rests in this chart" between Drums and Marks, one row per rest value the chart uses (longest first, dotted after its plain value), label the teacher's name ("Quarter rest"), muted line the length in this chart's counts worded as the instruction ("Wait one beat"; "Wait two counts" in 6/8 and 12/8 where the count row counts eighths), no meaning line per row, one group line instead: "Keep counting through a rest." for one voice, and for two voices "Rests low on the staff belong to the feet, the stems-down notes; rests high up belong to the hands. The other line keeps playing, so keep counting."
- Rest picture: ruled as the rest at the height the chart draws it with one note in the other voice; the expert's drawing was taken instead when it shipped (one rest at the single-voice height, the group line carries the voice), since the height is a placement rule and not a different sign.
- No note-value rows (Counts is the tool; the rest rows name the values in beats anyway). Dot, tie and tuplet are Marks rows after rolls and before sticking; the tuplet picture is the chart's own first tuplet copied as written, so a shuffle shows the quarter-eighth under the 3. Glossary terms to add: "dot", "tie"; "triplet" and "sextuplet" already exist.
- No rows for the clef (already drawn at the front of the drum staff), time signature, tempo mark or section name: the Key is for signs you decode, those are read.
- Census, 16 September: no level 1 chart has a rest; the first is 2-reggae-one-drop (eighth rests, single voice); level 3 up is nearly all two-voice with quarter and eighth rests in the feet line; most rest values in one chart is three; dotted notes in three level 3 charts; no catalogue chart has a tie; six have tuplets, all 3:2 or 6:4.
- Engraver defect seen on the owner's groove: crash and hi-hat on one stem at beat 1 (positions -1 and -0.5) overlap into one blob at 390. Reported to the notation-expert, not a Key matter.
