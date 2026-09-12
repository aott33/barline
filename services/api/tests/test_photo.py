"""Photo import (M3-121): the gate, the bounds on every call, each refusal in the coach's words, and a photo that reaches no log and no reply."""

from __future__ import annotations

import base64
import json
import logging
import re
import struct
import time
from datetime import UTC, datetime, timedelta
from fractions import Fraction
from pathlib import Path
from typing import Any, get_args
from urllib.parse import parse_qs

import anthropic
import httpx
import httpx2
import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import rsa
from fastapi.testclient import TestClient
from jwt.algorithms import RSAAlgorithm

from barline_api import auth
from barline_api.limits import RateWindow
from barline_api.main import app
from barline_api.photo import route
from barline_api.photo.grid import EDITOR_ROWS, HANDS, KEPT_MARKS, STAFF_POSITIONS, onsets_of
from barline_api.photo.reader import (
    DEFAULT_EFFORT,
    EFFORT_LEVELS,
    FUNCTION_SECONDS,
    MAX_BARS,
    MAX_IMAGE_SIDE,
    MAX_OUTPUT_TOKENS,
    MAX_TITLE,
    MODEL,
    MODEL_BASE_URL,
    OUTPUT_SCHEMA,
    PROMPT_TOKENS,
    REFUSAL_BARLINES,
    REFUSAL_COST,
    REFUSAL_DARK,
    REFUSAL_DRUM_LOST,
    REFUSAL_LOST,
    REFUSAL_NOT_A_PHOTO,
    REFUSAL_NOT_A_SHEET,
    REFUSAL_NOT_FINISHED,
    REFUSAL_TAB,
    REFUSAL_TOO_LARGE,
    STREAM_SECONDS,
    SYSTEM_PROMPT,
    Mark,
    ModelReply,
    ReaderTimedOut,
    Refused,
    Row,
    Rows,
    SheetRead,
    client_options,
    cost_cents,
    image_dimensions,
    read_sheet,
    reading_from,
    request_for,
    worst_case_cents,
)
from barline_api.photo.route import ENOUGH_TODAY, TALLY_UNREACHABLE, get_model_call, get_tally
from barline_api.photo.tally import MAX_ROWS, PhotoTally
from barline_api.photo.tally import TIMEOUT_SECONDS as PhotoTally_TIMEOUT
from barline_api.settings import DEFAULT_PHOTO_DAILY_CALLS, DEFAULT_PHOTO_DAILY_CENTS, DEFAULT_PHOTO_MAX_COST_CENTS

FIXTURES = Path(__file__).resolve().parents[3] / "packages" / "chart-schema" / "fixtures"
PROJECT = "https://project.supabase.co"
ISSUER = f"{PROJECT}/auth/v1"
USER_A = "aaaaaaaa-0000-0000-0000-000000000001"
USER_B = "bbbbbbbb-0000-0000-0000-000000000002"
MODEL_KEY = "model-key-for-tests-only"
SERVICE_KEY = "service-role-key-for-tests-only"


# ---- Images made by hand: a header is all the reader looks at -------------------------------


def png(width: int = 1200, height: int = 1600) -> bytes:
    return b"\x89PNG\r\n\x1a\n" + struct.pack(">I", 13) + b"IHDR" + struct.pack(">II", width, height) + b"\x08\x02\x00\x00\x00" + b"\x00" * 4


def jpeg(width: int = 1200, height: int = 1600) -> bytes:
    app0 = b"\xff\xe0" + struct.pack(">H", 16) + b"JFIF\x00" + b"\x00" * 9
    sof0 = b"\xff\xc0" + struct.pack(">H", 17) + b"\x08" + struct.pack(">HH", height, width) + b"\x03" + b"\x00" * 9
    return b"\xff\xd8" + app0 + sof0 + b"\xff\xd9"


def b64(data: bytes) -> str:
    return base64.b64encode(data).decode()


# ---- A model that answers what the spike table lists -------------------------------------


def teacher_read(**over: Any) -> dict[str, Any]:
    chart = json.loads((FIXTURES / "teacher-beats.chart.json").read_text())
    bars = [
        {"label": bar.get("section"), "resolution": "1/8", "rows": rows, "marks": [], "confident": True, "repeatStart": False, "repeatEnd": None}
        for bar, rows in zip(chart["bars"], onsets_of(chart["bars"], 4, 4), strict=True)
    ]
    out = {"sheet": "drum_set", "title": "Six beats", "bpm": 80, "meter": {"num": 4, "den": 4}, "twoVoices": False, "bars": bars, "cannotDraw": []}
    out.update(over)
    return out


class FakeModel:
    """Answers one reply, remembers every request."""

    def __init__(self, reply: ModelReply | Exception) -> None:
        self.reply = reply
        self.requests: list[dict[str, Any]] = []

    def __call__(self, request: dict[str, Any]) -> ModelReply:
        self.requests.append(request)
        if isinstance(self.reply, Exception):
            raise self.reply
        return self.reply


def answer(data: dict[str, Any], input_tokens: int = 3000, output_tokens: int = 900, stop: str = "end_turn") -> ModelReply:
    return ModelReply(json.dumps(data), input_tokens, output_tokens, stop)


class FakePhotoCalls:
    """Enough of PostgREST for photo_calls: the windowed select and the insert. Records every request."""

    def __init__(self) -> None:
        self.rows: list[dict[str, Any]] = []
        self.requests: list[Any] = []
        #: Set to a status to make the table answer badly, the way a wedged project would.
        self.fails_with: int | None = None

    def transport(self):
        return httpx.MockTransport(self.handle)

    def add(self, user_id: str, cost_cents: int, ago: timedelta = timedelta()) -> None:
        self.rows.append({"user_id": user_id, "cost_cents": cost_cents, "called_at": datetime.now(UTC) - ago})

    def handle(self, request):
        self.requests.append(request)
        assert request.headers["apikey"] == SERVICE_KEY and request.headers["authorization"] == f"Bearer {SERVICE_KEY}"
        assert request.url.path == "/rest/v1/photo_calls"
        if self.fails_with:
            return httpx.Response(self.fails_with, json={"message": "the table is not having it"})
        if request.method == "GET":
            q = parse_qs(request.url.query.decode())
            owner = q["user_id"][0].removeprefix("eq.")
            since = datetime.fromisoformat(q["called_at"][0].removeprefix("gte."))
            limit = int(q["limit"][0])
            found = [r for r in self.rows if r["user_id"] == owner and r["called_at"] >= since]
            return httpx.Response(200, json=[{"cost_cents": r["cost_cents"]} for r in found[:limit]])
        if request.method == "POST":
            row = json.loads(request.content)
            self.add(row["user_id"], row["cost_cents"])
            return httpx.Response(201, json=[row])
        return httpx.Response(405)


