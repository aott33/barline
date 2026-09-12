"""Photo import (M3-121): the gate, the bounds on every call, each refusal in the coach's words, and a photo that reaches no log and no reply."""

from __future__ import annotations

import base64
import json
import logging
import struct
import time
from pathlib import Path
from typing import Any

import anthropic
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
from barline_api.photo.grid import onsets_of
from barline_api.photo.reader import (
    MAX_IMAGE_SIDE,
    MAX_OUTPUT_TOKENS,
    MODEL,
    MODEL_BASE_URL,
    OUTPUT_SCHEMA,
    REFUSAL_COST,
    REFUSAL_DARK,
    REFUSAL_NOT_A_PHOTO,
    REFUSAL_NOT_A_SHEET,
    REFUSAL_NOT_FINISHED,
    REFUSAL_NOT_SURE,
    REFUSAL_TAB,
    REFUSAL_TOO_LARGE,
    ModelReply,
    Refused,
    client_options,
    cost_cents,
    image_dimensions,
    read_sheet,
    reading_from,
    request_for,
    worst_case_cents,
)
from barline_api.photo.route import get_model_call
from barline_api.settings import DEFAULT_PHOTO_MAX_COST_CENTS

FIXTURES = Path(__file__).resolve().parents[3] / "packages" / "chart-schema" / "fixtures"
PROJECT = "https://project.supabase.co"
ISSUER = f"{PROJECT}/auth/v1"
USER_A = "aaaaaaaa-0000-0000-0000-000000000001"
USER_B = "bbbbbbbb-0000-0000-0000-000000000002"
MODEL_KEY = "model-key-for-tests-only"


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


@pytest.fixture
def signer(monkeypatch: pytest.MonkeyPatch):
    private = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    entry = dict(RSAAlgorithm.to_jwk(private.public_key(), as_dict=True), kid="k1", alg="RS256", use="sig")
    monkeypatch.setattr(auth, "fetch_jwks", lambda url: {"keys": [entry]})
    auth.reset_jwks_caches()
    monkeypatch.setenv("SUPABASE_URL", PROJECT)
    monkeypatch.setenv("BARLINE_PHOTO_MODEL_KEY", MODEL_KEY)
    monkeypatch.setenv("BARLINE_PHOTO_ALLOWED_USERS", USER_A)
    monkeypatch.delenv("BARLINE_PHOTO_MAX_COST_CENTS", raising=False)
    monkeypatch.setattr(route, "rate", RateWindow(route.RATE_LIMIT, route.RATE_WINDOW_SECONDS))

    def token(sub: str = USER_A) -> str:
        now = int(time.time())
        claims = {"sub": sub, "iss": ISSUER, "aud": "authenticated", "iat": now, "exp": now + 3600}
        return jwt.encode(claims, private, algorithm="RS256", headers={"kid": "k1"})

    yield token
    auth.reset_jwks_caches()
    app.dependency_overrides.pop(get_model_call, None)


def use(model: FakeModel) -> None:
    app.dependency_overrides[get_model_call] = lambda: model


