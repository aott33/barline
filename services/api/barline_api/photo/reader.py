"""The reader: one photo of a paper drum sheet, one model call, one bounded grid (M3-7.1).

What comes back is the editor's grid, not a chart: per bar, which slot each
drum is struck on, the marks, the label, and whether the bar was read with
confidence. The phone turns the grid into a chart with the editor's own rule.
The model is asked for what the spike showed it is good at and nothing else.

Every call is bounded before it is made and checked after it answers:

- Before: the image decodes, its header names a size the provider accepts,
  the request carries `max_tokens`, the SDK client retries nothing and
  gives up inside the function's time limit, and the answer must match a
  JSON schema whose every list has a ceiling.
- After: the cost is computed from the usage the reply carries at the
  prices pinned beside the model id, and a reading over the cap is refused
  rather than shown. `worst_case_cents` is the arithmetic that says the cap
  cannot be reached with the bounds above; a test holds it under the default
  cap so a change to `max_tokens` or the prices fails CI and not the bill.
- The go line: a reading is refused when the sheet is not a drum-set sheet,
  when the model names notation the editor cannot hold, when it has no bars,
  or when fewer than half its bars were read with confidence. The refusal is
  one fixed sentence from the coach's list, never the model's own words.

The photo is base64 in the request and a content block in the model call.
Nothing here writes it anywhere else, and nothing here logs.
"""

from __future__ import annotations

import base64
import json
import logging
import math
import re
import struct
import time
from dataclasses import dataclass
from fractions import Fraction
from typing import Any, Literal, Protocol

import anthropic
from anthropic import transform_schema
from pydantic import BaseModel, ConfigDict, Field, ValidationError

from barline_api.photo.grid import (
    ACCEPTED_METERS,
    EDITOR_ROWS,
    HANDS,
    KEPT_MARKS,
    STAFF_POSITIONS,
    Resolution,
    mark_fits,
    slot_count,
    staff_words,
)

log = logging.getLogger("barline_api.photo")

MODEL = "claude-opus-5"
#: The model's published prices, in cents per million tokens, pinned beside its id so the cost is one table.
PRICE_IN_CENTS_PER_MTOK = 500
PRICE_OUT_CENTS_PER_MTOK = 2500
#: The most the model may write, which on this model covers the thinking as well as the answer.
#: Measured rather than guessed: a busy sixteenth-note bar is about 95 tokens of the grid's JSON, so a
#: full 32-bar sheet is around 3100 before a token of thinking, and the pathological case where every
#: editor row is filled on every sixteenth is nearer 7800. This leaves room for the longest sheet the
#: reader accepts and for the model to think about it, and still sits under the per-call cost cap by
#: a test. A reply that reaches this ceiling is refused rather than half read.
MAX_OUTPUT_TOKENS = 8000
#: The provider scales an image to 1568 pixels on its long edge before counting tokens at one per 750 pixels.
MAX_IMAGE_TOKENS = math.ceil(1568 * 1568 / 750)
#: What the prompt and the schema cost in input tokens, rounded up; a test holds their length under it.
PROMPT_TOKENS = 3000
#: The call's deadlines, in seconds, per phase: waiting for the pool, connecting, sending the photo, and the
#: longest silence between chunks. The call is streamed, so the read phase is no longer the wait for the whole
#: answer: that was a wall, and the first real sheet hit it, still being written at forty seconds and thrown
#: away with nothing to show for it. What bounds the whole generation is STREAM_SECONDS below.
#:
#: The silence is generous because the longest one is normal: this model thinks before it writes anything, and
#: that gap is the whole point of the effort setting. Twenty seconds was shorter than the thinking, so a sheet
#: read at medium or high effort died before its first token with nothing to show. This is a dead-socket check,
#: not a budget; the budget is below.
CONNECT_TIMEOUT_SECONDS = 3.0
WRITE_TIMEOUT_SECONDS = 5.0
READ_TIMEOUT_SECONDS = 60.0
POOL_TIMEOUT_SECONDS = 3.0

#: The function's own deadline, mirroring `functions."api/index.py".maxDuration` in vercel.json. A test reads
#: that file and fails if the two drift, because everything below has to fit inside it.
FUNCTION_SECONDS = 300
#: What the rest of one request needs inside that: the tally read before the model call and the write after
#: (`photo/tally.py`), and getting the photo to the model (pool, connect, write above).
RESERVED_SECONDS = 18.0
#: How long the whole generation may run before the reader gives up, the route answers its own 504 with CORS
#: headers, and the account is charged for what the model had already written.
#:
#: Deliberately far short of what the platform now allows. The question this answers is how long a teacher
#: standing at a kit with a phone in one hand will wait, not how long the function may live: a read that takes
#: four minutes is a broken feature whether or not it eventually returns an answer. Two minutes is generous
#: for the longest sheet the reader accepts and short enough that a generation which has gone wrong gives the
#: phone back. A test holds it inside the platform's deadline with the rest of the request.
STREAM_SECONDS = 120.0
MODEL_BASE_URL = "https://api.anthropic.com"