@pytest.fixture
def signer(monkeypatch: pytest.MonkeyPatch):
    private = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    entry = dict(RSAAlgorithm.to_jwk(private.public_key(), as_dict=True), kid="k1", alg="RS256", use="sig")
    monkeypatch.setattr(auth, "fetch_jwks", lambda url: {"keys": [entry]})
    auth.reset_jwks_caches()
    monkeypatch.setenv("SUPABASE_URL", PROJECT)
    monkeypatch.setenv("SUPABASE_SERVICE_ROLE_KEY", SERVICE_KEY)
    monkeypatch.setenv("BARLINE_PHOTO_MODEL_KEY", MODEL_KEY)
    monkeypatch.setenv("BARLINE_PHOTO_ALLOWED_USERS", USER_A)
    for name in ("BARLINE_PHOTO_MAX_COST_CENTS", "BARLINE_PHOTO_DAILY_CALLS", "BARLINE_PHOTO_DAILY_CENTS"):
        monkeypatch.delenv(name, raising=False)
    monkeypatch.setattr(route, "rate", RateWindow(route.RATE_LIMIT, route.RATE_WINDOW_SECONDS))
    calls = FakePhotoCalls()
    app.dependency_overrides[get_tally] = lambda: PhotoTally(f"{PROJECT}/rest/v1", SERVICE_KEY, transport=calls.transport())

    def token(sub: str = USER_A) -> str:
        now = int(time.time())
        claims = {"sub": sub, "iss": ISSUER, "aud": "authenticated", "iat": now, "exp": now + 3600}
        return jwt.encode(claims, private, algorithm="RS256", headers={"kid": "k1"})

    # The day's tally hangs off the token maker, so a test that cares can reach it as `signer.calls`
    # and every test that does not gets an empty one.
    token.calls = calls
    yield token
    auth.reset_jwks_caches()
    app.dependency_overrides.pop(get_model_call, None)
    app.dependency_overrides.pop(get_tally, None)


def use(model: FakeModel) -> None:
    app.dependency_overrides[get_model_call] = lambda: model


