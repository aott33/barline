from __future__ import annotations

from dataclasses import asdict
from typing import Any

from fastapi import FastAPI

from barline_api.chart.validate import validate

app = FastAPI(title="Barline API", version="0.1.0")


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


@app.post("/charts/validate")
def validate_chart(doc: dict[str, Any]) -> dict[str, Any]:
    """Validate a chart document against the schema and the semantic rules. Returns issues, empty when valid."""
    issues = validate(doc)
    return {"valid": not issues, "issues": [asdict(i) for i in issues]}