#: How hard the model is asked to think. Reading a sheet is transcription, and the levels above cost
#: tokens from the same ceiling the grid is written into, so the benchmark sweeps this on real sheets
#: rather than anyone arguing it: `BARLINE_PHOTO_EFFORT` changes it without a deploy.
EFFORT_LEVELS = ("low", "medium", "high")
DEFAULT_EFFORT = "medium"

MAX_BARS = 32
MAX_MARKS_PER_BAR = 64
MAX_CANNOT_DRAW = 8
MAX_TITLE = 120
MAX_LABEL = 40
#: The provider refuses an image over this on either side; the header is checked here so that is never a paid call.
MAX_IMAGE_SIDE = 8000
#: A tempo outside this is a misread, not a tempo (the coach's ruling).
BPM_MIN, BPM_MAX = 30, 300
#: What a sheet may lose before it is not worth handing over (the coach's ruling, 12 September 2026).
#:
#: Doubt is not on this list and no longer refuses anything. A bar the reader doubted is a bar it read and
#: is unsure of, the editor bands it, and the teacher checks it against the paper, which is the whole design.
#: A bar with a drum line missing is different in kind: it draws as silence, and nobody proofreads a page
#: for something that is not on it. So the only things that refuse a sheet now are the losses.
#:
#: A quarter of the bars, because a bar with a hole in it costs more than a blank one: the teacher has to
#: notice the hole, work out which drum is gone and retype the row. Past about a quarter, typing the sheet
#: is quicker than mending it.
LOSS_LINE = Fraction(1, 4)
#: Half the bars ending early is the reader having missed the barlines rather than the sheet being written short.
SHORT_LINE = Fraction(1, 2)

MediaType = Literal["image/jpeg", "image/png"]
MEDIA_TYPES: tuple[str, ...] = ("image/jpeg", "image/png")

# ---- Refusals, in the coach's words --------------------------------------------------------

REFUSAL_NOT_A_PHOTO = "That file is not a photo the reader can open."
REFUSAL_TOO_LARGE = "That photo is too large to read. Photograph the sheet again at a smaller size."
REFUSAL_NOT_A_SHEET = "That does not look like a drum sheet."
REFUSAL_TAB = "That looks like tab or a grid, not a drum staff."
REFUSAL_DARK = "The photo is too dark or cut off to read. Lay the sheet flat in good light and try again."
REFUSAL_LOST = "Part of that sheet did not come through. Photograph one line of music at a time."
REFUSAL_BARLINES = "The reader could not find the barlines on that sheet. Photograph one line of music at a time."
REFUSAL_DRUM_LOST = "One drum line did not come through on that sheet. Photograph it again a little closer."
REFUSAL_NOT_FINISHED = "The reader could not finish that sheet. Photograph one exercise at a time."
REFUSAL_COST = "That sheet cost more to read than the cap allows."
REFUSAL_CANNOT_HOLD = "This sheet uses notation the editor cannot hold yet."

CannotDraw = Literal["roll", "tuplet", "tie", "ending", "navigation", "finer", "meter", "meterChange", "twoStaves", "drum", "tab", "other"]
CANNOT_DRAW_LINES: dict[str, str] = {
    "roll": "This sheet has a roll the editor cannot hold yet. Type that bar instead.",
    "tuplet": "This sheet has triplets, which the editor cannot hold yet.",
    "tie": "This sheet has tied notes, which the editor cannot hold yet.",
    "ending": "This sheet has first and second endings, which the editor cannot hold yet.",
    "navigation": "This sheet has a repeat sign the editor cannot hold yet, such as a coda or a D.S.",
    "finer": "This sheet has notes finer than sixteenths, which the editor cannot hold yet.",
    "meterChange": "This sheet changes time signature. Photograph each part on its own.",
    "twoStaves": "This sheet has two staves. Photograph one at a time.",
    "tab": REFUSAL_TAB,
    "other": REFUSAL_CANNOT_HOLD,
}
#: The drums a sheet may name that the editor has no row for, in the words a drummer uses. Anything else reads as "a drum".
DRUM_WORDS: dict[str, str] = {
    "cowbell": "a cowbell",
    "tom2": "a second rack tom",
    "tom3": "a third tom",
    "china": "a china cymbal",
    "splash": "a splash cymbal",
    "crash2": "a second crash",
    "kick2": "a second kick",
    "tambourine": "a tambourine",
    "clap": "a clap",
}
_METER = re.compile(r"^(\d{1,2})/(\d{1,2})$")


