"""The grid the reader hands over (M3-121): slot counts by meter, which marks fit which row, and a chart's onsets for the benchmark."""

from __future__ import annotations

import json
from pathlib import Path

import pytest

from barline_api.photo.grid import mark_fits, onsets_of, slot_count

FIXTURES = Path(__file__).resolve().parents[3] / "packages" / "chart-schema" / "fixtures"


def test_slot_counts_follow_the_meter_and_the_resolution() -> None:
    assert slot_count(4, 4, "1/8") == 8 and slot_count(4, 4, "1/16") == 16
    assert slot_count(3, 4, "1/8") == 6 and slot_count(2, 4, "1/16") == 8
    assert slot_count(6, 8, "1/8") == 6 and slot_count(6, 8, "1/16") == 12
    assert slot_count(12, 8, "1/8") == 12 and slot_count(12, 8, "1/16") == 24


def test_marks_fit_the_rows_the_editor_lets_them_sit_on() -> None:
    assert mark_fits("hihat", "open") and mark_fits("ride", "closed") and not mark_fits("snare", "open")
    assert mark_fits("snare", "crossStick") and not mark_fits("floor", "crossStick")
    assert mark_fits("snare", "ghost") and mark_fits("kick", "flam") and not mark_fits("hihat", "ghost")
    assert mark_fits("crash", "accent") and mark_fits("kick", "accent")
    assert not mark_fits("snare", "marcato")


def test_the_teachers_sheet_reads_as_the_onsets_the_spike_table_lists() -> None:
    chart = json.loads((FIXTURES / "teacher-beats.chart.json").read_text())
    bars = onsets_of(chart["bars"], 4, 4)
    assert [b["kick"] for b in bars] == ["x...x...", "x...xx..", "xx..xx..", "x..xx...", "x.x.x.x.", "x..x.x.."]
    assert all(b["snare"] == "..x...x." for b in bars)
    assert all(b["hihat"] == "xxxxxxxx" for b in bars)


def test_a_sixteenth_bar_reads_at_sixteen_slots_and_an_empty_voice_has_no_row() -> None:
    bars = [
        {"voices": [{"stem": "up", "events": [{"dur": "1/8", "dots": 1, "notes": [{"drum": "kick"}]}, {"dur": "1/16", "notes": [{"drum": "kick"}]}, {"dur": "1/2", "dots": 1, "rest": True}]}]},
        {"voices": [{"stem": "up", "events": [{"dur": "1/1", "rest": True}]}]},
    ]
    assert onsets_of(bars, 4, 4) == [{"kick": "x..x............"}, {}]


def test_a_note_finer_than_a_sixteenth_is_refused_rather_than_placed() -> None:
    bars = [{"voices": [{"stem": "up", "events": [{"dur": "1/32", "notes": [{"drum": "snare"}]}, {"dur": "1/32", "notes": [{"drum": "snare"}]}, {"dur": "1/2", "dots": 1, "rest": True}, {"dur": "1/8", "dots": 1, "rest": True}]}]}]
    with pytest.raises(ValueError):
        onsets_of(bars, 4, 4)
