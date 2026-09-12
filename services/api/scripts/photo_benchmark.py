"""Score the photo reader on the teacher's sheets (M3-7.2).

    cd services/api
    export BARLINE_PHOTO_MODEL_KEY=...   # the key, in the shell, never in a file that is committed
    uv run python scripts/photo_benchmark.py ../../benchmarks

The folder holds pairs: `<name>.jpg` (or `.jpeg`, `.png`) and `<name>.chart.json`, the chart
the owner typed for that sheet in the editor and exported with Download my data (one chart
document per file). An optional `typed.json` maps a name to the seconds the typing took, which
is the baseline the go line is measured against. The folder lives outside the repo, or under
`benchmarks/`, which git ignores: the sheets are the teacher's and never go in.

Prints one table to paste into `docs/photo-import-spike.md`. No image, no name and no address
is printed; a refusal is printed as its sentence in the Exact column with zero bars right.
"""

from __future__ import annotations

import base64
import json
import os
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from barline_api.photo.benchmark import Score, score, table
from barline_api.photo.reader import Refused, read_sheet, sdk_call

IMAGES = {".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png"}


def main(folder: Path) -> int:
    key = os.environ.get("BARLINE_PHOTO_MODEL_KEY", "").strip()
    if not key:
        print("Set BARLINE_PHOTO_MODEL_KEY in the shell first.", file=sys.stderr)
        return 2
    typed: dict[str, int] = {}
    if (folder / "typed.json").is_file():
        typed = {k: int(v) for k, v in json.loads((folder / "typed.json").read_text()).items()}
    call = sdk_call(key)
    rows = []
    for image in sorted(p for p in folder.iterdir() if p.suffix.lower() in IMAGES):
        chart_path = folder / f"{image.stem}.chart.json"
        if not chart_path.is_file():
            print(f"{image.stem}: no {image.stem}.chart.json beside it, skipped", file=sys.stderr)
            continue
        chart = json.loads(chart_path.read_text())
        started = time.monotonic()
        try:
            reading = read_sheet(base64.b64encode(image.read_bytes()).decode(), IMAGES[image.suffix.lower()], call, max_cost_cents=100)
            seconds = time.monotonic() - started
            rows.append((image.stem, score(reading.grid["bars"], reading.uncertain_bars, chart), reading.cost_cents, seconds, typed.get(image.stem)))
        except Refused as e:
            seconds = time.monotonic() - started
            bars = len(chart["bars"])
            print(f"{image.stem}: refused, {e.message}", file=sys.stderr)
            rows.append((image.stem, Score(bars, 0, bars, 0, 0, 0, 0), 0, seconds, typed.get(image.stem)))
    print(table(rows))
    return 0


if __name__ == "__main__":
    if len(sys.argv) != 2:
        print(__doc__, file=sys.stderr)
        sys.exit(2)
    sys.exit(main(Path(sys.argv[1])))
