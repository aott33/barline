# Photo import: the API design

How a photo of a paper drum sheet becomes a chart, on the API side. Written 11
September 2026 for the tech-lead review that `docs/2-0-paper-to-phone-brief.md`
asks for before code, and revised the same day on that review's findings. The
stories it serves are M3-7.1, M3-7.2, M3-121.1 and M3-121.2; the web side
(M3-121.3 to M3-121.5) is described where the API shape decides it. The
coach's ruling on how the draft is checked is in `docs/photo-import-spike.md`
and comes first on anything about what the teacher sees.

## In one paragraph

The phone sends one photo to the API with the account's token. The API checks
the token, checks the account against an allow list held in its own
environment, and asks a model to read the sheet into the editor's grid: per
bar, which of the editor's rows are struck on which eighth or sixteenth slot,
the marks, the bar's label, and whether the bar was read with confidence. The
API bounds the grid and answers it, with the list of uncertain bars and what
the call cost. The phone builds the chart from the grid with the editor's own
note-value rule, runs the TypeScript validator and the editor's own subset
check, sends the chart to `POST /charts/validate` for the Python validator,
and only then opens the editor. The photo lives in the request and the model
call and nowhere else. A sheet the reader cannot hold in the format is refused
with one plain sentence.

## Why a grid and not a chart

The spike read positions well; durations are the one thing a reader gets
wrong. The editor already turns onsets into durations by a rule the notation
expert wrote (`apps/web/src/editor/grid.ts`, `chartFromGrid`), so the API asks
for what the reader is good at and the phone derives the rest with the code
that already does it. The tech lead's ruling settled the alternative: porting
that rule to Python would make an authoring rule a de facto contract with a
third copy to keep in step, and the rule has grown five special cases in a
week. The contract stays what it is, the schema and the nine rules, which are
implemented twice on purpose; the note-value rule keeps its one home. A draft
is therefore what the editor would have written from the same taps, by
construction, and the two validators both run on the chart the teacher sees.

## Endpoints

Both live in `barline_api/photo/`, mounted like `charts` and `feedback`, and
both are kept off the OpenAPI listing (`include_in_schema=False`), so `/docs`
and `/openapi.json` describe neither.

`GET /photo/access` (bearer token). 200 `{"ok": true}` for a user on the allow
list. A signed-in user off the list gets 404 with the body FastAPI gives an
unknown route. 401 with no token, as on every user endpoint; the client needs
that answer for an expired session, and the route's existence is in the web
bundle anyway. The property that matters is the other one: the id never leaves
the environment, and an unlisted account is told nothing. The client calls it
once after sign-in and keeps the answer in memory.

`POST /photo/chart` (bearer token, same gate). JSON body:

```
{ "image": "<base64>", "mediaType": "image/jpeg" | "image/png" }
```

JSON rather than multipart so the existing body-size middleware counts it and
no new parser is added; base64 costs a third more bytes, which the cap below
allows for. 200:

```
{ "grid": { "meter": { "num": 4, "den": 4 }, "twoVoices": false,
            "bars": [ { "label": "Beat 1", "resolution": "1/8",
                        "rows": { "hihat": "xxxxxxxx", "snare": "..x...x.", "kick": "x...x..." },
                        "marks": [ { "row": "hihat", "slot": 0, "mark": "open" } ],
                        "repeatStart": true, "repeatEnd": 4 } ] },
  "title": "Six beats", "bpm": 80, "uncertainBars": [4], "costCents": 4 }
```

One string per struck row, one character per slot, `x` or `.`; marks are the
editor's six plus `R` and `L` for sticking, on struck slots only. `title` is
the heading on the sheet or null; `bpm` a number written on it or null;
`uncertainBars` zero-based bar indexes. The phone gives the draft a fresh id
and writes `rights: { source: "imported", status: "private" }` and
`x.import: { source: "photo", uncertainBars: [...] }` into the chart, so the
draft's provenance travels inside the document with no schema change and
`uncertainBars` lives in one place once the chart exists.

Refusals are 422 with `{"detail": {"message": "<one sentence>"}}`, the shape
`PUT /charts/{id}` already uses, and the client shows the sentence as it is.
The sentences are the coach's, fixed in `reader.py`; the model's own words
never reach a reply. The two that name something (a meter, a drum) take the
name from a bounded enum or a checked pattern, never free text. Other answers:
413 over the size cap, 429 from the per-account window, 502 when the model API
fails, 504 when it times out, 503 for a listed user while the key is unset.

