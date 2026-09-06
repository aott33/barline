"""Copies the chart schema into the package so a deployment that only ships
services/api (Vercel builds from that root directory) can find it.

The schema is the contract shared with the TypeScript side and lives in
packages/chart-schema; the copy under barline_api/schema is ignored by git
and made fresh on every build (vercel.json runs this as the build command).
validate.py looks for the copy when BARLINE_SCHEMA_PATH is unset and falls
back to the monorepo location, so a checkout needs no copy at all.

    python3 scripts/bundle_schema.py [source] [destination]
"""

from __future__ import annotations

import shutil
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
SERVICE = HERE.parent
SOURCE = SERVICE.parents[1] / "packages" / "chart-schema" / "schema" / "barline-chart.schema.json"
DESTINATION = SERVICE / "barline_api" / "schema" / "barline-chart.schema.json"


def bundle(source: Path = SOURCE, destination: Path = DESTINATION) -> Path:
    if not source.is_file():
        raise SystemExit(
            f"chart schema not found at {source}. On Vercel, turn on 'Include source files outside of the Root Directory' "
            "for the API project so the build can read packages/chart-schema."
        )
    destination.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(source, destination)
    return destination


if __name__ == "__main__":
    args = [Path(a) for a in sys.argv[1:3]]
    out = bundle(*args)
    print(f"schema bundled at {out}")