class ReaderTimedOut(Exception):
    """The stream was still going when the reader's own deadline passed.

    Raised rather than letting the platform cut the function off, because a
    reply the platform kills carries no CORS headers and the browser reports
    it as a network error rather than the sentence we wrote.
    """


class Refused(Exception):
    """The sheet is not handed over; `message` is the one sentence the drummer reads."""

    def __init__(self, message: str) -> None:
        super().__init__(message)
        self.message = message
        #: What the model was paid for the reply that led here, or None when it was refused before
        #: the call and nothing was spent. The route puts a paid refusal on the account's tally.
        self.cost_cents: int | None = None


# ---- What the model answers ----------------------------------------------------------------

Sheet = Literal["drum_set", "tab_or_grid", "not_a_drum_sheet", "unreadable"]


Row = Literal["crash", "hihat", "ride", "tom1", "snare", "floor", "kick", "hhfoot"]
Mark = Literal["accent", "ghost", "flam", "crossStick", "open", "closed", "R", "L"]


class MarkAt(BaseModel):
    model_config = ConfigDict(extra="forbid")
    row: Row
    slot: int = Field(ge=0)
    mark: Mark


# Closed with one field per row rather than a map, since the strict output mode takes no open-key object.
class Rows(BaseModel):
    """One string per row, one character per slot: `x` struck, `.` not. A row the sheet does not strike is left null."""

    model_config = ConfigDict(extra="forbid")
    crash: str | None = None
    hihat: str | None = None
    ride: str | None = None
    tom1: str | None = None
    snare: str | None = None
    floor: str | None = None
    kick: str | None = None
    hhfoot: str | None = None


class BarRead(BaseModel):
    model_config = ConfigDict(extra="forbid")
    label: str | None = None
    resolution: Literal["1/8", "1/16"]
    rows: Rows = Field(default_factory=Rows)
    marks: list[MarkAt] = Field(default_factory=list, max_length=MAX_MARKS_PER_BAR)
    confident: bool
    repeatStart: bool = False
    repeatEnd: int | None = Field(default=None, ge=2, le=8)


class Meter(BaseModel):
    model_config = ConfigDict(extra="forbid")
    num: int = Field(ge=1, le=32)
    den: int = Field(ge=1, le=32)


class CannotDrawItem(BaseModel):
    model_config = ConfigDict(extra="forbid")
    kind: CannotDraw
    #: The meter or the drum, for the two sentences that name one; cut and checked before it is used.
    detail: str | None = None


class SheetRead(BaseModel):
    """The model's answer, as the JSON schema below shapes it and Pydantic bounds it."""

    model_config = ConfigDict(extra="forbid")
    sheet: Sheet
    #: Cut to length on the way out rather than refused here: a long heading is still a heading.
    title: str | None = None
    bpm: int | None = None
    meter: Meter
    twoVoices: bool = False
    bars: list[BarRead] = Field(default_factory=list, max_length=MAX_BARS)
    cannotDraw: list[CannotDrawItem] = Field(default_factory=list, max_length=MAX_CANNOT_DRAW)


#: The schema handed to the model API: the SDK's own transform of the Pydantic model, which is the vendor's statement
#: of the subset the strict output mode takes (every object closed, no numeric bounds; those Pydantic enforces on the
#: way back). Nothing in this suite reaches the real endpoint, so the transform is what stands in for acceptance.
OUTPUT_SCHEMA: dict[str, Any] = transform_schema(SheetRead)

#: Where each row sits, in a drummer's words, from the same positions the engraver draws. The prompt is built from
#: this so the staff key it teaches the model can never drift from the key the app draws.
STAFF_KEY = ", ".join(f"{row} is {staff_words(STAFF_POSITIONS[row])}" for row in EDITOR_ROWS)