def bearer(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def recorded(calls: FakePhotoCalls) -> dict[str, Any]:
    """The first row the route put on the account's bill."""
    return json.loads(next(q for q in calls.requests if q.method == "POST").content)


def photo(data: bytes = b"", media_type: str = "image/jpeg") -> dict[str, str]:
    return {"image": b64(data or jpeg()), "mediaType": media_type}


# ---- The gate ------------------------------------------------------------------------------------


def test_the_gate_is_the_token_and_the_list_and_nothing_in_the_body(signer) -> None:
    client = TestClient(app)
    unknown = client.get("/no/such/route")
    assert client.get("/photo/access").status_code == 401
    off_list = client.get("/photo/access", headers=bearer(signer(USER_B)))
    assert off_list.status_code == 404 and off_list.json() == unknown.json()
    assert client.post("/photo/chart", json=photo(), headers=bearer(signer(USER_B))).status_code == 404
    on_list = client.get("/photo/access", headers=bearer(signer()))
    assert on_list.status_code == 200 and on_list.json() == {"ok": True}
    # The user is the token's. A body that names another account changes nothing: it is not even a field.
    use(FakeModel(answer(teacher_read())))
    r = client.post("/photo/chart", json={**photo(), "userId": USER_A}, headers=bearer(signer(USER_B)))
    assert r.status_code == 404


def test_unconfigured_is_no_door_for_the_unlisted_and_a_plain_503_for_the_listed(signer, monkeypatch: pytest.MonkeyPatch) -> None:
    client = TestClient(app)
    monkeypatch.delenv("BARLINE_PHOTO_MODEL_KEY", raising=False)
    assert client.get("/photo/access", headers=bearer(signer(USER_B))).status_code == 404
    for r in (client.get("/photo/access", headers=bearer(signer())), client.post("/photo/chart", json=photo(), headers=bearer(signer()))):
        assert r.status_code == 503 and r.json() == {"detail": {"message": "Photo import is not set up on this build."}}
    monkeypatch.setenv("BARLINE_PHOTO_MODEL_KEY", MODEL_KEY)
    monkeypatch.delenv("BARLINE_PHOTO_ALLOWED_USERS", raising=False)
    assert client.get("/photo/access", headers=bearer(signer())).status_code == 404


def test_the_routes_are_not_described_to_anyone() -> None:
    spec = TestClient(app).get("/openapi.json").json()
    assert not [p for p in spec["paths"] if p.startswith("/photo")]
    assert "/charts/validate" in spec["paths"]


# ---- A reading ---------------------------------------------------------------------------------


def test_a_sheet_comes_back_as_the_grid_with_what_it_cost(signer) -> None:
    model = FakeModel(answer(teacher_read()))
    use(model)
    r = TestClient(app).post("/photo/chart", json=photo(), headers=bearer(signer()))
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["title"] == "Six beats" and body["bpm"] == 80 and body["uncertainBars"] == []
    assert body["costCents"] == cost_cents(3000, 900) == 4
    grid = body["grid"]
    assert grid["meter"] == {"num": 4, "den": 4} and grid["twoVoices"] is False and len(grid["bars"]) == 6
    assert [b["rows"]["kick"] for b in grid["bars"]] == ["x...x...", "x...xx..", "xx..xx..", "x..xx...", "x.x.x.x.", "x..x.x.."]
    assert grid["bars"][0]["label"] == "Beat 1" and grid["bars"][0]["resolution"] == "1/8"
    # The one call carried the photo as an image block, the schema, and the ceiling on what the model may write.
    [request] = model.requests
    assert request["model"] == MODEL and request["max_tokens"] == MAX_OUTPUT_TOKENS
    # The effort is stated, not defaulted: this model thinks by default and spends it from max_tokens.
    assert request["output_config"] == {"format": {"type": "json_schema", "schema": OUTPUT_SCHEMA}, "effort": DEFAULT_EFFORT}
    [image, text] = request["messages"][0]["content"]
    assert image["type"] == "image" and image["source"]["media_type"] == "image/jpeg" and image["source"]["data"] == b64(jpeg())
    assert text["type"] == "text"


def test_uncertain_bars_are_the_ones_the_model_doubted_and_the_ones_it_got_wrong(signer) -> None:
    data = teacher_read()
    data["bars"][1]["rows"]["kick"] = "x...xx.."  # right length
    data["bars"][2]["rows"]["kick"] = "xx..xx"  # wrong length and not a half of one: dropped, and the bar is marked
    data["bars"][2]["marks"] = [{"row": "snare", "slot": 0, "mark": "accent"}]  # not struck there: dropped too
    data["bars"][3]["confident"] = False  # doubted rather than damaged, and still marked
    data["bars"][0]["marks"] = [{"row": "hihat", "slot": 0, "mark": "open"}, {"row": "snare", "slot": 2, "mark": "R"}, {"row": "snare", "slot": 2, "mark": "accent"}]
    data["bars"][5]["rows"]["floor"] = "........"  # struck nowhere: not a row, and not a doubt either
    data["bars"][5]["rows"]["tom1"] = None  # left null, as the schema allows
    use(FakeModel(answer(data)))
    r = TestClient(app).post("/photo/chart", json=photo(), headers=bearer(signer()))
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["uncertainBars"] == [2, 3]
    bars = body["grid"]["bars"]
    assert "kick" not in bars[2]["rows"] and bars[2]["marks"] == [] and set(bars[5]["rows"]) == {"hihat", "snare", "kick"}
    assert bars[0]["marks"] == [{"row": "hihat", "slot": 0, "mark": "open"}, {"row": "snare", "slot": 2, "mark": "R"}, {"row": "snare", "slot": 2, "mark": "accent"}]


def test_a_mark_that_cannot_sit_on_its_row_is_dropped_and_a_row_or_mark_outside_the_schema_is_a_refusal() -> None:
    data = teacher_read()
    data["bars"][0]["marks"] = [{"row": "snare", "slot": 2, "mark": "open"}, {"row": "hihat", "slot": 0, "mark": "ghost"}]
    reading = reading_from(json.dumps(data))
    assert reading.grid["bars"][0]["marks"] == [] and reading.uncertain_bars == [0]
    for mutate in (lambda d: d["bars"][0]["rows"].update({"cowbell": "x.x.x.x."}), lambda d: d["bars"][0]["marks"].append({"row": "kick", "slot": 0, "mark": "marcato"})):
        broken = teacher_read()
        mutate(broken)
        with pytest.raises(Refused, match=REFUSAL_NOT_FINISHED):
            reading_from(json.dumps(broken))


def test_doubt_never_refuses_a_sheet_however_much_of_it_the_reader_doubted() -> None:
    # The coach's ruling, 12 September 2026. A doubted bar was read: the editor bands it and the teacher
    # checks it against the paper, which is the whole design. Refusing on doubt turned a sheet that was
    # mostly right into nothing at all, and told the teacher nothing they could act on.
    data = teacher_read()
    for bar in data["bars"]:
        bar["confident"] = False
    reading = reading_from(json.dumps(data))
    assert reading.uncertain_bars == list(range(len(data["bars"])))
    assert reading.grid["bars"][0]["rows"]["hihat"]  # and the chart is all there


def test_a_sheet_that_lost_part_of_itself_is_refused_with_what_to_do_about_it() -> None:
    # A dropped drum line draws as silence and nobody proofreads a page for what is not on it, so this
    # is the wrongness that refuses rather than bands.
    data = teacher_read()
    for bar in data["bars"][2:]:
        bar["rows"]["kick"] = "xx..xx"  # neither the slot count nor a half of it
    with pytest.raises(Refused, match=re.escape(REFUSAL_LOST)):
        reading_from(json.dumps(data))
    # One damaged bar in six is mended by hand in seconds, so it is handed over banded.
    data = teacher_read()
    data["bars"][2]["rows"]["kick"] = "xx..xx"
    assert reading_from(json.dumps(data)).uncertain_bars == [2]


def test_a_sheet_whose_bars_mostly_end_early_is_the_barlines_being_wrong_and_says_so() -> None:
    # Half a sheet of bars that stop at the halfway point is the reader not having found the barlines.
    # A teacher cannot mend that note by note: every band points at the wrong bar.
    data = teacher_read()
    for bar in data["bars"][1:]:
        bar["rows"] = {"hihat": "xxxx....", "snare": "..x.....", "kick": "x......."}
    with pytest.raises(Refused, match=re.escape(REFUSAL_BARLINES)):
        reading_from(json.dumps(data))


def test_the_first_bar_may_be_short_because_that_is_a_pickup_and_not_a_mistake() -> None:
    # The one bar on any sheet that is short on purpose. Counting it flagged every sheet with a pickup.
    data = teacher_read()
    data["bars"][0]["rows"] = {"hihat": "xx......", "kick": "x......."}
    reading = reading_from(json.dumps(data))
    assert reading.uncertain_bars == []


def test_a_pickup_is_written_at_the_end_of_its_bar_so_it_leads_into_bar_one() -> None:
    # The grid has nothing that says "this bar is a pickup", so a pickup arrives as a full bar with the
    # notes at the front. Played, that is the pickup on beat 1 and then three beats of nothing, and since
    # Play loops, the student hears it land three beats early on every pass.
    data = teacher_read()
    data["bars"][0]["rows"] = {"hihat": "xx......", "kick": "x......."}
    data["bars"][0]["marks"] = [{"row": "hihat", "slot": 1, "mark": "accent"}]
    bar = reading_from(json.dumps(data)).grid["bars"][0]
    assert bar["rows"]["hihat"] == "......xx"
    assert bar["rows"]["kick"] == "......x."
    # The marks move with the notes, or the accent lands on a slot nothing is struck on and is lost.
    assert bar["marks"] == [{"row": "hihat", "slot": 7, "mark": "accent"}]


def test_a_short_bar_in_the_middle_of_a_sheet_is_left_where_it_is() -> None:
    # Almost always a misread rather than a pickup. Moving its notes would hide that rather than fix it.
    data = teacher_read()
    data["bars"][2]["rows"] = {"hihat": "xx......", "kick": "x......."}
    bar = reading_from(json.dumps(data)).grid["bars"][2]
    assert bar["rows"]["hihat"] == "xx......"


def test_a_full_first_bar_is_not_moved_and_a_one_bar_sheet_is_left_alone() -> None:
    data = teacher_read()
    assert reading_from(json.dumps(data)).grid["bars"][0]["rows"]["hihat"] == "xxxxxxxx"
    lone = teacher_read()
    lone["bars"] = [lone["bars"][0]]
    lone["bars"][0]["rows"] = {"hihat": "xx......", "kick": "x......."}
    assert reading_from(json.dumps(lone)).grid["bars"][0]["rows"]["hihat"] == "xx......"


def test_a_drum_the_reader_wrote_somewhere_and_kept_nowhere_refuses_the_sheet() -> None:
    # A groove handed back with its kick gone from every bar is not a sheet with mistakes in it.
    data = teacher_read()
    for bar in data["bars"]:
        bar["rows"]["kick"] = "xx..xx"
    with pytest.raises(Refused, match=re.escape(REFUSAL_DRUM_LOST)):
        reading_from(json.dumps(data))


def _lossy_sheet() -> dict[str, Any]:
    """A sheet that lost a row in most of its bars, which is what a refusal is for now."""
    data = teacher_read()
    for bar in data["bars"][1:]:
        bar["rows"]["hihat"] = "xxxxx"  # neither the slot count nor a half of it, so it is dropped
    return data


def test_a_refused_sheet_says_in_the_log_which_bars_were_flagged_and_why(caplog: pytest.LogCaptureFixture) -> None:
    # A sheet that keeps coming back has to be workable out from the log rather than photographed again.
    data = _lossy_sheet()
    data["bars"][3]["confident"] = False
    with caplog.at_level(logging.WARNING, logger="barline_api.photo"), pytest.raises(Refused):
        reading_from(json.dumps(data))
    line = caplog.text
    assert "refused" in line and "6 bars" in line
    assert "meter 4/4" in line
    assert "hihat=5/8" in line  # the row the model wrote short, and what it should have been
    assert "damaged [2, 3, 4, 5, 6]" in line
    assert "unsure [4]" in line  # doubt is still reported even though it no longer refuses anything
    assert data["title"] not in line


def test_the_log_on_a_refusal_carries_no_row_content(caplog: pytest.LogCaptureFixture) -> None:
    data = _lossy_sheet()
    with caplog.at_level(logging.WARNING, logger="barline_api.photo"), pytest.raises(Refused):
        reading_from(json.dumps(data))
    # A row's cells say what the sheet plays. The log carries how long they were and never what they held.
    for bar in data["bars"]:
        for cells in bar["rows"].values():
            if cells and len(cells) > 4:
                assert cells not in caplog.text


def test_a_row_written_at_eighths_in_a_sixteenths_bar_is_kept_rather_than_thrown_away() -> None:
    # The same reading, note for note: no sixteenth on that drum means every slot it has falls on an eighth.
    # Dropping it lost a whole drum line from the bar and flagged the bar for it.
    data = teacher_read()
    data["bars"][0]["resolution"] = "1/16"
    data["bars"][0]["rows"] = {"hihat": "xxxxxxxxxxxxxxxx", "snare": "..x...x.", "kick": "x...x..."}
    reading = reading_from(json.dumps(data))
    bar = reading.grid["bars"][0]
    assert bar["resolution"] == "1/16"
    assert bar["rows"]["snare"] == "....x.......x..."
    assert bar["rows"]["kick"] == "x.......x......."
    assert 0 not in reading.uncertain_bars  # nothing was dropped, so nothing to doubt


def test_a_mark_moves_with_the_row_it_sits_on_when_that_row_is_widened() -> None:
    # Widening a row moves every note in it. A mark that did not move would land on the wrong note, or on
    # none, which would drop it and flag the bar for a repair that was supposed to save the bar.
    data = teacher_read()
    data["bars"][0]["resolution"] = "1/16"
    data["bars"][0]["rows"] = {"hihat": "xxxxxxxxxxxxxxxx", "snare": "..x...x.", "kick": "x...x..."}
    data["bars"][0]["marks"] = [{"row": "snare", "slot": 2, "mark": "accent"}]
    reading = reading_from(json.dumps(data))
    bar = reading.grid["bars"][0]
    assert bar["rows"]["snare"][4] == "x"
    assert bar["marks"] == [{"row": "snare", "slot": 4, "mark": "accent"}]
    assert 0 not in reading.uncertain_bars


def test_a_bar_whose_rows_all_say_the_other_resolution_is_read_at_the_one_they_agree_on() -> None:
    # The model states a resolution and then writes the rows. When they disagree the rows are the reading
    # and the label is a word about it, so taking the label at its word threw every row of the bar away.
    data = teacher_read()
    data["bars"][0]["resolution"] = "1/8"
    data["bars"][0]["rows"] = {"hihat": "x.x.x.x.x.x.x.x.", "snare": "....x.......x...", "kick": "x.......x......."}
    reading = reading_from(json.dumps(data))
    bar = reading.grid["bars"][0]
    assert bar["resolution"] == "1/16"
    assert bar["rows"]["hihat"] == "x.x.x.x.x.x.x.x."
    assert 0 not in reading.uncertain_bars


def test_rows_that_disagree_with_each_other_are_repaired_one_at_a_time_and_the_rest_dropped() -> None:
    data = teacher_read()
    data["bars"][0]["resolution"] = "1/16"
    # One row at the stated resolution, one at half it (recoverable), one at neither (dropped).
    data["bars"][0]["rows"] = {"hihat": "xxxxxxxxxxxxxxxx", "kick": "x...x...", "snare": "..x"}
    reading = reading_from(json.dumps(data))
    bar = reading.grid["bars"][0]
    assert bar["rows"]["hihat"] == "xxxxxxxxxxxxxxxx"
    assert bar["rows"]["kick"] == "x.......x......."
    assert "snare" not in bar["rows"]
    assert 0 in reading.uncertain_bars  # the dropped row is what makes the bar worth checking


def test_a_backward_repeat_with_no_forward_one_starts_where_the_editor_would_start_it() -> None:
    from barline_api.chart.validate import validate

    def repeats(ends: dict[int, int], starts: tuple[int, ...] = ()) -> list[tuple[bool, int | None]]:
        data = teacher_read()
        for i in starts:
            data["bars"][i]["repeatStart"] = True
        for i, n in ends.items():
            data["bars"][i]["repeatEnd"] = n
        grid = reading_from(json.dumps(data)).grid
        return [(bool(b.get("repeatStart")), b.get("repeatEnd")) for b in grid["bars"]]

    marks = repeats({5: 4})
    assert marks[0] == (True, None) and marks[5] == (False, 4)
    marks = repeats({5: 4}, starts=(2,))
    assert marks[0] == (False, None) and marks[2] == (True, None)
    # Two orphan closes: the second passage starts after the first one ends, never on bar 1 again.
    marks = repeats({1: 2, 3: 4})
    assert [m[0] for m in marks] == [True, False, True, False, False, False]
    # An end on bar 1 itself is a one-bar passage.
    assert repeats({0: 2})[0] == (True, 2)
    # A second close inside an open passage does not open another one on top of it.
    marks = repeats({2: 2, 3: 2}, starts=(1,))
    assert [m[0] for m in marks] == [False, True, False, True, False, False]
    # And every one of these is a chart rule 6 passes, once the phone writes it.
    for ends, starts in (({5: 4}, ()), ({1: 2, 3: 4}, ()), ({0: 2}, ()), ({2: 2, 3: 2}, (1,))):
        data = teacher_read()
        for i in starts:
            data["bars"][i]["repeatStart"] = True
        for i, n in ends.items():
            data["bars"][i]["repeatEnd"] = n
        grid = reading_from(json.dumps(data)).grid
        bars = [{"voices": [{"stem": "up", "events": [{"dur": "1/1", "rest": True}]}], **{k: v for k, v in b.items() if k in ("repeatStart", "repeatEnd")}} for b in grid["bars"]]
        chart = json.loads((FIXTURES / "teacher-beats.chart.json").read_text())
        assert validate({**chart, "bars": bars}) == [], (ends, starts)


def test_the_title_the_tempo_and_the_labels_are_bounded_and_a_misread_tempo_is_dropped() -> None:
    data = teacher_read(title="  A heading   with  gaps " + "x" * 200, bpm=400)
    data["bars"][0]["label"] = "Exercise " + "1" * 60
    reading = reading_from(json.dumps(data))
    assert reading.title is not None and len(reading.title) == 120 and reading.title.startswith("A heading with gaps")
    assert reading.bpm is None
    assert len(reading.grid["bars"][0]["label"]) == 40
    assert reading_from(json.dumps(teacher_read(title=None, bpm=None))).title is None


# ---- Refusals, in the coach's words -----------------------------------------------------------


@pytest.mark.parametrize(
    ("over", "line"),
    [
        ({"sheet": "not_a_drum_sheet", "bars": []}, REFUSAL_NOT_A_SHEET),
        ({"sheet": "tab_or_grid", "bars": []}, REFUSAL_TAB),
        ({"sheet": "unreadable", "bars": []}, REFUSAL_DARK),
        ({"bars": []}, REFUSAL_NOT_A_SHEET),
        ({"meter": {"num": 5, "den": 4}}, "This sheet is in 5/4, which the editor cannot hold yet."),
        ({"cannotDraw": [{"kind": "roll", "detail": None}]}, "This sheet has a roll the editor cannot hold yet. Type that bar instead."),
        ({"cannotDraw": [{"kind": "tuplet", "detail": None}]}, "This sheet has triplets, which the editor cannot hold yet."),
        ({"cannotDraw": [{"kind": "tie", "detail": None}]}, "This sheet has tied notes, which the editor cannot hold yet."),
        ({"cannotDraw": [{"kind": "ending", "detail": None}]}, "This sheet has first and second endings, which the editor cannot hold yet."),
        ({"cannotDraw": [{"kind": "finer", "detail": None}]}, "This sheet has notes finer than sixteenths, which the editor cannot hold yet."),
        ({"cannotDraw": [{"kind": "meter", "detail": "7/8"}]}, "This sheet is in 7/8, which the editor cannot hold yet."),
        ({"cannotDraw": [{"kind": "meter", "detail": "seven <b>eight</b>"}]}, "This sheet is in a meter the editor cannot hold yet."),
        ({"cannotDraw": [{"kind": "meterChange", "detail": None}]}, "This sheet changes time signature. Photograph each part on its own."),
        ({"cannotDraw": [{"kind": "twoStaves", "detail": None}]}, "This sheet has two staves. Photograph one at a time."),
        ({"cannotDraw": [{"kind": "drum", "detail": "cowbell"}]}, "This sheet has a cowbell part, and the editor has no row for it yet."),
        ({"cannotDraw": [{"kind": "drum", "detail": "the bongos"}]}, "This sheet has a drum part, and the editor has no row for it yet."),
        ({"cannotDraw": [{"kind": "tab", "detail": None}]}, REFUSAL_TAB),
        ({"cannotDraw": [{"kind": "other", "detail": "anything the model wrote"}]}, "This sheet uses notation the editor cannot hold yet."),
    ],
)
def test_each_refusal_is_one_fixed_sentence(signer, over: dict[str, Any], line: str) -> None:
    use(FakeModel(answer(teacher_read(**over))))
    r = TestClient(app).post("/photo/chart", json=photo(), headers=bearer(signer()))
    assert r.status_code == 422, r.text
    assert r.json() == {"detail": {"message": line}}
    assert "anything the model wrote" not in r.text and "bongos" not in r.text


def test_a_reply_that_is_not_the_schema_or_did_not_finish_is_a_refusal_not_a_crash(signer) -> None:
    client = TestClient(app)
    for reply in (ModelReply("not json", 100, 10, "end_turn"), ModelReply('{"sheet": "drum_set"}', 100, 10, "end_turn"), answer(teacher_read(), stop="max_tokens")):
        use(FakeModel(reply))
        r = client.post("/photo/chart", json=photo(), headers=bearer(signer()))
        assert r.status_code == 422 and r.json()["detail"]["message"] == REFUSAL_NOT_FINISHED
    use(FakeModel(answer(teacher_read(), stop="refusal")))
    r = client.post("/photo/chart", json=photo(), headers=bearer(signer()))
    assert r.status_code == 422 and r.json()["detail"]["message"] == REFUSAL_NOT_A_SHEET


def test_a_reading_over_the_cost_cap_is_refused_and_not_shown(signer, monkeypatch: pytest.MonkeyPatch) -> None:
    use(FakeModel(answer(teacher_read(), input_tokens=3000, output_tokens=900)))
    monkeypatch.setenv("BARLINE_PHOTO_MAX_COST_CENTS", "3")
    r = TestClient(app).post("/photo/chart", json=photo(), headers=bearer(signer()))
    assert r.status_code == 422 and r.json()["detail"]["message"] == REFUSAL_COST and "grid" not in r.text
    # The refusal that most needs to be on the bill: the sheet is withheld, but it was paid for at its real cost.
    row = recorded(signer.calls)
    assert row == {"user_id": USER_A, "cost_cents": 4}


# ---- What is not a photo, and never echoed -------------------------------------------------------


def test_what_is_not_a_photo_is_refused_before_any_call(signer) -> None:
    model = FakeModel(answer(teacher_read()))
    use(model)
    client = TestClient(app)
    cases = [
        photo(media_type="image/gif"),
        {"image": "not base64!!", "mediaType": "image/jpeg"},
        {"image": b64(b"GIF89a" + b"\x00" * 40), "mediaType": "image/jpeg"},
        {"image": b64(b"\x89PNG\r\n\x1a\n" + b"\x00" * 8), "mediaType": "image/png"},
        {"image": b64(jpeg()), "mediaType": "image/png"},
    ]
    for body in cases:
        r = client.post("/photo/chart", json=body, headers=bearer(signer()))
        assert r.status_code == 422 and r.json()["detail"]["message"] == REFUSAL_NOT_A_PHOTO, body["mediaType"]
    r = client.post("/photo/chart", json={"image": b64(png(MAX_IMAGE_SIDE + 1, 10)), "mediaType": "image/png"}, headers=bearer(signer()))
    assert r.status_code == 422 and r.json()["detail"]["message"] == REFUSAL_TOO_LARGE
    assert model.requests == []


def test_a_body_the_parser_refuses_gets_the_sentence_and_never_the_photo_back(signer) -> None:
    client = TestClient(app)
    marker = b64(b"\xff\xd8" + b"MARKER-THAT-MUST-NOT-COME-BACK" * 40)
    for body in ({"image": marker}, {"image": marker, "mediaType": 7}, {"image": 12, "mediaType": "image/jpeg"}, {"image": marker, "mediaType": "image/jpeg", "extra": 1}):
        r = client.post("/photo/chart", json=body, headers=bearer(signer()))
        assert r.status_code == 422, body
        assert r.json() == {"detail": {"message": REFUSAL_NOT_A_PHOTO}}
        assert marker[:40] not in r.text
    # Every other route keeps FastAPI's reply, which names what was wrong.
    r = client.post("/charts/validate", content=b"not json", headers={"Content-Type": "application/json", **bearer(signer())})
    assert r.status_code == 422 and "JSON" in r.text


def test_image_dimensions_read_the_header_and_nothing_else() -> None:
    assert image_dimensions(png(640, 480), "image/png") == (640, 480)
    assert image_dimensions(jpeg(1200, 1600), "image/jpeg") == (1200, 1600)
    # A phone's JPEG: an EXIF APP1 segment first, carrying a thumbnail with its own start and frame markers inside it,
    # then APP2, the tables, and the frame header. The thumbnail's frame must not be read as the photo's.
    thumb = b"\xff\xd8" + b"\xff\xc0" + struct.pack(">H", 17) + b"\x08" + struct.pack(">HH", 120, 160) + b"\x03" + b"\x00" * 9 + b"\xff\xd9"
    exif = b"Exif\x00\x00" + b"\x00" * 30 + thumb
    app1 = b"\xff\xe1" + struct.pack(">H", len(exif) + 2) + exif
    app2 = b"\xff\xe2" + struct.pack(">H", 8) + b"ICC\x00\x00\x00"
    dqt = b"\xff\xdb" + struct.pack(">H", 67) + b"\x00" * 65
    dht = b"\xff\xc4" + struct.pack(">H", 4) + b"\x00\x00"
    sof0 = b"\xff\xc0" + struct.pack(">H", 17) + b"\x08" + struct.pack(">HH", 3024, 4032) + b"\x03" + b"\x00" * 9
    assert image_dimensions(b"\xff\xd8" + app1 + app2 + dqt + dht + sof0 + b"\xff\xd9", "image/jpeg") == (4032, 3024)
    # A progressive JPEG (SOF2), and one with a huffman table before the frame header.
    dht = b"\xff\xc4" + struct.pack(">H", 4) + b"\x00\x00"
    sof2 = b"\xff\xc2" + struct.pack(">H", 17) + b"\x08" + struct.pack(">HH", 300, 200) + b"\x03" + b"\x00" * 9
    assert image_dimensions(b"\xff\xd8" + dht + sof2, "image/jpeg") == (200, 300)
    assert image_dimensions(b"\xff\xd8" + b"\xff\xe0" + struct.pack(">H", 4) + b"\x00\x00", "image/jpeg") is None  # no frame header
    assert image_dimensions(png(0, 10), "image/png") is None
    assert image_dimensions(jpeg(), "image/png") is None and image_dimensions(png(), "image/jpeg") is None
    assert image_dimensions(b"", "image/jpeg") is None and image_dimensions(b"x" * 100, "image/gif") is None


def test_the_photo_and_the_key_reach_no_log_line_and_no_reply(signer, caplog: pytest.LogCaptureFixture) -> None:
    client = TestClient(app)
    image = b64(jpeg())
    failures: list[Exception] = [
        anthropic.APITimeoutError(request=httpx2.Request("POST", MODEL_BASE_URL)),
        anthropic.APIConnectionError(message=f"boom {MODEL_KEY}", request=httpx2.Request("POST", MODEL_BASE_URL)),
        anthropic.InternalServerError(f"boom {MODEL_KEY}", response=httpx2.Response(500, request=httpx2.Request("POST", MODEL_BASE_URL)), body=None),
        anthropic.RateLimitError(f"slow down {MODEL_KEY}", response=httpx2.Response(429, request=httpx2.Request("POST", MODEL_BASE_URL)), body=None),
    ]
    with caplog.at_level(logging.DEBUG):
        for failure, want in zip(failures, (504, 502, 502, 502), strict=True):
            use(FakeModel(failure))
            r = client.post("/photo/chart", json={"image": image, "mediaType": "image/jpeg"}, headers=bearer(signer()))
            assert r.status_code == want, failure
            assert MODEL_KEY not in r.text and image[:32] not in r.text and "boom" not in r.text
            assert r.json()["detail"]["message"] in (route.MODEL_FAILED, route.MODEL_TIMED_OUT)
    assert caplog.records, "a failure is logged by status"
    for record in caplog.records:
        line = record.getMessage()
        assert MODEL_KEY not in line and image[:32] not in line


def test_the_rate_window_says_wait(signer, monkeypatch: pytest.MonkeyPatch) -> None:
    use(FakeModel(answer(teacher_read())))
    monkeypatch.setattr(route, "rate", RateWindow(2, 600))
    client = TestClient(app)
    assert client.post("/photo/chart", json=photo(), headers=bearer(signer())).status_code == 200
    assert client.post("/photo/chart", json=photo(), headers=bearer(signer())).status_code == 200
    r = client.post("/photo/chart", json=photo(), headers=bearer(signer()))
    assert r.status_code == 429 and r.json() == {"detail": {"message": route.TOO_MANY}}


# ---- The day's tally (M3-121.6) ---------------------------------------------------------------------


def test_a_reading_goes_on_the_accounts_day_with_what_it_cost_and_nothing_else(signer) -> None:
    use(FakeModel(answer(teacher_read(), input_tokens=3000, output_tokens=900)))
    client = TestClient(app)
    r = client.post("/photo/chart", json=photo(), headers=bearer(signer()))
    assert r.status_code == 200
    assert len([q for q in signer.calls.requests if q.method == "POST"]) == 1
    row = recorded(signer.calls)
    # The owner is the token's, the cost is the reading's, and the photo is not in the row at all.
    assert row == {"user_id": USER_A, "cost_cents": r.json()["costCents"]}


def test_a_refusal_the_model_was_paid_for_counts_and_one_before_the_call_does_not(signer) -> None:
    client = TestClient(app)
    # Refused after the model answered: the sheet is not handed over, but it was still bought.
    use(FakeModel(answer(teacher_read(sheet="tab_or_grid"))))
    assert client.post("/photo/chart", json=photo(), headers=bearer(signer())).status_code == 422
    assert len([q for q in signer.calls.requests if q.method == "POST"]) == 1
    # Refused before the model was called: nothing was spent, so nothing is on the bill.
    assert client.post("/photo/chart", json=photo(b"not a picture at all"), headers=bearer(signer())).status_code == 422
    assert len([q for q in signer.calls.requests if q.method == "POST"]) == 1


def test_the_day_closes_on_the_number_of_readings(signer) -> None:
    use(FakeModel(answer(teacher_read())))
    for _ in range(DEFAULT_PHOTO_DAILY_CALLS):
        signer.calls.add(USER_A, 0)
    r = TestClient(app).post("/photo/chart", json=photo(), headers=bearer(signer()))
    assert r.status_code == 429 and r.json() == {"detail": {"message": ENOUGH_TODAY}}


def test_the_day_closes_on_what_it_has_cost(signer) -> None:
    model = FakeModel(answer(teacher_read()))
    use(model)
    # Few readings, expensive ones: the money runs out long before the count does.
    signer.calls.add(USER_A, DEFAULT_PHOTO_DAILY_CENTS)
    r = TestClient(app).post("/photo/chart", json=photo(), headers=bearer(signer()))
    assert r.status_code == 429 and r.json() == {"detail": {"message": ENOUGH_TODAY}}
    # The point of counting first: the model was never asked, so the refusal cost nothing.
    assert model.requests == []


def test_the_daily_caps_stay_inside_the_page_the_tally_reads() -> None:
    """A cap above the page would mean the full-page refusal fires before the cap ever does, locking an account out for a day."""
    assert DEFAULT_PHOTO_DAILY_CALLS < MAX_ROWS


def test_a_full_page_of_readings_is_over_the_line_rather_than_paged_through(signer, monkeypatch: pytest.MonkeyPatch) -> None:
    """Both caps are lifted past the page, so the only thing that can refuse here is the full page itself."""
    use(FakeModel(answer(teacher_read())))
    monkeypatch.setenv("BARLINE_PHOTO_DAILY_CALLS", str(MAX_ROWS * 10))
    monkeypatch.setenv("BARLINE_PHOTO_DAILY_CENTS", str(MAX_ROWS * 10))
    for _ in range(MAX_ROWS):
        signer.calls.add(USER_A, 0)
    r = TestClient(app).post("/photo/chart", json=photo(), headers=bearer(signer()))
    assert r.status_code == 429 and r.json() == {"detail": {"message": ENOUGH_TODAY}}


def test_the_day_is_the_last_24_hours_and_this_account_only(signer) -> None:
    use(FakeModel(answer(teacher_read())))
    # Over both caps, but yesterday, and another account's besides.
    for _ in range(DEFAULT_PHOTO_DAILY_CALLS):
        signer.calls.add(USER_A, DEFAULT_PHOTO_DAILY_CENTS, ago=timedelta(hours=25))
    for _ in range(DEFAULT_PHOTO_DAILY_CALLS):
        signer.calls.add(USER_B, DEFAULT_PHOTO_DAILY_CENTS)
    assert TestClient(app).post("/photo/chart", json=photo(), headers=bearer(signer())).status_code == 200


def test_a_tally_that_cannot_be_read_refuses_the_sheet_rather_than_spending(signer) -> None:
    model = FakeModel(answer(teacher_read()))
    use(model)
    signer.calls.fails_with = 500
    r = TestClient(app).post("/photo/chart", json=photo(), headers=bearer(signer()))
    assert r.status_code == 502 and r.json() == {"detail": {"message": TALLY_UNREACHABLE}}
    # Not knowing what has been spent is not the same as nothing having been spent.
    assert model.requests == []


def test_a_tally_that_cannot_be_written_still_hands_over_the_sheet_that_was_paid_for(signer, caplog) -> None:
    use(FakeModel(answer(teacher_read())))

    class WriteFails(FakePhotoCalls):
        def handle(self, request):
            if request.method == "POST":
                self.requests.append(request)
                return httpx.Response(500, json={"message": "no"})
            return super().handle(request)

    calls = WriteFails()
    app.dependency_overrides[get_tally] = lambda: PhotoTally(f"{PROJECT}/rest/v1", SERVICE_KEY, transport=calls.transport())
    with caplog.at_level(logging.WARNING):
        r = TestClient(app).post("/photo/chart", json=photo(), headers=bearer(signer()))
    # The model has already been paid. Refusing now would throw the sheet away and not save the money.
    assert r.status_code == 200
    assert any("tally" in m for m in caplog.messages)


class ReadTimeout(Exception):
    """Stands in for the HTTP library's own timeout, which the model SDK carries a vendored copy of.

    Named rather than imported on purpose: the class that actually arrives in
    production comes from the SDK's vendored copy, not from this environment's,
    which is exactly why an `isinstance` check let one escape as a 500.
    """


@pytest.mark.parametrize(
    "error",
    [
        anthropic.APITimeoutError(request=httpx2.Request("POST", MODEL_BASE_URL)),
        ReaderTimedOut(),
        ReadTimeout("The read operation timed out"),
    ],
    ids=["the model went quiet", "the generation outran the reader's own deadline", "the stream's own read timed out"],
)
def test_a_sheet_that_times_out_is_still_charged_for(signer, error: Exception) -> None:
    """The wait ran out; the model still generated the answer and billed for it, and no usage came back to say how much."""
    use(FakeModel(error))
    r = TestClient(app).post("/photo/chart", json=photo(), headers=bearer(signer()))
    assert r.status_code == 504 and r.json() == {"detail": {"message": route.MODEL_TIMED_OUT}}
    row = recorded(signer.calls)
    # The worst case, since the real one is unknowable. A sheet that times out every time cannot be asked for all day.
    assert row == {"user_id": USER_A, "cost_cents": worst_case_cents()}


def test_a_timeout_from_the_stream_is_not_a_crash(signer, caplog) -> None:
    """The one that got away: a timeout while the body was being read left as a 500, so the drummer got no
    sentence, the account was not charged, and the dropped connection looked to the phone like being offline."""
    use(FakeModel(ReadTimeout("The read operation timed out")))
    with caplog.at_level(logging.WARNING):
        r = TestClient(app).post("/photo/chart", json=photo(), headers=bearer(signer()))
    assert r.status_code == 504 and r.json() == {"detail": {"message": route.MODEL_TIMED_OUT}}
    assert recorded(signer.calls)["cost_cents"] == worst_case_cents()


def test_what_is_not_a_timeout_still_passes_through(signer) -> None:
    """The name check must not swallow everything: a bad status is still the model's error to describe."""
    use(FakeModel(anthropic.InternalServerError("boom", response=httpx2.Response(500, request=httpx2.Request("POST", MODEL_BASE_URL)), body=None)))
    assert TestClient(app).post("/photo/chart", json=photo(), headers=bearer(signer())).status_code == 502


def test_a_model_that_refused_the_request_is_not_charged_for(signer) -> None:
    """A bad status or an unreachable model is not an answer, so there is nothing to pay for and nothing to record."""
    for error in (
        anthropic.InternalServerError("boom", response=httpx2.Response(500, request=httpx2.Request("POST", MODEL_BASE_URL)), body=None),
        anthropic.APIConnectionError(message="boom", request=httpx2.Request("POST", MODEL_BASE_URL)),
    ):
        use(FakeModel(error))
        assert TestClient(app).post("/photo/chart", json=photo(), headers=bearer(signer())).status_code == 502
    assert [q for q in signer.calls.requests if q.method == "POST"] == []


def test_a_reply_the_reader_could_not_finish_with_is_a_refusal_that_still_counts(signer, monkeypatch: pytest.MonkeyPatch) -> None:
    """Whatever goes wrong after the model has answered, the account is still billed for the answer."""
    use(FakeModel(answer(teacher_read())))

    def explode(_text: str):
        raise RuntimeError("something the reader did not expect")

    monkeypatch.setattr("barline_api.photo.reader.reading_from", explode)
    r = TestClient(app).post("/photo/chart", json=photo(), headers=bearer(signer()))
    assert r.status_code == 422 and r.json()["detail"]["message"] == REFUSAL_NOT_FINISHED
    row = recorded(signer.calls)
    assert row == {"user_id": USER_A, "cost_cents": 4}


def test_without_the_table_the_sheet_is_refused_rather_than_read(signer) -> None:
    """The answer a project that has not had migration 0006 applied gives, which accounts-setup.md promises is this."""
    model = FakeModel(answer(teacher_read()))
    use(model)
    signer.calls.fails_with = 404
    r = TestClient(app).post("/photo/chart", json=photo(), headers=bearer(signer()))
    assert r.status_code == 502 and r.json() == {"detail": {"message": TALLY_UNREACHABLE}}
    assert model.requests == []


def test_without_a_database_at_all_photo_import_says_it_is_not_set_up(signer, monkeypatch: pytest.MonkeyPatch) -> None:
    """The dependency's own 503, which every other test hides by overriding it."""
    app.dependency_overrides.pop(get_tally, None)
    monkeypatch.delenv("SUPABASE_SERVICE_ROLE_KEY", raising=False)
    use(FakeModel(answer(teacher_read())))
    r = TestClient(app).post("/photo/chart", json=photo(), headers=bearer(signer()))
    assert r.status_code == 503 and r.json() == {"detail": {"message": "Photo import is not set up on this build."}}


# ---- The bounds on the call itself ------------------------------------------------------------------


def test_the_ceiling_holds_the_longest_sheet_the_reader_accepts_and_leaves_room_to_think() -> None:
    """The bug this catches: 3000 tokens looked generous and a full busy sheet did not fit in it.

    This model thinks by default and spends that thinking from the same
    ceiling as the answer, so the grid fitting exactly is not enough. A
    sheet cut off mid-grid is refused after it has been paid for.
    """
    busy = {
        "label": "Section A",
        "resolution": "1/16",
        "rows": {"hihat": "x" * 16, "snare": "..x..x.x..x..x..", "kick": "x.....x...x.....", "crash": "x" + "." * 15},
        "marks": [{"row": "snare", "slot": slot, "mark": "ghost"} for slot in (2, 7, 10)],
        "confident": True,
        "repeatStart": False,
        "repeatEnd": None,
    }
    longest = {"sheet": "drum_set", "title": "T" * MAX_TITLE, "bpm": 120, "meter": {"num": 4, "den": 4},
               "twoVoices": False, "bars": [busy] * MAX_BARS, "cannotDraw": []}
    # Four characters to a token is the usual rule of thumb and near enough for a ceiling.
    grid_tokens = len(json.dumps(longest, separators=(",", ":"))) // 4
    assert grid_tokens < MAX_OUTPUT_TOKENS, "the longest sheet does not fit in the ceiling at all"
    assert grid_tokens < MAX_OUTPUT_TOKENS // 2, "the longest sheet leaves too little of the ceiling for thinking"


def test_the_effort_is_one_the_model_takes() -> None:
    assert DEFAULT_EFFORT in EFFORT_LEVELS


def test_the_worst_case_cost_is_under_the_default_cap() -> None:
    """A change to the output ceiling or the prices that could reach the cap fails here, not on the bill."""
    assert worst_case_cents() <= DEFAULT_PHOTO_MAX_COST_CENTS
    assert cost_cents(0, 0) == 0 and cost_cents(1, 1) == 1 and cost_cents(1_000_000, 0) == 500


def test_the_client_retries_nothing_and_takes_the_key_and_the_address_explicitly() -> None:
    options = client_options(MODEL_KEY)
    assert options["api_key"] == MODEL_KEY and options["base_url"] == MODEL_BASE_URL and options["max_retries"] == 0
    timeout = options["timeout"]
    # Per phase, not a total. Read is the wait for the whole answer on a call that does not stream, so it takes
    # most of the budget.
    # Per phase. The call is streamed, so the read phase is the longest silence between chunks rather than
    # the wait for the whole answer; what bounds the generation is STREAM_SECONDS. The silence is generous
    # because the longest one is the model thinking before it writes, which is what effort buys: twenty
    # seconds was shorter than that and killed a sheet before its first token.
    assert (timeout.pool, timeout.connect, timeout.write, timeout.read) == (3.0, 3.0, 5.0, 60.0)
    # The deadline the reader carves its budget out of is the deployment's, read from the file rather than
    # typed here, so the two cannot drift: raising one without the other fails this.
    deadline = json.loads((Path(__file__).resolve().parents[1] / "vercel.json").read_text())["functions"]["api/index.py"]["maxDuration"]
    assert FUNCTION_SECONDS == deadline
    # Everything one request needs, inside that: getting the photo there, the whole generation, and the
    # tally either side of it. What is not in the sum is the key-set fetch on a cold start (auth.py, 5
    # seconds); see the budget section of docs/photo-import-design.md.
    assert (
        timeout.pool + timeout.connect + timeout.write + STREAM_SECONDS + 2 * PhotoTally_TIMEOUT <= deadline
    )
    # The silence allowed between chunks has to be shorter than the generation it sits inside.
    assert timeout.read < STREAM_SECONDS
    # The SDK takes these as they are.
    anthropic.Anthropic(**options)


def _objects(node: Any):
    if isinstance(node, dict):
        if node.get("type") == "object":
            yield node
        for v in node.values():
            yield from _objects(v)
    elif isinstance(node, list):
        for v in node:
            yield from _objects(v)


def test_the_output_schema_is_the_sdks_transform_with_every_object_closed_and_no_open_keys() -> None:
    """The strict output mode takes no open-key object, so a row map is a closed model with one field per row. The SDK's transform keeps the definitions under $defs."""
    assert OUTPUT_SCHEMA == anthropic.transform_schema(SheetRead)
    for obj in _objects(OUTPUT_SCHEMA):
        assert obj.get("additionalProperties") is False and "properties" in obj, obj
    defs = OUTPUT_SCHEMA["$defs"]
    assert set(defs["Rows"]["properties"]) == {"crash", "hihat", "ride", "tom1", "snare", "floor", "kick", "hhfoot"}
    assert defs["BarRead"]["properties"]["rows"] == {"$ref": "#/$defs/Rows"}
    assert defs["CannotDrawItem"]["properties"]["kind"]["enum"][0] == "roll"
    assert defs["MarkAt"]["properties"]["row"]["enum"] == list(STAFF_POSITIONS)
    # The bounds the schema cannot carry, Pydantic enforces on the way back.
    too_many = teacher_read(bars=[teacher_read()["bars"][0]] * 33)
    with pytest.raises(Refused, match=REFUSAL_NOT_FINISHED):
        reading_from(json.dumps(too_many))


def test_the_schema_row_and_mark_lists_are_the_ones_the_editor_has() -> None:
    """Four copies of the row list exist (the grid module, the staff table, the schema enum and the row model) and one of the mark list; they are held together here."""
    assert get_args(Row) == EDITOR_ROWS == tuple(STAFF_POSITIONS)
    assert tuple(Rows.model_fields) == EDITOR_ROWS
    assert get_args(Mark) == KEPT_MARKS + HANDS


def test_the_prompt_teaches_the_staff_key_the_engraver_draws() -> None:
    """The positions the prompt describes are the engraver's own, read from its key table, so the two cannot drift."""
    rhythm = (Path(__file__).resolve().parents[3] / "packages" / "engrave" / "src" / "rhythm.ts").read_text()
    for row, position in STAFF_POSITIONS.items():
        m = re.search(rf"^\s+{row}:\s*\{{.*?staffPosition:\s*(-?[\d.]+)", rhythm, re.MULTILINE)
        assert m, row
        assert Fraction(m.group(1)) == position, row
    key = SYSTEM_PROMPT[SYSTEM_PROMPT.index("counting lines and spaces from the top") :]
    for row, words in {
        "crash": "the ledger line above the staff", "hihat": "the space above the top line", "ride": "the top line", "tom1": "the top space",
        "snare": "the second space from the top", "floor": "the third space from the top", "kick": "the bottom space", "hhfoot": "below the staff",
    }.items():
        assert f"{row} is {words}" in key, row


def test_the_prompt_and_the_schema_fit_the_token_allowance_the_cost_bound_rests_on() -> None:
    # About three characters a token is the cautious rate for prose and JSON alike.
    assert len(SYSTEM_PROMPT) + len(json.dumps(OUTPUT_SCHEMA)) <= PROMPT_TOKENS * 3


def test_read_sheet_passes_the_photo_as_given_and_charges_what_the_reply_says() -> None:
    model = FakeModel(answer(teacher_read(), 2000, 500))
    reading = read_sheet(b64(png()), "image/png", model, DEFAULT_PHOTO_MAX_COST_CENTS)
    assert reading.cost_cents == cost_cents(2000, 500) and reading.input_tokens == 2000 and reading.output_tokens == 500
    assert model.requests == [request_for(b64(png()), "image/png")]
