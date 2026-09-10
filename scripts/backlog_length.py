#!/usr/bin/env python3
"""Fail if an open backlog item is too long to read.

    python3 scripts/backlog_length.py

One person reads `docs/backlog.md`. A reviewer counted 33 open items written
like essays and said the plain thing: the one human on the team stops reading
the plan. So an open item is capped, and the reasoning that used to live inside
it lives in `docs/briefs/<id>.md` with the line pointing at it.

The cap is on open items only. A done item is archive: it recorded what was
decided and why, on the day, and rewriting history to fit a rule set later
would lose more than it tidies.
"""

from __future__ import annotations

import re
import sys
from pathlib import Path

BACKLOG = Path(__file__).resolve().parents[1] / "docs" / "backlog.md"

MAX_CHARS = 400
"""About three lines on a screen: id, title, status, one sentence, owner."""

OPEN_ITEM = re.compile(r"^- \[ \] (?P<id>[A-Z]\d+-[\w.]+)\b")


def too_long(text: str) -> list[tuple[int, str, int]]:
    out = []
    for n, line in enumerate(text.split("\n"), start=1):
        m = OPEN_ITEM.match(line)
        if m and len(line) > MAX_CHARS:
            out.append((n, m.group("id"), len(line)))
    return out


def main() -> int:
    over = too_long(BACKLOG.read_text())
    if not over:
        return 0
    print(f"{BACKLOG.name}: {len(over)} open items over {MAX_CHARS} characters.\n")
    for n, item, size in over:
        print(f"  line {n}  {item}  {size} characters, {size - MAX_CHARS} over")
    print(
        "\nMove the reasoning to docs/briefs/<id>.md and leave the line saying what the item is,"
        "\nin one sentence, with a link to the brief. Done items are exempt: they are archive."
    )
    return 1


if __name__ == "__main__":
    sys.exit(main())