SYSTEM_PROMPT = f"""You read a photograph of a handwritten or printed drum-set sheet, the kind a drum teacher hands a beginner, into a grid.

Read each bar on its own. Describe what is on each slot of that bar from what is drawn in it, and never infer a bar from the bars around it: the last bar of a line often breaks the pattern of the ones before it, and that is the bar that matters. One stem can carry hi-hat, snare and kick together; a note head on the bottom space of the staff under a snare is a kick, not a misplaced snare.

The grid: one meter for the whole sheet ({", ".join(f"{n}/{d}" for n, d in ACCEPTED_METERS)}). Each bar is eighths ("1/8") or sixteenths ("1/16"); choose sixteenths only when the bar has a sixteenth in it. A bar has one string per drum, one character per slot, "x" for a stroke and "." for none: 8 characters for 4/4 at eighths, 16 at sixteenths; 6 or 12 in 3/4 and 6/8; 4 or 8 in 2/4; 12 or 24 in 12/8. The drums are {", ".join(EDITOR_ROWS)}, on the standard drum-set key, counting lines and spaces from the top of the five-line staff: {STAFF_KEY}. Crash, hihat, ride and hhfoot are x heads; the others are round heads; tom1 is the high tom. Leave a drum out when it is not struck in the bar. Marks: {", ".join(KEPT_MARKS)} on the note they belong to, and {" or ".join(HANDS)} for sticking written under a note. Repeat barlines: repeatStart on the bar after a forward repeat sign, repeatEnd with the count (2 to 8, the "x4" beside the sign, 2 when none is written) on the bar with the backward one. A one-bar repeat sign is written out as a copy of the bar before it. Read every note at the value drawn on it: one beam or one flag is an eighth, two of either a sixteenth, and a head with neither is a quarter. A note's slot comes from adding up the values before it in the bar, not from how far along the line it was drawn. Never stretch a note to fill a bar. A staff line often holds more than one bar, and a label or an exercise number above a group is a bar of its own. Where no barlines are drawn, a gap is not a barline: start a new bar only when the meter is full, so four eighths, a gap, then four eighths is one bar of 4/4 and not two. A bar's label is the exercise number or name written above it, if any.

twoVoices is true only when the sheet writes the feet on their own down stems. title is the heading at the top of the page, if there is one, and nothing from the margins. bpm is a tempo written as a number on the sheet, the low end of a range, or null. In 6/8 and 12/8 the number counts dotted quarters: a sheet whose mark counts plain quarters or eighths in a compound meter has no bpm you can give, so use null rather than a number in the wrong unit.

Mark a bar confident only when you are sure of every drum line in it. A bar still short of the meter once the drawn values are added up, which you leave short with its last slots empty, a pencil correction, a crossed-out note, a grace note that could be a sixteenth, or a smudge that could be a dot: read your best guess and set confident to false.

Never guess at notation the grid cannot hold. List it in cannotDraw instead, one item per kind: roll (slashes on a stem or a z), tuplet (a 3 or 6 over a group), tie, ending (first and second endings), navigation (D.S., D.C., coda, segno, a fill ad lib bracket, slash notation), finer (notes finer than sixteenths), meter (a meter not in the list; detail is the meter as written, like 5/4), meterChange (the meter changes on the sheet), twoStaves, drum (a drum with no row above, such as a cowbell or a second rack tom; detail is one of {", ".join(DRUM_WORDS)}), tab (tablature or a box grid instead of a staff), other. Set sheet to tab_or_grid for tab, to not_a_drum_sheet when the page is not a drum-set staff at all, and to unreadable when the photo is too dark, blurred or cut off to read; then leave bars empty.

Ignore counts written above the staff, dynamics, lyrics and words under the staff, and a tempo written as a word."""


# ---- The image ------------------------------------------------------------------------------


def image_dimensions(data: bytes, media_type: str) -> tuple[int, int] | None:
    """The width and height from the file header, or None when the bytes are not the image they claim to be. No decoder: the file is never opened."""
    if media_type == "image/png":
        if len(data) < 24 or data[:8] != b"\x89PNG\r\n\x1a\n" or data[12:16] != b"IHDR":
            return None
        width, height = struct.unpack(">II", data[16:24])
        return (width, height) if width and height else None
    if media_type == "image/jpeg":
        if len(data) < 4 or data[:2] != b"\xff\xd8":
            return None
        i = 2
        while i + 9 < len(data):
            if data[i] != 0xFF:
                return None
            marker = data[i + 1]
            if marker == 0xFF:
                i += 1
                continue
            if marker in (0xD8, 0x01) or 0xD0 <= marker <= 0xD7:
                i += 2
                continue
            length = struct.unpack(">H", data[i + 2 : i + 4])[0]
            if 0xC0 <= marker <= 0xCF and marker not in (0xC4, 0xC8, 0xCC):
                height, width = struct.unpack(">HH", data[i + 5 : i + 9])
                return (width, height) if width and height else None
            i += 2 + length
        return None
    return None


def decode_image(image_b64: str, media_type: str) -> bytes:
    """The image bytes, or a refusal: the media type is one of two, the base64 is strict, and the header names a size the provider accepts."""
    if media_type not in MEDIA_TYPES:
        raise Refused(REFUSAL_NOT_A_PHOTO)
    try:
        data = base64.b64decode(image_b64, validate=True)
    except (ValueError, TypeError):
        raise Refused(REFUSAL_NOT_A_PHOTO) from None
    size = image_dimensions(data, media_type)
    if size is None:
        raise Refused(REFUSAL_NOT_A_PHOTO)
    if max(size) > MAX_IMAGE_SIDE:
        raise Refused(REFUSAL_TOO_LARGE)
    return data


