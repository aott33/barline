from __future__ import annotations

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from dataclasses import asdict
from typing import Any

from fastapi import FastAPI

from barline_api.chart.validate import schema_path, schema_validator, validate


def check_schema() -> None:
    """Load the chart schema now so a misconfigured deployment fails at startup, not on the first request."""
    schema_validator()


@asynccontextmanager
async def lifespan(_: FastAPI) -> AsyncIterator[None]:
    check_schema()
    yield


app = FastAPI(title="Barline API", version="0.1.0", lifespan=lifespan)


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok", "schema": str(schema_path())}


@app.post("/charts/validate")
def validate_chart(doc: dict[str, Any]) -> dict[str, Any]:
    """Validate a chart document against the schema and the semantic rules. Returns issues, empty when valid."""
    issues = validate(doc)
    return {"valid": not issues, "issues": [asdict(i) for i in issues]}
