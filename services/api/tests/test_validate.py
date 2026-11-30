import json
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from barline_api.chart.validate import KEY, schema_validator, semantic_issues, validate
from barline_api.main import app

FIXTURES = Path(__file__).resolve().parents[3] / "packages" / "chart-schema" / "fixtures"


def load(name: str) -> dict:
    return json.loads((FIXTURES / name).read_text())


ALL_FIXTURES = sorted(p.relative_to(FIXTURES).as_posix() for p in FIXTURES.rglob("*.chart.json"))


def test_reference_fixtures_are_present() -> None:
    assert {"teacher-beats.chart.json", "example-ghost-groove.chart.json"} <= set(ALL_FIXTURES)


@pytest.mark.parametrize("name", ALL_FIXTURES)
def test_fixtures_are_valid(name: str) -> None:
    assert validate(load(name)) == []


def test_schema_rejects_unknown_field() -> None:
    doc = load("teacher-beats.chart.json")
    doc["bogus"] = 1
    assert validate(doc)[0].rule == 0


def test_tempo_unit_and_dots_follow_the_schema() -> None:
    """A tempo is bpm in its unit with dots, like an event's dur and dots; the schema bounds the shape and no semantic rule is needed."""
    doc = load("teacher-beats.chart.json")
    doc["tempo"] = {"bpm": 64, "unit": "1/4", "dots": 1}
    assert validate(doc) == []
    doc["tempo"] = {"bpm": 64, "unit": "1/4", "dots": 3}
    assert validate(doc)[0].rule == 0
    doc["tempo"] = {"bpm": 64, "unit": "3/8"}
    assert validate(doc)[0].rule == 0
    doc["tempo"] = {"bpm": 64, "unit": "1/4", "dots": 1}
    doc["bars"][1]["tempo"] = {"bpm": 72, "dots": 1}
    assert validate(doc) == []


def test_compound_meter_catalogue_charts_are_written_with_a_dotted_quarter() -> None:
    for name in ALL_FIXTURES:
        doc = load(name)
        ts = doc.get("timeSignature", {"num": 4, "den": 4})
        if ts["den"] == 8 and ts["num"] % 3 == 0:
            assert doc["tempo"] == {"bpm": doc["tempo"]["bpm"], "unit": "1/4", "dots": 1}, name


def test_short_voice_is_rule_1() -> None:
    doc = load("teacher-beats.chart.json")
    doc["bars"][0]["voices"][0]["events"].pop()
    assert 1 in {i.rule for i in validate(doc)}


def test_bad_tuplet_is_rule_2() -> None:
    doc = load("example-ghost-groove.chart.json")
    tup = next(i for i in doc["bars"][2]["voices"][0]["events"] if "tuplet" in i)
    tup["events"].pop()
    rules = {i.rule for i in validate(doc)}
    assert 2 in rules


def test_same_drum_twice_in_one_event_is_rule_3() -> None:
    doc = load("teacher-beats.chart.json")
    doc["bars"][0]["voices"][0]["events"][0]["notes"] = [{"drum": "snare"}, {"drum": "snare"}]
    assert 3 in {i.rule for i in validate(doc)}


def test_articulation_on_wrong_instrument_is_rule_4() -> None:
    doc = load("teacher-beats.chart.json")
    doc["bars"][0]["voices"][0]["events"][0]["notes"] = [{"drum": "snare", "art": ["open"]}]
    assert 4 in {i.rule for i in validate(doc)}


def test_ending_out_of_sequence_is_rule_5() -> None:
    doc = load("example-ghost-groove.chart.json")
    doc["bars"][1]["ending"] = 2
    assert 5 in {i.rule for i in validate(doc)}


def test_repeat_end_without_start_is_rule_6_except_on_first_bar() -> None:
    doc = load("teacher-beats.chart.json")
    doc["bars"][3]["repeatEnd"] = 2
    assert 6 in {i.rule for i in validate(doc)}
    doc = load("teacher-beats.chart.json")
    doc["bars"][0]["repeatEnd"] = 2
    assert 6 not in {i.rule for i in validate(doc)}


def test_unknown_drum_must_be_in_kit_rule_7() -> None:
    doc = load("teacher-beats.chart.json")
    doc["bars"][0]["voices"][0]["events"][0]["notes"] = [{"drum": "cajon"}]
    assert 7 in {i.rule for i in validate(doc)}
    doc["kit"] = {"cajon": {"label": "Cajon", "staffPosition": 2.5}}
    assert 7 not in {i.rule for i in validate(doc)}


def test_chart_size_is_rule_9() -> None:
    doc = load("teacher-beats.chart.json")
    bar = doc["bars"][0]
    doc["bars"] = [bar] * 200
    assert 9 not in {i.rule for i in validate(doc)}
    doc["bars"] = [bar] * 201
    # The schema refuses first, with the same bound; the semantic rule agrees when asked on its own.
    assert validate(doc)
    assert [i.rule for i in semantic_issues(doc)] == [9]
    doc = load("teacher-beats.chart.json")
    doc["notes"] = "x" * 2001
    assert validate(doc)
    assert [i.rule for i in semantic_issues(doc)] == [9]
    doc = load("teacher-beats.chart.json")
    doc["bars"][0]["voices"][0]["events"] = [{"dur": "1/64", "notes": [{"drum": "snare"}]}] * 64
    assert 9 not in {i.rule for i in validate(doc)}
    doc["bars"][0]["voices"][0]["events"] = [
        {"tuplet": {"actual": 65, "normal": 64, "base": "1/64"}, "events": [{"dur": "1/64", "notes": [{"drum": "snare"}]}] * 65}
    ]
    assert 9 in {i.rule for i in semantic_issues(doc)}


def test_published_import_is_rule_8() -> None:
    doc = load("teacher-beats.chart.json")
    doc["rights"] = {"source": "imported", "status": "published"}
    assert 8 in {i.rule for i in validate(doc)}


def test_key_matches_schema_drum_enum() -> None:
    assert KEY == set(schema_validator().schema["$defs"]["drum"]["enum"])


def test_endpoint() -> None:
    client = TestClient(app)
    r = client.post("/charts/validate", json=load("teacher-beats.chart.json"))
    assert r.status_code == 200 and r.json()["valid"] is True


def test_endpoint_reports_issues() -> None:
    doc = load("teacher-beats.chart.json")
    doc["bars"][0]["voices"][0]["events"].pop()
    r = TestClient(app).post("/charts/validate", json=doc)
    body = r.json()
    assert r.status_code == 200 and body["valid"] is False
    assert body["issues"][0] == {"rule": 1, "message": body["issues"][0]["message"], "bar": 0, "voice": 0}