def bearer(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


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
    assert client.get("/photo/access", headers=bearer(signer())).status_code == 404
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
    assert request["output_config"] == {"format": {"type": "json_schema", "schema": OUTPUT_SCHEMA}}
    [image, text] = request["messages"][0]["content"]
    assert image["type"] == "image" and image["source"]["media_type"] == "image/jpeg" and image["source"]["data"] == b64(jpeg())
    assert text["type"] == "text"


def test_uncertain_bars_are_the_ones_the_model_doubted_and_the_ones_it_got_wrong(signer) -> None:
    data = teacher_read()
    data["bars"][1]["rows"]["kick"] = "x...xx.."  # right length
    data["bars"][2]["rows"]["kick"] = "xx..xx"  # wrong length: dropped, and the bar is marked
    data["bars"][3]["marks"] = [{"row": "snare", "slot": 0, "mark": "accent"}]  # not struck there: dropped, and the bar is marked
    data["bars"][0]["marks"] = [{"row": "hihat", "slot": 0, "mark": "open"}, {"row": "snare", "slot": 2, "mark": "R"}, {"row": "snare", "slot": 2, "mark": "accent"}]
    data["bars"][5]["rows"]["cowbell"] = "x.x.x.x."  # no such row: dropped, and the bar is marked
    use(FakeModel(answer(data)))
    r = TestClient(app).post("/photo/chart", json=photo(), headers=bearer(signer()))
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["uncertainBars"] == [2, 3, 5]
    bars = body["grid"]["bars"]
    assert "kick" not in bars[2]["rows"] and bars[3]["marks"] == [] and "cowbell" not in bars[5]["rows"]
    assert bars[0]["marks"] == [{"row": "hihat", "slot": 0, "mark": "open"}, {"row": "snare", "slot": 2, "mark": "R"}, {"row": "snare", "slot": 2, "mark": "accent"}]


def test_a_mark_that_cannot_sit_on_its_row_is_dropped() -> None:
    data = teacher_read()
    data["bars"][0]["marks"] = [{"row": "snare", "slot": 2, "mark": "open"}, {"row": "hihat", "slot": 0, "mark": "ghost"}, {"row": "kick", "slot": 0, "mark": "marcato"}]
    reading = reading_from(json.dumps(data))
    assert reading.grid["bars"][0]["marks"] == [] and reading.uncertain_bars == [0]


def test_the_go_line_refuses_a_sheet_the_reader_mostly_doubted() -> None:
    data = teacher_read()
    for bar in data["bars"][:3]:
        bar["confident"] = False
    assert reading_from(json.dumps(data)).uncertain_bars == [0, 1, 2]  # exactly half is enough
    data["bars"][3]["confident"] = False
    with pytest.raises(Refused, match=REFUSAL_NOT_SURE):
        reading_from(json.dumps(data))


def test_a_backward_repeat_with_no_forward_one_starts_on_bar_1() -> None:
    data = teacher_read()
    data["bars"][5]["repeatEnd"] = 4
    grid = reading_from(json.dumps(data)).grid
    assert grid["bars"][0]["repeatStart"] is True and grid["bars"][5]["repeatEnd"] == 4
    data["bars"][2]["repeatStart"] = True
    grid = reading_from(json.dumps(data)).grid
    assert "repeatStart" not in grid["bars"][0] and grid["bars"][2]["repeatStart"] is True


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


# ---- The bounds on the call itself ------------------------------------------------------------------


def test_the_worst_case_cost_is_under_the_default_cap() -> None:
    """A change to the output ceiling or the prices that could reach the cap fails here, not on the bill."""
    assert worst_case_cents() <= DEFAULT_PHOTO_MAX_COST_CENTS
    assert cost_cents(0, 0) == 0 and cost_cents(1, 1) == 1 and cost_cents(1_000_000, 0) == 500


def test_the_client_retries_nothing_and_takes_the_key_and_the_address_explicitly() -> None:
    options = client_options(MODEL_KEY)
    assert options["api_key"] == MODEL_KEY and options["base_url"] == MODEL_BASE_URL and options["max_retries"] == 0
    timeout = options["timeout"]
    assert timeout.connect == 5.0 and timeout.read == 40.0
    # The SDK takes these as they are.
    anthropic.Anthropic(**options)


def test_the_output_schema_is_closed_and_bounded_by_pydantic_on_the_way_back() -> None:
    assert OUTPUT_SCHEMA["type"] == "object" and OUTPUT_SCHEMA["additionalProperties"] is False
    assert set(OUTPUT_SCHEMA["required"]) == {"sheet", "title", "bpm", "meter", "twoVoices", "bars", "cannotDraw"}
    assert "$defs" not in OUTPUT_SCHEMA and "$ref" not in json.dumps(OUTPUT_SCHEMA)
    assert "maxItems" not in json.dumps(OUTPUT_SCHEMA)
    too_many = teacher_read(bars=[teacher_read()["bars"][0]] * 33)
    with pytest.raises(Refused, match=REFUSAL_NOT_FINISHED):
        reading_from(json.dumps(too_many))


def test_read_sheet_passes_the_photo_as_given_and_charges_what_the_reply_says() -> None:
    model = FakeModel(answer(teacher_read(), 2000, 500))
    reading = read_sheet(b64(png()), "image/png", model, DEFAULT_PHOTO_MAX_COST_CENTS)
    assert reading.cost_cents == cost_cents(2000, 500) and reading.input_tokens == 2000 and reading.output_tokens == 500
    assert model.requests == [request_for(b64(png()), "image/png")]