## The gate: the allow list

`BARLINE_PHOTO_ALLOWED_USERS` in the API's environment: comma-separated auth
user ids (uuids). It is held like `SUPABASE_SERVICE_ROLE_KEY`, in the API's
Vercel project only. The owner's id is never in the repo: not in a fixture, a
test, a doc, a commit or a PR. Tests use the `USER_A` style ids `test_charts.py`
already uses. `settings.py` reads it into a frozenset, drops anything that is
not a uuid, and `describe()` logs a count, never an id.

`require_photo_user` in `auth.py` depends on `require_user`, so the user id is
the verified token's `sub` and nothing in the body is read for ownership. A
user off the list, and every user while the feature is not configured, gets
the 404 above; the one exception is a listed user while the model key is
unset, who gets a plain 503 from the route so a misconfiguration is visible to
the person testing it.

## The model call

The Anthropic Python SDK (`anthropic`), model `claude-opus-5`, one call per
photo, no tool use. The key is `BARLINE_PHOTO_MODEL_KEY`, read in
`settings.py` like the service role key. The client is built with the key and
the base URL explicit, so nothing is read from the environment by another
name, with `max_retries=0`, so one photo is one bill and a timeout is not
three, and with per-phase deadlines (3 seconds for the pool, 3 to connect, 5
to send the photo, 60 for the longest silence between chunks). The call is
streamed, and that is not a detail: on a call that does not stream the read
deadline is a wall against the whole generation, and the first real sheet
anybody photographed hit it, still being written at forty seconds and thrown
away with nothing to show for it. Streaming makes the read deadline the
longest gap between chunks instead, and the generation as a whole is bounded
by the reader's own `STREAM_SECONDS`, past which it gives up and the route
answers its own 504 with CORS headers rather than the platform cutting the
function off, which a browser reports as a network error. The key is never
logged and never in a reply.

The request: a system prompt that says what a Bar Line sheet is and what the
editor can hold (the meters 4/4, 3/4, 2/4, 6/8 and 12/8; the rows crash,
hi-hat or ride, high tom, snare, floor tom, kick and hi-hat foot; eighths or
sixteenths; the six marks and sticking; repeat barlines with a count), the
coach's two instructions (read each bar on its own and never from its
neighbours; one stem can carry hi-hat, snare and kick, and a head on the bottom
space under a snare is a kick), the image as a base64 block, and a JSON schema
the answer must match (`output_config.format`). The answer is the grid above
plus `sheet` (drum set, tab or grid, not a drum sheet, unreadable),
`confident` per bar, and `cannotDraw`, a list of kinds from an enum (roll,
tuplet, tie, ending, navigation, finer, meter, meterChange, twoStaves, drum,
tab, other) with a detail only for the meter and the drum.

The schema handed to the model is the SDK's own transform of the Pydantic
model that reads the answer back (`anthropic.transform_schema`), the vendor's
statement of what the strict output mode takes: every object closed, no
open-key maps (the rows are a closed model with one field per row), no
numeric bounds. The rows and the marks are enums there, so a row or a mark
the editor does not have is refused by the schema itself. Pydantic then
bounds what the schema cannot: at most 32 bars, 64 marks a bar, slot strings
of the bar's exact length, marks that fit the row, a repeat count from 2 to 8,
a tempo from 30 to 300 or nothing, a title and a label cut to the schema's
lengths. A mark that does not fit its row is dropped and the bar is marked
uncertain; a reply that fails the shape is a refusal.

## The go line and the cost cap, per call

Before the call: the body is under the route's own cap (4 MB), the media type
is one of two, the base64 decodes strictly, and the image header (the PNG IHDR
or the JPEG frame header, read without a decoder) names a size the provider
accepts, under 8000 pixels a side; anything else is "not a photo the reader
can open" or "too large" and costs nothing. The account is on the list and
inside its window: ten attempts in ten minutes per account, per copy of the
function, the brake until the daily tally (story 9) lands. The call carries
`max_tokens` (8000), the effort, and the deadlines.

