"""The editor's grid, as the reader hands it over (M3-121).

The reader asks the model for what the spike showed it is good at: which slot
of a bar each drum is struck on. Durations are not asked for and not derived
here. The phone builds the chart from these cells with the editor's own
note-value rule (`apps/web/src/editor/grid.ts`, `chartFromGrid`), so a draft
is exactly what the editor would have written from the same taps, and that
rule keeps its one home. The API's part is to bound the grid: the rows the
editor has, the meters it writes, slots that fit the bar, marks that fit the
row.

The other direction, a chart's onsets as a grid, is here for the benchmark
(`scripts/photo_benchmark.py`), which scores a reading against the chart the
owner typed by drum line per bar. Exact rationals throughout.
"""

from __future__ import annotations

from fractions import Fraction
from typing import Any, Literal

Resolution = Literal["1/8", "1/16"]

#: The rows the editor offers, top to bottom in staff order. The hi-hat row shows the ride in a ride chart.
EDITOR_ROWS: tuple[str, ...] = ("crash", "hihat", "ride", "tom1", "snare", "floor", "kick", "hhfoot")
CYMBAL_ROWS = frozenset({"crash", "hihat", "ride", "hhfoot"})
FOOT_ROWS = frozenset({"kick", "hhfoot"})

#: The marks the editor keeps, and which rows each may sit on.
KEPT_MARKS: tuple[str, ...] = ("accent", "ghost", "flam", "crossStick", "open", "closed")
HANDS: tuple[str, ...] = ("R", "L")

#: Meters the editor writes.
ACCEPTED_METERS: tuple[tuple[int, int], ...] = ((4, 4), (3, 4), (2, 4), (6, 8), (12, 8))

SIXTEENTH = Fraction(1, 16)
EIGHTH = Fraction(1, 8)


def is_compound(num: int, den: int) -> bool:
    return den >= 8 and num % 3 == 0 and num > 3


def slot_length(resolution: Resolution) -> Fraction:
    return EIGHTH if resolution == "1/8" else SIXTEENTH


def slot_count(num: int, den: int, resolution: Resolution) -> int:
    """How many slots a bar of this meter holds at this resolution: 8 or 16 in 4/4, 6 or 12 in 3/4 and 6/8, 12 or 24 in 12/8."""
    return int(Fraction(num, den) / slot_length(resolution))


def mark_fits(row: str, mark: str) -> bool:
    """Whether a mark can mean anything on a row: open and closed belong to a cymbal, cross-stick to the snare, ghost and flam to a drum."""
    if mark in ("open", "closed"):
        return row in CYMBAL_ROWS
    if mark == "crossStick":
        return row == "snare"
    if mark in ("ghost", "flam"):
        return row not in CYMBAL_ROWS
    return mark == "accent"


def _written_len(event: dict[str, Any]) -> Fraction:
    base = Fraction(event["dur"])
    total, add = base, base
    for _ in range(event.get("dots", 0)):
        add /= 2
        total += add
    return total


def onsets_of(bars: list[dict[str, Any]], num: int, den: int) -> list[dict[str, str]]:
    """Each bar's struck slots per drum as a string of x and dots at the bar's own resolution, the way the reader answers. For the benchmark; tuplets are not expected."""
    out: list[dict[str, str]] = []
    for bar in bars:
        hits: list[tuple[str, Fraction]] = []
        resolution: Resolution = "1/8"
        for voice in bar["voices"]:
            pos = Fraction(0)
            for event in voice["events"]:
                if not event.get("rest"):
                    if (pos / SIXTEENTH).denominator != 1:
                        raise ValueError("a note finer than a sixteenth")
                    if (pos / EIGHTH).denominator != 1:
                        resolution = "1/16"
                    hits.extend((note["drum"], pos) for note in event.get("notes", []))
                pos += _written_len(event)
        unit = slot_length(resolution)
        slots = slot_count(num, den, resolution)
        rows: dict[str, list[str]] = {}
        for drum, pos in hits:
            rows.setdefault(drum, ["."] * slots)[int(pos / unit)] = "x"
        out.append({drum: "".join(cells) for drum, cells in rows.items()})
    return out