# ---- The model call ------------------------------------------------------------------------


@dataclass(frozen=True)
class ModelReply:
    """What the reader needs from a reply and nothing else: the text, the usage, and why it stopped."""

    text: str
    input_tokens: int
    output_tokens: int
    stop_reason: str


class ModelCall(Protocol):
    def __call__(self, request: dict[str, Any]) -> ModelReply: ...


def request_for(image_b64: str, media_type: str, effort: str = DEFAULT_EFFORT) -> dict[str, Any]:
    """The keyword arguments of the one `messages.create` call: the prompt, the photo, the schema, the ceiling, the effort.

    This model thinks by default and its thinking is spent from the same
    ceiling as the answer, so how hard it is asked to think is not a detail:
    left to the default, a dense sheet can be cut off mid-grid and refused
    after it has been paid for. Reading a sheet into a bounded grid is
    careful transcription rather than deep reasoning, so the effort is
    stated rather than taken.
    """
    return {
        "model": MODEL,
        "max_tokens": MAX_OUTPUT_TOKENS,
        "system": SYSTEM_PROMPT,
        "messages": [
            {
                "role": "user",
                "content": [
                    {"type": "image", "source": {"type": "base64", "media_type": media_type, "data": image_b64}},
                    {"type": "text", "text": "Read this sheet into the grid."},
                ],
            }
        ],
        "output_config": {"format": {"type": "json_schema", "schema": OUTPUT_SCHEMA}, "effort": effort},
    }


def client_options(key: str) -> dict[str, Any]:
    """How the SDK client is built: the key and the base URL explicit so nothing is read from the environment by another name, no retries so one photo is one bill, and per-phase deadlines whose sum is inside the function's own."""
    import anthropic

    return {
        "api_key": key,
        "base_url": MODEL_BASE_URL,
        "max_retries": 0,
        "timeout": anthropic.Timeout(connect=CONNECT_TIMEOUT_SECONDS, read=READ_TIMEOUT_SECONDS, write=WRITE_TIMEOUT_SECONDS, pool=POOL_TIMEOUT_SECONDS),
    }


def sdk_call(key: str) -> ModelCall:
    """The real model call, streamed. The SDK's own errors pass through for the route to map; nothing here logs.

    Streamed rather than waited on, because a read timeout on a call that does
    not stream is a wall against the whole generation: the first real sheet
    was still being written at forty seconds and was cut off with nothing to
    show for it. Streaming makes that timeout the longest silence between
    chunks instead, and the whole generation is bounded by the reader's own
    deadline below.
    """
    import anthropic

    client = anthropic.Anthropic(**client_options(key))

    def call(request: dict[str, Any]) -> ModelReply:
        started = time.monotonic()
        with client.messages.stream(**request) as stream:
            for _ in stream:
                if time.monotonic() - started > STREAM_SECONDS:
                    raise ReaderTimedOut
            reply = stream.get_final_message()
        text = "".join(block.text for block in reply.content if block.type == "text")
        return ModelReply(text, reply.usage.input_tokens, reply.usage.output_tokens, reply.stop_reason or "")

    return call


# ---- Cost -------------------------------------------------------------------------------------


def cost_cents(input_tokens: int, output_tokens: int) -> int:
    """What a call cost at the pinned prices, rounded up to a whole cent."""
    return math.ceil(Fraction(input_tokens * PRICE_IN_CENTS_PER_MTOK + output_tokens * PRICE_OUT_CENTS_PER_MTOK, 1_000_000))


def worst_case_cents() -> int:
    """The most a call can cost with the bounds above: the largest image the provider counts, the prompt, and every output token allowed."""
    return cost_cents(MAX_IMAGE_TOKENS + PROMPT_TOKENS, MAX_OUTPUT_TOKENS)


# ---- The reading ----------------------------------------------------------------------------


@dataclass(frozen=True)
class Reading:
    grid: dict[str, Any]
    title: str | None
    bpm: int | None
    uncertain_bars: list[int]
    cost_cents: int
    input_tokens: int
    output_tokens: int


def _cannot_draw_line(item: CannotDrawItem) -> str:
    detail = (item.detail or "").strip()[:24]
    if item.kind == "meter":
        return f"This sheet is in {detail}, which the editor cannot hold yet." if _METER.match(detail) else "This sheet is in a meter the editor cannot hold yet."
    if item.kind == "drum":
        return f"This sheet has {DRUM_WORDS.get(detail, 'a drum')} part, and the editor has no row for it yet."
    return CANNOT_DRAW_LINES[item.kind]