The ceiling and the effort belong together, because this model thinks by
default and spends that thinking from the same `max_tokens` as the answer.
Both numbers are measured rather than guessed: a busy sixteenth-note bar is
about 95 tokens of the grid's JSON, so the longest sheet the reader accepts,
32 of them, is around 3100 tokens before a token of thinking, and a
pathological sheet with every editor row filled on every sixteenth is nearer
7800. The first version of this carried `max_tokens` 3000 and said in a
comment that a full sheet fitted "by a wide margin", which was wrong: a busy
full-length sheet did not fit even with no thinking at all, and would have
been cut off mid-grid and refused after being paid for. A test now holds the
longest sheet under half the ceiling, so the next change to either number
fails CI rather than a teacher's sheet.

Effort is `BARLINE_PHOTO_EFFORT`, one of low, medium or high, default medium.
Reading a sheet is careful transcription rather than deep reasoning, and the
levels above medium spend tokens from the ceiling the grid is written into
and time from the read deadline. Which level actually reads a teacher's
sheets best is a question for the benchmark on real sheets, not for an
argument; the setting exists so the sweep needs no deploy.

After: the cost is computed from the usage the reply carries at the prices
pinned beside the model id in `reader.py` (5 dollars per million input
tokens, 25 per million output, which the API reference confirms), rounded up to a cent. `worst_case_cents` is
the arithmetic that says the cap cannot be reached with the bounds above (the
largest image the provider counts, the prompt, every output token allowed),
and a test holds it under the default `BARLINE_PHOTO_MAX_COST_CENTS` (25), so
a change to `max_tokens` or the prices fails CI and not the owner's bill. The
cap check itself stays as a bill-integrity check. A reply cut off at
`max_tokens` is a refusal ("could not finish"), not a crash.

The go line is quality: the API refuses a reading when `sheet` is not a drum
set, when `cannotDraw` is not empty, when there are no bars, or when fewer
than half the bars are confident. The share is one constant (`GO_LINE`); the
numbers the owner rules on for the release are the coach's, in the spike doc.

## Nothing stored

The image bytes are decoded into memory, sent to the model, and dropped when
the request ends. Nothing writes them to disk, a bucket, a database row or a
log line. A failed call logs the status and the byte count, never the body,
and a body the parser refuses is answered with one sentence by a handler on
this path, because FastAPI's own reply would echo the photo back. The reply is
a grid the client holds in memory until the teacher saves the chart, at which
point it is an ordinary chart write through `PUT /charts/{id}`. What the model
provider keeps is the owner's to confirm before the first story merges (brief,
open decision 2).

## Limits

`BodySizeLimitMiddleware` has a per-path cap: `/photo/chart` at 4 MB, every
other path at the 64 KB it has now, on an exact match of the path, and the
limits test pins both so a change to one cannot widen the other. The client
scales the photo on the device to a longest edge of 1600 pixels and encodes
JPEG before upload, which lands under a megabyte; the cap leaves room for a
phone that could not. The provider scales any image over 1568 pixels on its
long edge itself, so the input token count is bounded by the pixels, not the
bytes, at about 3300 tokens for the largest image it counts.

`services/api/vercel.json` raises `maxDuration` for the function from 10 to
60 seconds, which the hosting plan allows, because a model read of an image
takes longer than a validation. The point of the budget below is that the API
answers a JSON 504 with CORS headers rather than the platform cutting the
function off, which the browser would report as a network error.

The budget, since the tally (M3-121.6) put two database round trips inside it:

| Part | Worst case |
|---|---|
| The tally read, before the model is called | 3.5 |
| Getting the photo there: pool 3, connect 3, write 5 | 11 |
| The whole generation (`STREAM_SECONDS`) | 120 |
| The tally write, after it answers | 3.5 |
| **Sum, which `test_photo.py` holds inside `maxDuration` (300)** | **138** |

`STREAM_SECONDS` is deliberately far short of what the platform allows. The
question it answers is how long a teacher standing at a kit with a phone in
one hand will wait, not how long the function may live: a read that takes
four minutes is a broken feature whether or not it eventually returns an
answer. Two minutes is generous for the longest sheet the reader accepts and
short enough that a generation which has gone wrong gives the phone back. A
test reads `maxDuration` out of `vercel.json` and fails if it and
`FUNCTION_SECONDS` drift, and holds the sum above inside it.

The silence between chunks is 60 seconds because the longest silence is the
normal one: this model thinks before it writes anything, and that gap is what
the effort setting buys. Twenty seconds was shorter than the thinking, so a
sheet read at medium or high effort died before its first token. It is a
dead-socket check, not a budget.

