# Bar Line chart model v1.0

Companion to `barline-chart.schema.json`. The schema is the contract; this document explains the choices and the rules the schema can't express.

## Design goals

1. Notation-faithful. The file says what a drummer would write, so the engraver never has to guess. Durations, rests, tuplets and articulations are explicit.
2. Layout-free. No coordinates, no system breaks, no fonts. Two renderers (web, PDF) read the same file.
3. Import-friendly. MIDI, MusicXML and Guitar Pro map onto it without lossy detours.
4. Boring to validate. Pydantic and TypeScript types are generated from the schema; both ends run the same semantic checks listed below.

## Shape

```
chart
  schemaVersion "1.0", id, title    required
  subtitle, author                   optional
  createdAt, updatedAt               optional date-times
  tempo, timeSignature, swing        initial values
  kit                                per-drum overrides (rare)
  bars[]                             required, 1 to 200
    section, text, dynamic           annotations above the bar
    timeSignature, tempo             changes from this bar on
    repeatStart, repeatEnd, ending   repeat structure
    simile                           one-bar repeat sign; content still stored
    voices[]  (1 or 2)
      stem: up | down
      events[]
        event { dur, dots, rest | notes[], tie, tremolo, stemless }
          note { drum, art[], sticking R | L, velocity }
        tuplet { tuplet: {actual, normal, base, bracket}, events[] }
  tempo { bpm, unit, dots }          bpm counts the unit with its dots; default quarter
  tags, rights, playback, notes, x
```

## Time

Durations are strings naming a fraction of a whole note ("1/8"), plus a dot count. Positions are never stored; a note's position is the sum of the written lengths before it in its voice. This is exact for any tuplet and needs no tick resolution. Rendering and playback compute positions with rational arithmetic (`Fraction` in Python, a small rational helper in TypeScript). Never use floats for this.

A tempo is a metronome mark: `{ bpm, unit, dots }`, where `bpm` counts one `unit` with its `dots`, exactly as an event's `dur` and `dots` name a length. The defaults are a quarter with no dots, so the plain `{ "bpm": 80 }` every 4/4 chart carries means quarter = 80. Compound meters write the beat a teacher writes: a 12/8 or 6/8 chart says `{ "bpm": 64, "unit": "1/4", "dots": 1 }` and the engraver draws a dotted quarter = 64. Playback converts to quarter notes per minute with the same rational arithmetic as durations (bpm times the unit's written length over a quarter, so dotted quarter 64 is 3/2 of 64, quarter 96); the number is never rounded on the way. A bar's `tempo` keeps the unit in force unless it names one. The schema bounds the shape (unit from the duration list, dots 0 to 2); no semantic rule restricts which meters may use which unit, since a tempo change into 4/4 may legitimately keep a dotted pulse.

Tuplets are a wrapper around events. Written durations inside sum to `actual x base`; the wrapper occupies `normal x base` of real time. 3:2 over 1/8 is the eighth-note triplet; 6:4 over 1/16 is a sextuplet; 5:4 over 1/16 is a quintuplet. Nested tuplets are out of scope for 1.0 and rejected by validation.

A wholly silent bar is written as one rest event of the bar's length (`1/1` in 4/4, `1/2` in 2/4, a dotted `1/2` in 3/4 and 6/8, a dotted `1/1` in 12/8) and is drawn as a centred whole rest whatever its written value, which is how a bar rest is printed in any meter.

## Voices

Two styles are both first-class:

