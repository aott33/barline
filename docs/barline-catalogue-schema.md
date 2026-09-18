# Bar Line catalogue schema and tag taxonomy v1.0

Companion to the chart model. This covers how charts are stored, found and governed, and the controlled vocabulary the practice finder runs on. The taxonomy itself ships as `taxonomy.json` so the client, the service and the authoring editor read one file.

## What shipped (8 September 2026)

This document was written before anything was built, and about half of it is still design. Read this section first; it says which half.

- The catalogue is fixture files, not a database. Every `*.chart.json` under `packages/chart-schema/fixtures` is compiled into the web app at build time by `import.meta.glob` in `apps/web/src/charts.ts`, and a fixture is in the library when it carries tags (`inLibrary`); the conventions sheet, which has none, stays out. 45 charts in the catalogue folder, 47 in the library. There is no catalogue table, no denormalised columns, no trigger writing them and no publishing constraint in SQL for catalogue content.
- The database is six account tables, every one keyed by `user_id`: `preferences`, `chart_settings`, `favourites`, `practice_days`, `last_chart` and `charts`, the last being a drummer's own private charts, written only through the API. They live in `supabase/migrations` and `supabase/tests/database/0001_schema_guard.test.sql` counts them. `charts` does carry rights columns and a check that an imported chart is never published; that is the one line of the publishing rule below that exists.
- Search is client side over the bundled array. `filterCharts` in `charts.ts` is a case-insensitive substring match on title, subtitle, author, genre and techniques, plus one chip per `kind` and the Favourites, Mine and Practiced filters. There is no sort control: the library sorts by difficulty then title, and the finder by difficulty, tempo in quarters, then title. No full text search, no collections.
- The Taxonomy and Practice finder sections are correct and are what `taxonomy.json`, `apps/web/src/finder.ts` and `apps/web/src/screens/Finder.tsx` implement. The difficulty rubric is the one the drum-coach rates against.

The Entities, Search and Collections sections are the forward design for a hosted catalogue and are not built. They are kept because the rights and difficulty rules in them are the ones the fixtures follow, and because a hosted catalogue, if it ever comes, should start from them rather than from nothing.

## Principles

1. The chart document is the source of truth for notation; the catalogue stores denormalised columns for search and never edits the document.
2. Tags are a controlled vocabulary. Authors pick from lists, they don't type. Free text goes in `notes`.
3. Difficulty follows a written rubric so two authors rate the same chart the same way.
4. Rights columns are queryable so publishing rules are enforced in SQL, not in someone's memory.

## Entities (forward design for a hosted catalogue, not built)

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

Of all of the above, what exists today is the `charts` table for private charts in `supabase/migrations/0004_charts.sql`: a client-generated id, owner, title, the document as jsonb, rights columns and `deleted_at`, with the check that an imported chart is never published. The rest of the entity list is not built.

## Taxonomy

### genre (multi)
rock, pop, funk, soul, blues, jazz, metal, punk, country, hip-hop, latin, reggae, gospel, electronic, world

### feel (one)
straight, swing, shuffle, halfTime, doubleTime, latin, linear

### subdivision (one)
quarter, eighth, sixteenth, triplet, sextuplet, mixed

The counting grid: the one grid a student can count the whole chart in. Straight grids nest, so eighths beside sixteenths is sixteenth and never mixed; mixed is two grids that do not nest, straight sixteenths beside a triplet or sextuplet. Derived on save for a chart written in the editor, by the rule in `docs/briefs/M3-9.md`, which agrees with every catalogue chart.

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

Derived on save for a chart written in the editor, from the drums struck and the sticking written; the rule is in `apps/web/src/editor/grid.ts` and agrees with every catalogue chart.

### notation_style (derived)
single, two

### tempo bucket (derived from tempo_bpm)
slow under 80, medium 80 to 119, fast 120 and up

### difficulty rubric (one, 1 to 5)