def _clean_text(text: str | None, limit: int) -> str | None:
    if text is None:
        return None
    line = " ".join(text.split())[:limit].strip()
    return line or None


def _finer(cells: str) -> str:
    """A row written at eighths, read at sixteenths: each slot becomes itself and an empty slot after it."""
    return "".join(c + "." for c in cells)


def _resolution_of(bar: BarRead, num: int, den: int) -> tuple[Resolution, int]:
    """
    The resolution a bar's rows were actually written at, and its slot count.

    The model states a resolution and then writes the rows, and when the two
    disagree the rows are the better evidence: they are the reading, and the
    label is a word about it. A bar that said eighths and wrote sixteen
    characters read sixteenths, and taking it at its word threw every row of
    that bar away. The benchmark has always scored a row and its finer form as
    the same reading, so believing the rows here is what makes the reader agree
    with its own scorer.

    Only a resolution every row agrees on is adopted. Rows that disagree with
    each other are left to `_bar_grid` to repair or drop one at a time.
    """
    stated = slot_count(num, den, bar.resolution)
    lengths = {len(cells) for cells in bar.rows.model_dump(exclude_none=True).values() if cells}
    if not lengths or lengths == {stated}:
        return bar.resolution, stated
    other: Resolution = "1/16" if bar.resolution == "1/8" else "1/8"
    widened = slot_count(num, den, other)
    if lengths == {widened}:
        return other, widened
    return bar.resolution, stated


def _bar_grid(bar: BarRead, num: int, den: int, why: list[str] | None = None) -> tuple[dict[str, Any], bool]:
    """One bar's cells as the editor takes them, and whether anything in it had to be dropped, which makes the bar uncertain.

    A row of exactly half the bar's slots is written out at the bar's
    resolution rather than dropped. That is the same reading, note for note:
    no sixteenth on that drum means every slot it has falls on an eighth.
    Throwing it away lost a whole drum line from the bar and flagged the bar
    for it, and on a sheet of several such bars that refused the sheet.

    `why` collects a word per dropped thing, for the log line on a refusal. It
    carries the shape of what was wrong and never a note, a row's content or
    anything off the sheet.
    """
    resolution, slots = _resolution_of(bar, num, den)
    dropped = False
    rows: dict[str, str] = {}
    widened: set[str] = set()
    for row, cells in bar.rows.model_dump(exclude_none=True).items():
        if set(cells) - {"x", "."}:
            dropped = True
            if why is not None:
                why.append(f"{row}=odd characters")
            continue
        if len(cells) * 2 == slots:
            cells = _finer(cells)
            widened.add(row)
        elif len(cells) != slots:
            dropped = True
            if why is not None:
                why.append(f"{row}={len(cells)}/{slots}")
            continue
        if "x" in cells:
            rows[row] = cells
    marks: list[dict[str, Any]] = []
    for m in bar.marks:
        # A mark names the slot it sits on, and widening a row moved every note in it, so the mark moves too.
        # Without this an accent on a widened row lands on the wrong note or on none, which drops it and
        # flags the bar for a repair that was meant to save the bar.
        slot = m.slot * 2 if m.row in widened else m.slot
        struck = m.row in rows and slot < slots and rows[m.row][slot] == "x"
        if not struck or not (m.mark in HANDS or (m.mark in KEPT_MARKS and mark_fits(m.row, m.mark))):
            dropped = True
            if why is not None:
                why.append(f"mark {m.mark} on {m.row}")
            continue
        marks.append({"row": m.row, "slot": slot, "mark": m.mark})
    out: dict[str, Any] = {"resolution": resolution, "rows": rows, "marks": marks}
    label = _clean_text(bar.label, MAX_LABEL)
    if label:
        out["label"] = label
    if bar.repeatStart:
        out["repeatStart"] = True
    if bar.repeatEnd is not None:
        out["repeatEnd"] = bar.repeatEnd
    return out, dropped


