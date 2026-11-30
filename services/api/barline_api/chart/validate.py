"""Chart validation: JSON Schema plus the semantic rules from docs/barline-chart-model.md.

The TypeScript engraver implements the same nine rules in packages/engrave/src/validate.ts.
Keep the two in step; the fixtures under packages/chart-schema/fixtures are the shared test set.
"""
from __future__ import annotations

import json
import os
from dataclasses import dataclass
from fractions import Fraction
from functools import lru_cache
from pathlib import Path
from typing import Any

from jsonschema import Draft202012Validator


# Where the schema lives in the monorepo checkout (five directories up from this
# file). A container copies the schema beside the service and points
# BARLINE_SCHEMA_PATH at it instead; there the walk stops at the filesystem root
# without raising, so importing the module stays safe outside the checkout.
def _repo_root() -> Path:
    here = Path(__file__).resolve()
    for _ in range(5):
        here = here.parent
    return here


DEFAULT_SCHEMA_PATH = _repo_root() / "packages" / "chart-schema" / "schema" / "barline-chart.schema.json"
SCHEMA_PATH_ENV = "BARLINE_SCHEMA_PATH"
# A deployment that ships only services/api (Vercel builds from that root
# directory) copies the schema here at build time with scripts/bundle_schema.py.
# The copy is ignored by git; a checkout never has one.
BUNDLED_SCHEMA_PATH = Path(__file__).resolve().parent.parent / "schema" / "barline-chart.schema.json"


def schema_path() -> Path:
    """The schema file to load: BARLINE_SCHEMA_PATH when set and not blank, else the copy bundled at build, else the monorepo location."""
    override = os.environ.get(SCHEMA_PATH_ENV, "").strip()
    if override:
        return Path(override).expanduser().resolve()
    if BUNDLED_SCHEMA_PATH.is_file():
        return BUNDLED_SCHEMA_PATH
    return DEFAULT_SCHEMA_PATH

CYMBALS = {"hihat", "hhfoot", "ride", "crash", "crash2", "china", "splash"}
DRUMS = {"snare", "tom1", "tom2", "tom3", "floor", "floor2", "kick", "kick2"}
KEY = CYMBALS | DRUMS | {"cowbell", "tambourine", "clap", "aux1", "aux2"}


@dataclass(frozen=True)
class Issue:
    rule: int
    message: str
    bar: int | None = None
    voice: int | None = None


@lru_cache(maxsize=1)
def schema_validator() -> Draft202012Validator:
    """The compiled schema, loaded once. Raises SchemaNotFound when the file is missing or unreadable."""
    path = schema_path()
    try:
        schema = json.loads(path.read_text())
    except (OSError, ValueError) as e:
        raise SchemaNotFound(
            f"Chart schema not found or unreadable at {path} ({e.__class__.__name__}: {e}). "
            f"Set {SCHEMA_PATH_ENV} to the path of barline-chart.schema.json."
        ) from e
    Draft202012Validator.check_schema(schema)
    return Draft202012Validator(schema)


class SchemaNotFound(RuntimeError):
    """The chart schema could not be loaded; the service cannot validate anything without it."""


def schema_issues(doc: dict[str, Any]) -> list[Issue]:
    return [Issue(0, f"{'/'.join(str(p) for p in e.path) or '$'}: {e.message}") for e in schema_validator().iter_errors(doc)]


def written_len(event: dict[str, Any]) -> Fraction:
    base = Fraction(event["dur"])
    total, add = base, base
    for _ in range(event.get("dots", 0)):
        add /= 2
        total += add
    return total


def item_len(item: dict[str, Any]) -> Fraction:
    if "tuplet" in item:
        t = item["tuplet"]
        return Fraction(t["base"]) * t["normal"]
    return written_len(item)


def bar_contexts(doc: dict[str, Any]) -> list[Fraction]:
    ts = doc.get("timeSignature", {"num": 4, "den": 4})
    out = []
    for bar in doc["bars"]:
        ts = bar.get("timeSignature", ts)
        out.append(Fraction(ts["num"], ts["den"]))
    return out


