"""The Bar Line API.

Run locally with `uv run uvicorn barline_api.main:app --reload`. With no
environment set the health and validation endpoints work and the chart
endpoints answer 503; to exercise those, set SUPABASE_URL and
SUPABASE_SERVICE_ROLE_KEY (see settings.py) in the shell or in
services/api/.env.local, never in a committed file. On Vercel the same app is
served through api/index.py; see docs/accounts-setup.md.
"""

from __future__ import annotations

import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from dataclasses import asdict
from typing import Any

from fastapi import FastAPI, Request
from fastapi.exception_handlers import request_validation_exception_handler
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware

from barline_api.account import router as account_router
from barline_api.auth import MaybeCurrentUser
from barline_api.chart.validate import schema_path, schema_validator, validate
from barline_api.charts import router as charts_router
from barline_api.feedback import router as feedback_router
from barline_api.limits import BodySizeLimitMiddleware, cap_issues
from barline_api.photo.route import is_photo_path, photo_validation_error
from barline_api.photo.route import router as photo_router
from barline_api.settings import describe, settings

log = logging.getLogger("barline_api")


def check_schema() -> None:
    """Load the chart schema now so a misconfigured deployment fails at startup, not on the first request."""
    schema_validator()


@asynccontextmanager
async def lifespan(_: FastAPI) -> AsyncIterator[None]:
    check_schema()
    # What is configured, by name only. The values, the service role key above all, are never logged.
    if not log.handlers and not logging.getLogger().handlers:
        log.addHandler(logging.StreamHandler())
        log.setLevel(logging.INFO)
    log.info("barline api: %s", describe(settings()))
    yield


app = FastAPI(title="Bar Line API", version="0.2.0", lifespan=lifespan)

# Only the app's own origin may call the API from a browser. Local development
# adds the Vite origin through BARLINE_ALLOWED_ORIGINS.
app.add_middleware(
    CORSMiddleware,
    allow_origins=list(settings().allowed_origins),
    allow_methods=["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type"],
    max_age=600,
)

# Outside the CORS middleware, so an oversized body is refused before anything
# else looks at it. Added last, which puts it first in the chain.
app.add_middleware(BodySizeLimitMiddleware)

app.include_router(account_router)
app.include_router(charts_router)
app.include_router(feedback_router)
app.include_router(photo_router)


@app.exception_handler(RequestValidationError)
async def validation_error(request: Request, exc: RequestValidationError) -> Any:
    """FastAPI's reply names the field and echoes the input, which is right for a chart and wrong for a photo: that route gets one sentence and no echo."""
    if is_photo_path(request):
        return await photo_validation_error(request, exc)
    return await request_validation_exception_handler(request, exc)


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok", "schema": str(schema_path())}


@app.post("/charts/validate")
def validate_chart(doc: dict[str, Any], _user: MaybeCurrentUser) -> dict[str, Any]:
    """Validate a chart document against the schema and the semantic rules. Returns issues, empty when valid. A token where the API has a project.

    The reply is the same either way; the user id is not read, and nothing is
    stored. The token is asked for so that a deployed API is not parsing and
    checking documents for anyone who sends them (M3-112), which is the only
    endpoint here that would. An API run with no environment set has no
    project to check a token against, so it asks for none and the tour and the
    contributing steps run as they read.

    Both halves of the cost are bounded whoever is asking: the body by the size
    middleware before this runs, the reply by `cap_issues`. `omitted` says how
    many issues were left out rather than letting a short list read as a nearly
    valid chart.
    """
    issues = validate(doc)
    shown, omitted = cap_issues(issues)
    return {"valid": not issues, "issues": [asdict(i) for i in shown], "omitted": omitted}