- Single-voice (teaching style): one voice, stem up, every hit in a beat on one stem, no rests unless nothing is played. This is how method books and most teachers write beginner material (confirmed against a teacher's lesson sheet, fixture `teacher-beats.chart.json`). Beginner catalogue charts use it.
- Two-voice: `up` for the hands, `down` for the feet, each with its own rests. Used once kick and hand rhythms diverge enough that a single stem would misrepresent durations.

The chart stores whichever the author wrote. A display preference can collapse a two-voice chart to single-voice for reading when every feet event coincides with a hands event; the engraver never invents the reverse.

Convention: `up` is everything the hands play, `down` is kick and hi-hat foot. The engraver draws stems by the voice's `stem`, not by drum, so authors can break the convention (a floor-tom ostinato in the down voice, say) without a special case. Both voices are optional in a bar, but a bar must have at least one, and each present voice must be complete: its events sum to the bar length. A voice with no notes still carries explicit rests, which is how a drummer would write it.

The 16-slot grid from the prototype converts trivially: run the gap-to-next rule once at conversion time to produce explicit durations, then never again.

## Drums and the standard key

| id | staff position | head | GM note |
|---|---|---|---|
| crash | -1 (ledger) | x | 49 |
| crash2 | -1 (ledger) | x | 57 |
| china | -1.5 | x | 52 |
| splash | -1 | x | 55 |
| hihat | -0.5 | x | 42 closed, 46 open |
| ride | 0 | x | 51, bell 53 |
| tom1 | 0.5 | normal | 48 |
| tom2 | 1 | normal | 47 |
| snare | 1.5 | normal | 38, rimshot 40, cross-stick 37 |
| tom3 | 2 | normal | 45 |
| floor | 2.5 | normal | 43 |
| floor2 | 3 | normal | 41 |
| kick | 3.5 | normal | 36 |
| kick2 | 3.5 | normal | 35 |
| hhfoot | 4.5 | x | 44 |
| cowbell | -1 | triangle | 56 |
| tambourine | -1 | diamond | 54 |
| clap | 1.5 | slash | 39 |
| aux1 | -1 | triangle | 75 |
| aux2 | 4 | triangle | 76 |

Staff positions are in staff spaces from the top line (integers on lines, halves in spaces, negatives above). The table is `KEY` in `packages/engrave/src/rhythm.ts`. `kit` overrides can relabel a drum, move it, or change its head, which covers unusual setups without new ids.

Two heads on one stem under a space apart, a crash over a hi-hat or a snare
over a low tom, are set the way a second in a chord is set: heads are taken
from the stem's base outward, the first sits on the normal side of the stem,
and each head after it crosses the stem when it is under a space from the
previous head and that head is on the normal side. The stem, beams, flags,
marks, counts and labels stay on the chord; the displaced head takes its own
dots, parentheses and tie end with it, and one ledger line per row spans the
chord. The gap after the onset (before it, for a down stem) grows by the shift
so the next head stays clear. Nothing is stored for this; the engraver derives
it from the key positions, kit overrides included.

## Articulations

Rendered marks, all per note:

- accent `>`, marcato `^`
- ghost: parentheses around the head
- flam: grace note before the head; drag: two grace notes; ruff: three
- rimshot: head with a slash; crossStick: x head on the snare position; rim: circled head
- open `o` above the note, halfOpen `ø`, closed `+`; used on hihat, allowed on any cymbal
- bell: diamond head on the ride position; edge: default x head, playback only; choke: `+` after the note with a short apostrophe
- dead: dead stroke, a `+` above the note, the same mark as a closed hi-hat. A dot inside the head is the alternative some publishers use; which one the teacher expects is an open question on the conventions sheet (`docs/conventions-sheet.md`, bar 8)

Per note: `sticking` is `R` or `L`, drawn below the staff under the note. Most charts leave it out; the pad and rudiment charts in the catalogue carry it on every note, and the editor keeps it through a round trip.

Per event: `tremolo` 1 to 3 draws slashes on the stem; 3 is the buzz roll and the engraver draws a `z`. `tie` connects to the next event's matching drums. `stemless` draws the heads with no stem and keeps them out of any beam.

Playback interprets articulations as sample selection and velocity; `velocity` on a note is a playback override and is never drawn.

## Beaming

Beams are derived, never stored. Rules for 1.0:

- Even quarter meters (2/4, 4/4): eighth notes are beamed per half bar when the half bar contains only eighth notes (4/4: 1-and-2-and under one beam, 3-and-4-and under another). Any sixteenth, rest or longer note in that half bar breaks it into per-beat groups. Odd quarter meters (3/4, 5/4) beam per beat, so six eighths in 3/4 read 2+2+2.
- Sixteenths are always beamed per beat.
- Compound meters (6/8, 12/8): beam per dotted-quarter group.
- `timeSignature.beaming` overrides the grouping for irregular meters (5/4 as [3,2]).
- Secondary (sixteenth) beams break at the beat; partial beams point toward the note they belong to.

## Counts

Renderers may draw counts above the staff derived from the time signature and the finest subdivision present in each beat: "1 2 3 4" over quarters, "1 + 2 +" where eighths occur, "1 e + a" for sixteenths, "1 trip let" for triplets. Compound and irregular meters count every written unit ("1 2 3 4 5 6 7" in 7/8), adding "+" only under a sixteenth. Counts name onsets; a syllable never sits where nothing can happen. Never stored.

## Spacing

Horizontal spacing is derived, never stored, and it is proportional rather than linear: a bar is not divided into equal slots per unit of time. The onsets of a bar are the union, over every voice, of each note and rest start. Every gap between two consecutive onsets takes at least a minimum width from a publisher table indexed by the gap's length: whole 40, half 34, quarter 28, eighth 22, sixteenth 16, thirty-second 13 pixels at the reference staff size. A gap of a length between two table entries (a tuplet member, a dotted gap) interpolates between them in log2 time, so tuplets are spaced by their real length. On top of the gap, a parenthesised ghost note adds room on each side, a flam, drag or ruff adds room for its grace notes before the head, and a dot adds room after it. The bar's need is its fixed pads (time signature, repeat signs) plus these gap minimums.

Bars in a system take unequal widths: the slack beyond the bars' needs is shared in proportion to need, so a bar of sextuplets is wider than a bar of quarters, and inside a bar each gap grows in proportion to its minimum, so even eighths stay even. A `simile` bar holds only the one-bar repeat sign and takes only that sign's width. The page never goes below the widest bar's need; when it would, the page grows so the reader scrolls sideways rather than the glyphs shrinking.

Playback follows the same map. A bar's position-to-x function is piecewise linear between onsets, and the numeric variant used by the playhead (`xAtNumber`) runs through the same pieces, so the playhead crosses each onset exactly when it sounds and its speed changes from gap to gap: slower over a long gap, quicker through a dense one.

## Repeats

`repeatStart` on the first bar of the passage, `repeatEnd: n` on the last bar with n the total number of times through. `ending` marks volta brackets. `simile` renders a one-bar repeat sign but the bar still contains the full content so playback, MIDI export and search never need to resolve the sign. Expansion into a linear bar list for playback is a pure function shared by both sides.

## Validation beyond the schema

Both the Python service and the TypeScript client enforce these; the schema alone can't:

1. Every voice's events sum exactly to the bar's time signature.
2. Tuplet inner sum equals `actual x base`.
3. No two notes in one event share a drum.
4. Articulation applies to the drum: `open`, `halfOpen`, `closed` only on cymbals; `bell`, `edge`, `choke` only on cymbals; `rimshot`, `crossStick`, `rim` only on drums; `ghost` and `accent` not together.
5. `ending` numbers within a repeated passage are contiguous from 1.
6. `repeatEnd` has a matching `repeatStart` earlier or at bar 1.
7. Drum ids not in the enum must be declared in `kit`.
8. `rights.status = published` requires `rights.source != imported`.
9. A chart has at most 200 bars and a voice at most 64 events (counting inside tuplets); a title, author, subtitle, notes, section or text is at most 120, 120, 200, 2000, 40 and 40 characters. The schema carries the same bounds; the rule exists so a client that does not run the schema still refuses a chart the engraver would choke on, since a chart arrives by link and by file as well as from the editor.

## Importer mapping

MIDI: channel 10 notes map through the GM table above; velocity is kept on the note; hits are quantized to a grid chosen by the importer (16ths, or triplets when the onset error is lower), then the gap-to-next rule produces durations. Anything the quantizer was unsure about goes into `x.import.warnings` for the author to fix in the editor.

MusicXML: percussion parts map by `instrument` name and `notehead`; tuplets, ties, dynamics, sections and repeats map directly.

Guitar Pro: drum tracks use GM numbers, so they map like MIDI but with explicit durations and no quantization.

## Versioning

`schemaVersion` is a string. Minor versions (1.1) add optional fields only and readers must ignore unknown fields in `x`; strict readers reject unknown fields elsewhere. Major versions get a migration function in both languages, tested against a fixture set. Stored charts are migrated on read, never in place, until an explicit rewrite job runs.

## Out of scope for 1.0

Nested tuplets, cross-staff notation, multi-percussion staves, lyrics, chord symbols, grace-note groups other than flam/drag/ruff, and stem direction per note. Each has a natural home in a 1.x or 2.0 without breaking the shape above.
