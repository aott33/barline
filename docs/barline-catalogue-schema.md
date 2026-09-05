# Barline catalogue schema and tag taxonomy v1.0

Companion to the chart model. This covers how charts are stored, found and governed, and the controlled vocabulary the practice finder runs on. The taxonomy itself ships as `taxonomy.json` so the client, the service and the authoring editor read one file.

## Principles

1. The chart document is the source of truth for notation; the catalogue stores denormalised columns for search and never edits the document.
2. Tags are a controlled vocabulary. Authors pick from lists, they don't type. Free text goes in `notes`.
3. Difficulty follows a written rubric so two authors rate the same chart the same way.
4. Rights columns are queryable so publishing rules are enforced in SQL, not in someone's memory.

## Entities

```
users            id, email, created_at, plan (free | pro), plan_until
charts           id, doc (jsonb), schema_version, title, author_id,
                 kind, difficulty, notation_style (single | two),
                 tempo_bpm, time_sig, bars, genre[], feel, subdivision,
                 techniques[], limbs[], rights_source, rights_status,
                 territories[], reviewer_id, published_at,
                 search (tsvector), created_at, updated_at
collections      id, slug, title, blurb, ordering, published
collection_items collection_id, chart_id, position
library          user_id, chart_id, relation (favourite | imported | recent),
                 last_opened_at, practice_tempo, loop_from, loop_to
imports          id, user_id, source (midi | musicxml | guitarpro),
                 filename, status (queued | done | failed),
                 warnings (jsonb), chart_id, created_at
kits             id, slug, title, license, attribution, sample_manifest (jsonb),
                 tier (free | pro)
practice_sessions (M4) id, user_id, chart_id, started_at, seconds,
                 tempo_start, tempo_end, loop_from, loop_to
```

Denormalised columns on `charts` are written by a trigger or the service on every save, from `doc.tags`, `doc.tempo`, `doc.timeSignature`, `doc.rights` and the number of voices in the bars. The document stays authoritative; the columns are an index.

Publishing rule, enforced as a check constraint: `published_at IS NULL OR (rights_status = 'published' AND rights_source <> 'imported')`.

Imported charts are visible only through `library` rows for the importing user. They never appear in catalogue queries.

## Taxonomy

### genre (multi)
rock, pop, funk, soul, blues, jazz, metal, punk, country, hip-hop, latin, reggae, gospel, electronic, world

### feel (one)
straight, swing, shuffle, halfTime, doubleTime, latin, linear

### subdivision (one)
quarter, eighth, sixteenth, triplet, sextuplet, mixed

### kind (one)
groove, fill, exercise, etude, rudiment, song

### techniques (multi, controlled)
Grouped for the editor UI; stored flat.

- Hands: single strokes, double strokes, paradiddle, flams, drags, buzz roll, accents, ghost notes, cross-stick, rimshot, dynamics
- Cymbals: open hi-hat, hi-hat foot, ride bell, crash placement, cymbal choke
- Feet: kick doubles, double kick, four on the floor, hi-hat splash
- Coordination: hand-foot combinations, linear, displacement, syncopation, independence, odd meter, metric modulation, tempo control

### limbs (multi)
RH, LH, RF, LF

### notation_style (derived)
single, two

### tempo bucket (derived from tempo_bpm)
slow under 80, medium 80 to 119, fast 120 and up

### difficulty rubric (one, 1 to 5)

| level | what it demands | typical content |
|---|---|---|
| 1 | Steady eighths on the cymbal, kick and snare on beats and ands, single-voice notation, one bar repeated | the teacher's beats 1 to 6, money beat and kick variations |
| 2 | Sixteenth-note kicks, open hi-hat on the and, simple one-beat fills, first two-voice charts | Rock grooves with a kick on the e or a, snare-tom fills |
| 3 | Ghost notes, sixteenth hi-hats, syncopated kick, eighth-note triplet fills, dynamics | Funk and soul grooves, shuffle, half-time feels |
| 4 | Linear patterns, displacement, doubles at speed, odd meters, sextuplet fills, hi-hat foot patterns | 7/8 grooves, linear funk, double-kick basics |
| 5 | Advanced independence, metric modulation, extended fills, fast rudimental content around the kit | Fusion, progressive, gospel chops |

A chart is rated at the level of its hardest bar. Authors record the reason for the rating in `notes` so reviewers can disagree with a fact rather than a number.

## Practice finder

Four questions, plain language, each answer mapped to filters. The result page shows the filters it chose in the user's words with the technical term beside it ("notes you barely hear, called ghost notes"), so the vocabulary gets taught as a side effect.

1. What do you want to play? → genre (multi). Options: rock and pop, funk and soul, jazz and blues, metal and punk, latin and world, don't mind
2. How long have you been playing? → difficulty range. Under 6 months (1 to 2), 6 months to 2 years (2 to 3), 2 to 5 years (3 to 4), longer (4 to 5)
3. What are you working on right now? → techniques and kind. Options:
   - Keeping a steady beat → kind groove, difficulty 1 to 2, technique tempo control
   - My feet → techniques kick doubles, hi-hat foot, four on the floor; limbs RF, LF
   - Fills → kind fill
   - Making it groove → techniques ghost notes, dynamics, accents
   - Faster hands → kind rudiment, techniques single strokes, double strokes, paradiddle
   - Reading music → notation_style single, difficulty 1 to 2, kind exercise
4. What are you practising on? → kit hint. Full kit, electronic kit, practice pad (restricts to kind rudiment and hands techniques)

The mapping lives in `taxonomy.json` under `finder`, so tuning it is a content change, not a release.

## Search

Postgres full text on title, notes, section names and tag labels, plus the denormalised filters. Sort options: relevance, difficulty, tempo, newest. Default sort for the finder is difficulty ascending then tempo ascending, which puts the easiest, slowest chart first.

## Collections

Curated ordered sets, the catalogue's front door: "First month on the kit", "Kick placement", "Ghost note bootcamp". Free tier sees the first collection fully and the first chart of every other collection.