# Rule 9, the size of a chart: the engraver's cost per bar is worse than quadratic and a chart
# arrives by link and by file as well as from the editor. The schema carries the same numbers.
LIMITS = {"bars": 200, "events": 64, "title": 120, "subtitle": 200, "author": 120, "notes": 2000, "section": 40, "text": 40}


def semantic_issues(doc: dict[str, Any]) -> list[Issue]:
    issues: list[Issue] = []
    if len(doc["bars"]) > LIMITS["bars"]:
        return [Issue(9, f"{len(doc['bars'])} bars is more than {LIMITS['bars']}")]
    for field in ("title", "subtitle", "author", "notes"):
        value = doc.get(field)
        if isinstance(value, str) and len(value) > LIMITS[field]:
            issues.append(Issue(9, f"{field} is longer than {LIMITS[field]} characters"))
    lengths = bar_contexts(doc)
    kit = doc.get("kit", {})
    repeat_open = False
    expect_ending = 1
    for bi, bar in enumerate(doc["bars"]):
        for field in ("section", "text"):
            value = bar.get(field)
            if isinstance(value, str) and len(value) > LIMITS[field]:
                issues.append(Issue(9, f"{field} is longer than {LIMITS[field]} characters", bi))
        for vi, voice in enumerate(bar["voices"]):
            count = sum(len(i["events"]) if "tuplet" in i else 1 for i in voice["events"])
            if count > LIMITS["events"]:
                issues.append(Issue(9, f"{count} events in a voice is more than {LIMITS['events']}", bi, vi))
            got = sum((item_len(i) for i in voice["events"]), Fraction(0))
            if got != lengths[bi]:
                issues.append(Issue(1, f"voice sums to {got} but the bar is {lengths[bi]}", bi, vi))
            for item in voice["events"]:
                if "tuplet" in item:
                    t = item["tuplet"]
                    inner = sum((written_len(e) for e in item["events"]), Fraction(0))
                    want = Fraction(t["base"]) * t["actual"]
                    if inner != want:
                        issues.append(Issue(2, f"tuplet inner sum {inner} should be {want}", bi, vi))
                events = item["events"] if "tuplet" in item else [item]
                for e in events:
                    seen: set[str] = set()
                    for n in e.get("notes", []):
                        d = n["drum"]
                        if d in seen:
                            issues.append(Issue(3, f"{d} struck twice in one event", bi, vi))
                        seen.add(d)
                        art = set(n.get("art", []))
                        if art & {"open", "halfOpen", "closed", "bell", "edge", "choke"} and d not in CYMBALS:
                            issues.append(Issue(4, f"cymbal articulation on {d}", bi, vi))
                        if art & {"rimshot", "crossStick", "rim"} and d not in DRUMS:
                            issues.append(Issue(4, f"drum articulation on {d}", bi, vi))
                        if {"ghost", "accent"} <= art:
                            issues.append(Issue(4, "ghost and accent together", bi, vi))
                        if d not in KEY and d not in kit:
                            issues.append(Issue(7, f"drum {d} not in the key or kit", bi, vi))
        if bar.get("repeatStart"):
            repeat_open = True
            expect_ending = 1
        if bar.get("ending"):
            if bar["ending"] not in (expect_ending, expect_ending - 1):
                issues.append(Issue(5, f"ending {bar['ending']} out of sequence", bi))
            if bar["ending"] == expect_ending:
                expect_ending += 1
        if bar.get("repeatEnd"):
            if not repeat_open and bi != 0:
                issues.append(Issue(6, "repeatEnd without repeatStart", bi))
            repeat_open = False
    rights = doc.get("rights", {})
    if rights.get("status") == "published" and rights.get("source") == "imported":
        issues.append(Issue(8, "imported charts cannot be published"))
    return issues


def validate(doc: dict[str, Any]) -> list[Issue]:
    issues = schema_issues(doc)
    if issues:
        return issues
    return semantic_issues(doc)