`packages/chart-schema/taxonomy.json` is the source for the name of each level
and for the two lines the app shows a drummer: `summary` on the Drum words page
and `line` in the library's filter sheet. This table is the rating side of the
same five levels, for whoever is writing a chart, and it says the same things in
more detail. Change one and change the other in the same pull request.

| level | name | what it demands | typical content |
|---|---|---|---|
| 1 | Starting out | Steady eighths on the hi-hat or ride, kick and snare on the beats and the ands, everything on one stem, one bar repeated | the teacher's beats 1 to 6, money beat and kick variations |
| 2 | Getting comfortable | Kicks on the e or the a of a beat, open hi-hat on the and, short one-beat fills, the first charts with the feet on their own stems | Rock grooves with a kick off the beat, snare-tom fills |
| 3 | Grooving | Ghost notes, sixteenth hi-hats, a kick between the beats, shuffle and half-time feels, eighth-note triplet fills, loud and soft | Funk and soul grooves, shuffle, half-time feels |
| 4 | Breaking it up | Linear beats, the snare moved off 2 and 4, doubles at speed, odd meters, sextuplet fills, hi-hat foot patterns | 7/8 grooves, linear funk, double-kick basics |
| 5 | All four limbs | Each limb holding its own part, the pulse changing part way through, long fills, fast rudiments around the kit | Fusion, progressive, gospel chops |

A chart is rated at the level of its hardest bar. Authors record the reason for the rating in `notes` so reviewers can disagree with a fact rather than a number.

## Practice finder

Three questions, plain language, one per screen, each answer mapped to filters. The line above the results says what the list is in the learner's words with the plain gloss of the tag beside it ("notes you barely hear"), so the vocabulary gets taught as a side effect.

1. What can you already play? → difficulty range. Just starting (1 to 2), a basic beat (2 to 3), beats and fills (3 to 4), ghost notes and shuffles (4 to 5). Each answer carries a `hint`, the line shown under the label. Playing time does not predict what a student can play, so the question names a thing rather than a level.
2. What do you want to work on? → techniques and kind. Options:
   - Keeping a steady beat → kind groove
   - My feet → techniques kick doubles, hi-hat foot, four on the floor; limbs RF, LF
   - Fills and breaks → kind fill
   - Making it sound less stiff → techniques ghost notes, dynamics, accents
   - Faster hands → kind rudiment, techniques single strokes, double strokes, paradiddle
   - Reading music → notation_style single
3. What kind of music do you want to play? → genre (multi). Options: rock and pop, funk and soul, jazz and blues, metal and punk, latin and reggae, anything. Genre is asked last and ranks the results rather than excluding: the matches come first, then the rest at the same level.

Level filters, focus filters, genre ranks. An empty result is never shown: answers are dropped in a fixed order, genre first, then focus, then level, until the list has charts, and the line above says what was set aside. The gear question is one toggle on the results instead, `Pad only, hands`, which keeps the charts whose every tagged limb is a hand and whose every sounded drum is the snare.

The mapping lives in `taxonomy.json` under `finder`, so tuning it is a content change, not a release. The screen is `apps/web/src/screens/Finder.tsx` and the rules are `apps/web/src/finder.ts`.

## Search (forward design, not built)

Postgres full text on title, notes, section names and tag labels, plus the denormalised filters. Sort options: relevance, difficulty, tempo, newest. Default sort for the finder is difficulty ascending then tempo ascending, which puts the easiest, slowest chart first.

Only the last sentence is built: the finder's order in `finder.ts` is difficulty, then tempo in quarters, then title. Search today is `filterCharts` in `charts.ts`, a substring match over the bundled charts, and there is no sort control anywhere in the app.

## Collections (forward design, not built)

Curated ordered sets, the catalogue's front door: "First month on the kit", "Kick placement", "Ghost note bootcamp". ~~Free tier sees the first collection fully and the first chart of every other collection.~~ Superseded 7 September 2026: reading is free for everyone, the whole catalogue, on every tier (`docs/pricing-and-the-free-tier.md`). The nearest thing planned is M3-27, an ordered first month with a next at the end of each chart, in 1.1.
