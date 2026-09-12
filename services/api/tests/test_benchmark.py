"""The benchmark scorer (M3-7.2), run on the teacher's fixture with readings made by hand, since the sheets are not in the repo."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from barline_api.photo.benchmark import Score, score, table
from barline_api.photo.grid import onsets_of

FIXTURES = Path(__file__).resolve().parents[3] / "packages" / "chart-schema" / "fixtures"


def teacher() -> dict[str, Any]:
    return json.loads((FIXTURES / "teacher-beats.chart.json").read_text())


def reading_of(chart: dict[str, Any]) -> list[dict[str, Any]]:
    return [{"resolution": "1/8", "rows": rows, "marks": [], "confident": True} for rows in onsets_of(chart["bars"], 4, 4)]


def test_a_perfect_reading_scores_every_bar_and_every_steady_line() -> None:
    chart = teacher()
    assert score(reading_of(chart), [], chart) == Score(6, 6, 0, 0, 0, 12, 12)


def test_the_spike_table_scores_as_it_was_scored_by_hand() -> None:
    """Bar 5 read as 1, 2+, 3+ instead of every quarter; bars 4 to 6 flagged. Eleven of twelve steady lines is not the count, since the miss was on the kick."""
    chart = teacher()
    bars = reading_of(chart)
    bars[4]["rows"]["kick"] = "x..x.x.."
    s = score(bars, [3, 4, 5], chart)
    assert s == Score(6, 5, 1, 1, 3, 12, 12)


def test_a_missing_line_a_spare_line_and_a_wrong_steady_line_all_make_the_bar_wrong() -> None:
    chart = teacher()
    bars = reading_of(chart)
    del bars[0]["rows"]["kick"]
    bars[1]["rows"]["crash"] = "x......."
    bars[2]["rows"]["snare"] = "..x....x"
    s = score(bars, [0], chart)
    assert s == Score(6, 3, 3, 1, 1, 12, 11)


def test_a_bar_read_at_sixteenths_compares_with_a_bar_typed_at_eighths() -> None:
    chart = teacher()
    bars = reading_of(chart)
    bars[0] = {"resolution": "1/16", "rows": {d: "".join(c + "." for c in cells) for d, cells in bars[0]["rows"].items()}, "marks": [], "confident": True}
    assert score(bars, [], chart).bars_exact == 6
    bars[0]["rows"]["kick"] = "x.......x......."
    assert score(bars, [], chart).bars_exact == 6
    bars[0]["rows"]["kick"] = "x........x......"
    assert score(bars, [], chart).bars_exact == 5


def test_fewer_bars_than_the_sheet_count_as_wrong_and_flags_off_the_end_are_ignored() -> None:
    chart = teacher()
    s = score(reading_of(chart)[:4], [5, 40], chart)
    assert s.bars == 6 and s.bars_exact == 4 and s.wrong_bars == 2 and s.wrong_bars_flagged == 1 and s.flagged_bars == 1


def test_a_bar_the_reader_invented_past_the_sheets_last_is_a_wrong_bar() -> None:
    chart = teacher()
    bars = reading_of(chart) + [reading_of(chart)[0]]
    s = score(bars, [6], chart)
    assert s.bars == 7 and s.bars_exact == 6 and s.wrong_bars == 1 and s.wrong_bars_flagged == 1 and s.steady_lines == 12


def test_the_table_is_one_row_per_sheet_and_a_total_with_no_image_and_no_address() -> None:
    chart = teacher()
    out = table([("sheet-a", score(reading_of(chart), [], chart), 4, 12.4, 95), ("sheet-b", Score(6, 5, 1, 1, 2, 12, 12), 5, 9.6, None)])
    lines = out.splitlines()
    assert lines[0].startswith("| Sheet |") and len(lines) == 5
    assert lines[2] == "| sheet-a | 6 | 6 | 0 | 0 | 0 | 12 of 12 | 4 | 12 | 95 |"
    assert lines[3] == "| sheet-b | 6 | 5 | 1 | 1 | 2 | 12 of 12 | 5 | 10 |  |"
    assert lines[4].startswith("| All | 12 | 11 | 1 | 1 | 2 | 24 of 24 | 9 | 22 |")
    assert "@" not in out and "base64" not in out
