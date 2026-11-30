#!/usr/bin/env python3
"""Fail if the app's version has no heading in `CHANGELOG.md`.

    python3 scripts/release_heading.py    check, as CI does

The release workflow tags main with the version in `apps/web/package.json` and
takes the release notes from the changelog section whose heading starts
"## <version>," with the version written in full, 1.2.0 and not 1.2. A heading
written short was only found when the workflow ran on main and failed, after
the merge, when the fix could no longer trigger it. This runs on the release
pull request instead, so the heading is checked before the merge.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PACKAGE = ROOT / "apps" / "web" / "package.json"
CHANGELOG = ROOT / "CHANGELOG.md"


def main() -> int:
    version = json.loads(PACKAGE.read_text())["version"]
    heading = f"## {version},"
    lines = CHANGELOG.read_text().splitlines()
    if any(line.startswith(heading) for line in lines):
        return 0
    short = ".".join(version.split(".")[:2])
    hint = ""
    if any(line.startswith(f"## {short},") for line in lines):
        hint = f' The heading "## {short}," is written short: the workflow matches the full version.'
    print(
        f'CHANGELOG.md has no heading for {version} (expected a line starting "{heading}").{hint}',
        file=sys.stderr,
    )
    return 1


if __name__ == "__main__":
    sys.exit(main())