A timeout raised while the stream's body is being read is not the SDK's own
`APITimeoutError`: it comes straight up from the HTTP layer as its own
`ReadTimeout`, and one escaped as a 500, which meant no sentence for the
drummer, no row on the bill, and a dropped connection the phone reported as
being offline. `looks_like_a_timeout` matches it by name rather than by class,
because the model SDK carries its own vendored copy of the HTTP library and an
`isinstance` check against this project's would quietly never match.

A database timeout is spelled per phase for the same reason the model's is:
httpx applies a bare float to each phase in turn, so a float of `n` is worth
`4n` in the worst case and a budget built on floats is wrong by a factor of
four.

Two things are outside that sum and worth saying rather than hiding:

- The key-set fetch on a cold start (`auth.py`, 5 seconds) is not in it. Add
  it and the strict worst case is 63, over the deadline. It is accepted
  because those maxima cannot realistically happen together: the cold fetch
  is the first request after a cold start and a 40-second read is a dense
  sheet. If it ever bites, the fix is to raise `maxDuration`, not to cut the
  read further.
- **How long a read actually takes is still unmeasured, and now it is the
  only thing that is.** The first sheet anybody photographed was still being
  generated at forty seconds, which is how the old deadline was found to be
  wrong. `maxDuration` is 300 and the generation may run for two minutes, so
  the ceiling is no longer what fails a sheet; what nobody knows is the real
  number, which decides whether the waiting line is honest, whether the
  effort level should stay at medium, and whether two minutes is generous or
  tight. `scripts/photo_benchmark.py` prints the seconds per sheet: the
  testing period should put them in `docs/photo-import-spike.md`.

The tech lead also asked for a Vercel firewall rule on `/photo/*` by the
owner, beside the one the security review asked for on `/charts/validate`
(M3-68); `docs/accounts-setup.md` says so.

## Both validators, and the editor

The phone builds the chart from the grid with `chartFromGrid`, runs
`validatePrivateChartRecord` (the TypeScript validator and the shape check,
the same code that checks localStorage) and `gridFromChart` (the editor's own
subset check), then sends the chart to `POST /charts/validate` with the token
for the Python validator, and opens the editor only when all three pass. A
refusal from any shows the editor's refusal line and keeps nothing. The API
constrains the reader to the subset so that refusal is a bug and not a path a
teacher meets.

## Environment, for the owner

Set on the API's Vercel project, Production and Preview, marked Sensitive:

- `BARLINE_PHOTO_MODEL_KEY`: the model API key.
- `BARLINE_PHOTO_ALLOWED_USERS`: the auth user id of the testing account,
  from the Supabase dashboard's Authentication page (a uuid). More than one:
  comma-separated.
- `BARLINE_PHOTO_MAX_COST_CENTS`: optional, default 25.

`describe()` logs "photo import on for 1 account" or "off (BARLINE_PHOTO_MODEL_KEY or BARLINE_PHOTO_ALLOWED_USERS unset)".

## The benchmark

`services/api/scripts/photo_benchmark.py <folder>` reads image and chart pairs
from a folder git ignores (`benchmarks/`), calls the reader on each, and scores
the grid against the chart the owner typed by drum line per bar, with the
hi-hat and snare lines counted on their own, the way the coach's go line is
written. It prints one table with the cost and the seconds per sheet and the
typing time from an optional `typed.json`, and nothing else. The scorer is
tested on the teacher's fixture with readings made by hand.

## Tests

`test_photo.py` with a fake model call (the SDK client is built from an
injectable dependency, as `get_storage` is): the gate and the 404 body, the
unconfigured cases, the routes off the OpenAPI listing, a reading with what it
cost and what the one call carried, the uncertain bars from doubt and from
dropped rows and marks, the go line, repeats closed, the bounds on the title
and the tempo, every refusal sentence with the meter and drum substitutions
and their fallbacks, a reply that is not the schema or did not finish, the
cost cap, what is not a photo refused before any call, a body the parser
refuses answered without the photo, the header parser on PNG and JPEG, the
model's failures answered by status with the key and the photo in no log line
and no reply, the rate window, the worst-case cost under the default cap, the
client options, and the output schema's shape. `test_grid.py` for the slot
counts, the mark rules and the onsets reader; `test_benchmark.py` for the
scorer; `test_settings.py` for the list, the count and the cap default;
`test_limits.py` for both body caps.
