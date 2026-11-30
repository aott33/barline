"""Vercel entry point. Vercel builds every file under api/ as a function; this
one serves the whole FastAPI app, and vercel.json rewrites every path to it.
The root directory of the Vercel project is services/api, so the package sits
one level up from here."""

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from barline_api.main import app

__all__ = ["app"]
