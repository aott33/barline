# Drum words: the brief for M3-48

The owner, practicing the backbeat with one ghost note, could see the ghost note
on the staff and did not know what a ghost note is. M3-48 is the answer: tap a
word you do not know and read what it means. This brief scopes it, from the
product owner's and the drum-coach's readings of the app on 9 September 2026, so
the owner can decide how much to build.

## What is true today

- No technique word is printed on the chart screen. `tags.techniques` drives
  search and the practice finder and nothing else. The words a student meets on
  screen are the library row (Straight, Eighths, the tempo, Level 1), the title
  and subtitle, the How to practice this paragraph, the Key sheet's labels and
  one gloss line in the finder. So "make the words on screen tappable" begins
  with putting the words on screen.
- The coach's plain definitions in `taxonomy.json` (`plainTerms`) number 13
  against 28 technique tags, and the words a first-month student actually stops
  on are mostly not techniques at all: beat, bar, the and, eighths, backbeat,
  fill, tempo, count-in, straight, one stem, level.
- The Key sheet (the chart's Key button) already draws every drum, mark and sign
  in the chart with an excerpt. It answers "what is that sign" and not yet "what
  does it mean".
- One chart carries the tag "triplet fill", which is not in the taxonomy and the
  validator did not catch. Fix the chart and add the check before this ships.

## Decisions both reviewers made

1. **Two stages, and stage one is words.** Tapping the staff itself is not built
   until the words have been used. When it is revisited, build it word to staff:
   tap Ghost note in the Key and every ghost note on the staff lights up. Word to
   staff needs no 44px target on an eight pixel notehead and never fights the
   loop handles or the playhead; staff to word does both.
2. **The words row.** One muted row under the notation, above How to practice
   this, reading the feel, the subdivision and the techniques: "Straight ·
   Eighths · ghost notes". Each word is a chip. Under the notation so the first
   system never moves. This is where the owner was standing when the question
   came up.
3. **A popup, not a page, on the tap.** A chip opens the bottom sheet the Key
   uses, titled with the word, one line and one sentence, Close. Playback keeps
   running; the student is back in one tap.
4. **The Key carries the meaning.** Under each drawn mark and sign, the same
   line. No tap: the Key is already the tap. The marks row at 120px a column
   cannot hold a sentence, so that section becomes a list, drawing on the left
   and words on the right.
5. **Not in stage one.** Links inside the teacher's paragraph or the subtitle
   (prose that needs a link is prose to rewrite); taps on the library row (the
   row is one link that opens the chart); taps in the finder (its answers are
   already the plain words); anything on the staff.
6. **Content first, in one place.** The coach writes the words before anything
   is built: a new `terms` object in `taxonomy.json`, one entry per word, a
   `line` of at most fifteen words that stands alone before its first comma
   (the finder cuts there) and an optional `more` sentence of how it feels or
   what to do. Keys are the tag ids where one exists, so a chip looks its word
   up with no mapping table. `plainTerms` stays until the finder reads `terms`.
   The 28 first-month entries are in the appendix, ready to paste; 15 month-two
   entries follow when their charts enter the sequence; 7 words no chart uses
   are not written at all. Groove, feel and rudiment are not defined: beat does
   groove's job, feel never stands alone, and copy should say sticking pattern.
7. **Length.** One line, plus one sentence, never a paragraph. On the Key the
   line alone, because the drawing is the second sentence.
8. **Sound examples later.** Six words are about the ear and worth a two-beat
   example on the chart's own kit, never while the transport plays: ghost note
   against a full snare, accent against plain, open hi-hat against closed, flam
   against a single, shuffle against straight, half time against the money beat.
   After stage one has been used.

## The one open decision: a page in the menu

The product owner says no menu row in stage one: the menu is at nine rows, a
page of definitions is the lecture the house rule forbids, and the vocabulary is
taught where the word is met. If a page ever exists it is reached from the Key,
not the menu, and decided after two weeks of use.

The coach says yes, as a backstop rather than the teaching: a teacher never hands
a glossary over, but the app student meets "Straight · Eighths" on the library
row before opening any chart and reads at 9pm with no teacher in the room. One
page called Drum words (not Glossary, a textbook word), under Help me choose in
the menu, grouped the way the words are met rather than alphabetically:
Counting, The beat, Marks on the page, Hands and feet, Levels. Same line and
sentence as the tap, one source, every tap sheet ending with "All drum words",
no search at forty entries. Built after the tap, as one list.

Recommendation: build the page, as stage 1b, a week after the tap ships, and
put it in the menu under Help me choose. The reasons the coach gives are about
the student the product is for, and forty one-line entries grouped by where they
are met is a reference card, not a lecture. Reaching it from every tap sheet as
well as the menu costs nothing. The owner decides.

Settled, 9 September 2026: the owner took the coach's side on the page and went
further, dropping the tap altogether as unnecessary at this stage and taking its
line off the public page. So the words reach a student in two places, the page in
the menu and the Key, and the staff itself (stage two) is cut rather than
deferred. Everything else in this brief was built as written.

## Sizes and the done condition

- Content: half a day, the drum-coach (the appendix is most of it).
- Stage one: one to two days, frontend dev. The words row and its sheet, the
  Key's lines and list layout, the articulation to word mapping, the tag check,
  tests, the changelog line.
- Stage 1b, the page: one day.
- Sound examples: one day, after stage one has been used.
- Stage two, word to staff: three to five days, notation-expert on the
  highlight, after stage one has been used.

Done for stage one, in one sentence a visitor could check: open any catalogue
chart, tap a word in the row under the notation, read one plain sentence saying
what it means, close it with one tap, and find the same sentence under that mark
in the Key.

## Appendix: the first-month words, ready for `taxonomy.json`

The coach's entries, in the order a first-month student meets them. `line`
stands alone before its first comma; `more` is optional.

```json
"terms": {
  "beat": { "line": "One count of the bar, the pulse you tap your foot to.", "more": "In 4/4 there are four beats in a bar, counted 1 2 3 4." },
  "bar": { "line": "A group of beats between two upright lines on the staff, four beats in 4/4.", "more": "The bar numbers above the staff are how you say which one you mean." },
  "count": { "line": "Saying the beats out loud as you play: 1 2 3 4, or 1 and 2 and 3 and 4 and.", "more": "Turn Counts on and the words sit above the notes." },
  "the and": { "line": "The halfway point between two beats, the word you say between the numbers.", "more": "The and of 2 is the note just after beat 2 and before beat 3." },
  "quarter": { "line": "One note per beat, counted 1 2 3 4." },
  "eighth": { "line": "Two notes per beat, counted 1 and 2 and 3 and 4 and.", "more": "Beginner beats put the hi-hat on every eighth." },
  "sixteenth": { "line": "Four notes per beat, counted 1 e and a.", "more": "Twice as fast as eighths at the same tempo, so count them out loud before you play them." },
  "backbeat": { "line": "The snare on beats 2 and 4, the beat you clap to.", "more": "Make it the loudest thing you play and keep every one the same size." },
  "money beat": { "line": "The everyday rock beat: hi-hat on every eighth, kick on 1 and 3, snare on 2 and 4.", "more": "Nearly every rock and pop chart is this beat with something added." },
  "fill": { "line": "A short break where you leave the beat and play across the drums.", "more": "It ends on beat 1 of the next bar, usually with a crash, and the count never stops." },
  "tempo": { "line": "How fast the beats go, in beats per minute: 80 means 80 beats in one minute.", "more": "The number by the note at the top of the chart is the tempo it was written at." },
  "count-in": { "line": "One bar of clicks before the chart starts, so you come in on beat 1 with the beat already going." },
  "metronome": { "line": "The click that keeps the beat for you while you play.", "more": "Play with it on so you find out whether you rush or drag." },
  "straight": { "line": "Notes spaced evenly, the and exactly halfway between the beats.", "more": "The opposite of a shuffle or swing, where the and comes late." },
  "halfTime": { "line": "The snare on beat 3 only, so the beat feels half as fast while the hi-hat and the count stay the same." },
  "rest": { "line": "A sign for silence: nothing is played for that length.", "more": "Keep counting through it." },
  "sticking": { "line": "Which hand plays each note: R for right, L for left, written under the notes." },
  "single strokes": { "line": "Alternating hands, right left right left, one note per hand.", "more": "Both hands from the same height, so you cannot hear which hand is playing." },
  "crash placement": { "line": "The crash cymbal hit with the kick on beat 1, usually the first beat after a fill.", "more": "Then the right hand goes straight back to the hi-hat for the and." },
  "one stem": { "line": "The line on a note; beginner charts put every note in a beat on one stem.", "more": "Kick, snare and hi-hat that land together read as one thing." },
  "downbeat": { "line": "Beat 1 of the bar, the count you land the crash on." },
  "phrase": { "line": "A run of bars that belong together, usually four or eight, with the fill at the end.", "more": "Count the bar numbers on each beat 1 until the phrase feels like one thing." },
  "level": { "line": "How hard the chart is, from 1 to 5.", "more": "1 is a steady beat with everything on the beats and ands; 5 is four limbs doing different things at once." },
  "hi-hat foot": { "line": "Playing the hi-hat with your left foot.", "more": "Press the pedal so the two cymbals click shut, on 2 and 4 with the snare at first." },
  "ghost notes": { "line": "A snare note played so soft you barely hear it, written in brackets.", "more": "Drop the stick from about an inch off the head and let the backbeat stay three or four times louder." },
  "open hi-hat": { "line": "Letting the hi-hat cymbals ring open for a note.", "more": "The o above the note is open and the plus is closed; lift the left heel to open and press to shut." },
  "accents": { "line": "Notes you hit harder than the others, marked with a > above the note.", "more": "Get the extra volume from a higher stick, not from squeezing." },
  "dynamics": { "line": "How loud or soft to play, written as letters under the staff.", "more": "p is soft, f is loud, mp and mf are in between." }
}
```

Month two, when their charts enter the sequence: shuffle, swing, triplet,
sextuplet, cross-stick, one drop, dotted quarter, ride bell, buzz roll,
independence, odd meter, hand-foot combinations, tempo control, ostinato, grace
note; flam, double strokes, paradiddle, kick doubles, four on the floor, linear,
displacement, syncopation and single-voice carry over from `plainTerms` as they
stand.
