"""Scoring a reading against the chart the owner typed (M3-7.2).

The go line in `docs/photo-import-spike.md` is measured by drum line per bar,
the way the spike table was scored by hand: a bar is exact when every drum
line the sheet has, and none it does not, comes back as the same slots. The
hi-hat and snare lines are counted on their own because on a beginner sheet
they barely move, and a reader that gets them wrong is guessing the whole bar.
Nothing here touches an image, a name or an address; the script that calls
this prints one table.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

from barline_api.photo.grid import onsets_of

#: The lines a beginner sheet keeps steady, scored on their own.
STEADY_LINES = ("hihat", "snare")


@dataclass(frozen=True)
class Score:
    bars: int
    bars_exact: int
    wrong_bars: int
    wrong_bars_flagged: int
    flagged_bars: int
    steady_lines: int
    steady_lines_exact: int


def _line(rows: dict[str, str], drum: str) -> str:
    """A drum's slots, with an absent line read as never struck, so a line the reader left out compares as silence rather than as missing."""
    line = rows.get(drum, "")
    return line if "x" in line else ""


def _same_line(read: dict[str, str], want: dict[str, str], drum: str) -> bool:
    a, b = _line(read, drum), _line(want, drum)
    if not a and not b:
        return True
    if not a or not b:
        return False
    if len(a) == 2 * len(b):
        return a == _at_sixteenths(b)
    if len(b) == 2 * len(a):
        return _at_sixteenths(a) == b
    return a == b


def _at_sixteenths(cells: str) -> str:
    """A line at eighths, read at sixteenths, so a bar the reader chose to read finer still compares."""
    return "".join(c + "." for c in cells)


def score(reading_bars: list[dict[str, Any]], uncertain: list[int], chart: dict[str, Any]) -> Score:
    """The reading's bars (the API's grid) against the typed chart, by drum line per bar."""
    ts = chart.get("timeSignature", {"num": 4, "den": 4})
    want = onsets_of(chart["bars"], ts["num"], ts["den"])
    read = [bar.get("rows", {}) for bar in reading_bars]
    # A bar the reader invented past the sheet's last is a wrong bar too, compared against silence.
    bars = max(len(want), len(read))
    exact = wrong_flagged = steady = steady_exact = 0
    flagged = {i for i in uncertain if 0 <= i < bars}
    for i in range(bars):
        want_rows = want[i] if i < len(want) else {}
        read_rows = read[i] if i < len(read) else {}
        drums = set(want_rows) | set(read_rows)
        if all(_same_line(read_rows, want_rows, d) for d in drums):
            exact += 1
        elif i in flagged:
            wrong_flagged += 1
        for d in STEADY_LINES:
            if d in want_rows:
                steady += 1
                steady_exact += _same_line(read_rows, want_rows, d)
    return Score(bars, exact, bars - exact, wrong_flagged, len(flagged), steady, steady_exact)


def table(rows: list[tuple[str, Score, int, float, int | None]]) -> str:
    """One markdown table: sheet, bars, bars exact, wrong bars, wrong bars flagged, bars flagged, steady lines exact, cost, seconds to read, typed seconds."""
    head = "| Sheet | Bars | Exact | Wrong | Wrong flagged | Flagged | Hat and snare lines exact | Cents | Read s | Typed s |"
    rule = "| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |"
    lines = [head, rule]
    for name, s, cents, seconds, typed in rows:
        lines.append(f"| {name} | {s.bars} | {s.bars_exact} | {s.wrong_bars} | {s.wrong_bars_flagged} | {s.flagged_bars} | {s.steady_lines_exact} of {s.steady_lines} | {cents} | {seconds:.0f} | {'' if typed is None else typed} |")
    total = Score(
        sum(s.bars for _, s, *_ in rows),
        sum(s.bars_exact for _, s, *_ in rows),
        sum(s.wrong_bars for _, s, *_ in rows),
        sum(s.wrong_bars_flagged for _, s, *_ in rows),
        sum(s.flagged_bars for _, s, *_ in rows),
        sum(s.steady_lines for _, s, *_ in rows),
        sum(s.steady_lines_exact for _, s, *_ in rows),
    )
    if rows:
        lines.append(f"| All | {total.bars} | {total.bars_exact} | {total.wrong_bars} | {total.wrong_bars_flagged} | {total.flagged_bars} | {total.steady_lines_exact} of {total.steady_lines} | {sum(c for _, _, c, *_ in rows)} | {sum(sec for _, _, _, sec, _ in rows):.0f} | |")
    return "\n".join(lines)