def _is_short(cells: dict[str, Any]) -> bool:
    """
    Whether a bar stops before its halfway point: nothing struck in its second half.

    An unstruck slot is silence, so a bar with nothing at all after the middle is a bar that ran out.
    One of those is a pickup. Half a sheet of them is the reader having put its barlines in the wrong
    places, which is the one kind of wrongness a teacher cannot mend note by note.
    """
    rows: dict[str, str] = cells["rows"]
    if not rows:
        return True
    return not any("x" in line[len(line) // 2:] for line in rows.values())


def _lead_in(bars: list[dict[str, Any]]) -> None:
    """
    A short first bar is a pickup, so its notes go at the end of the bar rather than the start.

    The grid holds one slot count per bar and has nothing that says "this bar is a pickup", so a one beat
    pickup arrives as a full bar with the notes at the front. Read that way it is the pickup played on
    beat 1 and then three beats of nothing, and because Play always loops, the student hears it land three
    beats early on every pass. The phrasing of the whole chart is wrong and it has to be heard to be caught.

    Writing it at the end of the bar is what a pickup means: the rests come first and the notes lead into
    bar 1. It reads correctly on a stand and it plays correctly in the loop.

    Only the first bar. A short bar in the middle of a sheet is almost always a misread, and moving its
    notes would hide that rather than fix it.
    """
    if len(bars) < 2 or not _is_short(bars[0]):
        return
    rows: dict[str, str] = bars[0]["rows"]
    if not rows:
        return
    last = max((line.rindex("x") for line in rows.values() if "x" in line), default=-1)
    slots = len(next(iter(rows.values())))
    shift = slots - 1 - last
    if last < 0 or shift <= 0:
        return
    bars[0]["rows"] = {row: ("." * shift + line)[:slots] for row, line in rows.items()}
    bars[0]["marks"] = [{**m, "slot": m["slot"] + shift} for m in bars[0]["marks"] if m["slot"] + shift < slots]


def _refuse_what_was_lost(read: SheetRead, bars: list[dict[str, Any]], damaged: list[int], unsure: list[int], spoiled: list[str]) -> None:
    """
    The only reasons a read sheet is not handed over (the coach's ruling, 12 September 2026).

    Doubt is not one of them. A doubted bar was read, the editor bands it and the teacher checks it
    against the paper, and refusing on doubt turned a sheet that was mostly right into nothing at all.
    What refuses a sheet now is content that went missing, because that is the wrongness the page does
    not show: a dropped drum line draws as silence and a drummer does not proofread for absence.

    The first bar is excluded from both counts. It is the one bar on any sheet that is short on purpose,
    and on a teacher's sheet that is a pickup, not a mistake.
    """
    # A drum written somewhere and kept nowhere is refused however many bars there are: it is the one loss
    # that does not need a proportion to be obvious, and on a one bar sheet it is the only one that can fire.
    everywhere = _drum_lost_everywhere(read, bars)
    # The rest are proportions of the bars after the first, because the first is the one bar on a sheet that
    # is short on purpose. A sheet of one bar therefore has nothing to take a proportion of, and nothing to
    # say about it: excluding the first bar and then counting it anyway when it is the only one would be the
    # rule contradicting itself.
    rest = bars[1:]
    short = [i for i, cells in enumerate(rest) if _is_short(cells)]
    lost = [i for i in damaged if i > 0]
    trouble = (
        REFUSAL_BARLINES if rest and Fraction(len(short), len(rest)) > SHORT_LINE
        else REFUSAL_DRUM_LOST if everywhere
        else REFUSAL_LOST if rest and Fraction(len(lost), len(rest)) > LOSS_LINE
        else None
    )
    if trouble is None:
        return
    # A refusal a teacher can act on says what to do. The log says what was read, in shape only, so a
    # sheet that keeps coming back is worked out from the log rather than from another photograph.
    log.warning(
        "photo: refused (%s) %d bars, meter %d/%d, resolutions %s, unsure %s, damaged %s, short %s, dropped %s",
        trouble.split(".")[0], len(bars), read.meter.num, read.meter.den,
        sorted({b.resolution for b in read.bars}), [i + 1 for i in unsure], [i + 1 for i in damaged],
        [i + 2 for i in short], spoiled or "-",
    )
    raise Refused(trouble)


def _drum_lost_everywhere(read: SheetRead, bars: list[dict[str, Any]]) -> bool:
    """
    Whether a drum the model wrote somewhere survived nowhere.

    A groove handed back with its kick missing from every bar is not a sheet with mistakes in it, it is
    a different sheet, and nothing on the page says a line is gone.
    """
    written = {row for bar in read.bars for row, cells in bar.rows.model_dump(exclude_none=True).items() if "x" in cells}
    kept = {row for cells in bars for row in cells["rows"]}
    return bool(written - kept)


def _with_repeats_closed(bars: list[dict[str, Any]]) -> None:
    """A backward repeat with no forward one starts where the editor would start it: on bar 1 for the first passage, on the bar after the last end for the next, so passages never overlap and the chart passes rule 6."""
    passage_start = 0
    open_repeat = False
    for i, bar in enumerate(bars):
        if bar.get("repeatStart"):
            open_repeat = True
        if bar.get("repeatEnd") is not None:
            if not open_repeat:
                bars[passage_start]["repeatStart"] = True
            open_repeat = False
            passage_start = i + 1


def reading_from(text: str) -> Reading:
    """The model's JSON as a reading, or a refusal. Every bound is checked here; nothing the model wrote reaches the reply as it was written."""
    try:
        read = SheetRead.model_validate(json.loads(text))
    except (ValueError, ValidationError):
        raise Refused(REFUSAL_NOT_FINISHED) from None
    if read.sheet == "tab_or_grid":
        raise Refused(REFUSAL_TAB)
    if read.sheet == "unreadable":
        raise Refused(REFUSAL_DARK)
    if read.sheet != "drum_set":
        raise Refused(REFUSAL_NOT_A_SHEET)
    if read.cannotDraw:
        raise Refused(_cannot_draw_line(read.cannotDraw[0]))
    if (read.meter.num, read.meter.den) not in ACCEPTED_METERS:
        raise Refused(_cannot_draw_line(CannotDrawItem(kind="meter", detail=f"{read.meter.num}/{read.meter.den}")))
    if not read.bars:
        raise Refused(REFUSAL_NOT_A_SHEET)
    bars: list[dict[str, Any]] = []
    uncertain: list[int] = []
    unsure: list[int] = []
    damaged: list[int] = []
    spoiled: list[str] = []
    for i, bar in enumerate(read.bars):
        why: list[str] = []
        cells, dropped = _bar_grid(bar, read.meter.num, read.meter.den, why)
        bars.append(cells)
        if dropped or not bar.confident:
            uncertain.append(i)
        if not bar.confident:
            unsure.append(i)
        if dropped:
            damaged.append(i)
        spoiled += [f"bar {i + 1} {w}" for w in why]
    _refuse_what_was_lost(read, bars, damaged, unsure, spoiled)
    _lead_in(bars)
    _with_repeats_closed(bars)
    bpm = read.bpm if read.bpm is not None and BPM_MIN <= read.bpm <= BPM_MAX else None
    grid = {"meter": {"num": read.meter.num, "den": read.meter.den}, "twoVoices": read.twoVoices, "bars": bars}
    return Reading(grid, _clean_text(read.title, MAX_TITLE), bpm, uncertain, 0, 0, 0)


def looks_like_a_timeout(e: BaseException) -> bool:
    """Whether this is the wait running out, wherever it was raised.

    The SDK wraps a timeout on the request itself as `anthropic.APITimeoutError`,
    but a timeout while the stream's body is being read comes straight up from
    the HTTP layer as its own `ReadTimeout`, which is how one escaped as a 500:
    no sentence for the drummer, no row on the bill, and a dropped connection
    the phone reported as being offline.

    It is matched by name rather than by class on purpose. The model SDK carries
    its own vendored copy of the HTTP library, so its exception classes are not
    the ones `import httpx` gives this module, and an `isinstance` check against
    ours would quietly never match the ones that actually arrive.
    """
    if isinstance(e, TimeoutError | anthropic.APITimeoutError):
        return True
    return type(e).__name__ in {"ReadTimeout", "ConnectTimeout", "WriteTimeout", "PoolTimeout", "TimeoutException"}


def read_sheet(image_b64: str, media_type: str, call: ModelCall, max_cost_cents: int, effort: str = DEFAULT_EFFORT) -> Reading:
    """One photo to one reading: the checks before the call, the call, the checks after. Raises `Refused` with the sentence to show; the SDK's own errors pass through."""
    decode_image(image_b64, media_type)
    try:
        reply = call(request_for(image_b64, media_type, effort))
    except Exception as e:
        # A timeout here is the same event as one the reader raises itself, so it leaves by the same door
        # and the route charges for it: the model has generated an answer either way. Everything else is
        # the SDK's to describe and passes through untouched.
        if looks_like_a_timeout(e):
            raise ReaderTimedOut from e
        raise
    cost = cost_cents(reply.input_tokens, reply.output_tokens)
    # Past this line the model has answered and been paid, so every refusal carries what it cost.
    try:
        if cost > max_cost_cents:
            raise Refused(REFUSAL_COST)
        if reply.stop_reason == "max_tokens":
            raise Refused(REFUSAL_NOT_FINISHED)
        if reply.stop_reason == "refusal":
            raise Refused(REFUSAL_NOT_A_SHEET)
        reading = reading_from(reply.text)
    except Refused as e:
        e.cost_cents = cost
        raise
    except Exception as e:
        # Anything the reader did not anticipate, with the model already paid. It leaves as a refusal
        # carrying the cost rather than as an exception carrying nothing, so the route can still put it
        # on the account's bill. Only the class name is logged: the reply's own text is never a log line.
        log.warning("photo: the reader could not finish a reply (%s)", type(e).__name__)
        refused = Refused(REFUSAL_NOT_FINISHED)
        refused.cost_cents = cost
        raise refused from e
    return Reading(reading.grid, reading.title, reading.bpm, reading.uncertain_bars, cost, reply.input_tokens, reply.output_tokens)
