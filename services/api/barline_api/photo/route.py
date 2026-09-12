"""The photo endpoints (M3-121.2): one probe and one reading, behind the allow list.

`GET /photo/access` says whether the signed-in account may read a sheet, so
the phone shows the control to that account and nobody else. `POST
/photo/chart` takes one photo and answers the grid the editor builds the
chart from, the bars the reader was unsure of, and what the call cost; or
one plain sentence saying why not.

The owner is the verified token's user and nothing in the body. The photo is
in the request and the model call and nowhere else: not on disk, not in a
row, not in a log line. A failing call is logged by status and byte count.
Both routes stay off the OpenAPI listing, so the feature is not described to
anyone who is not on the list.
"""

from __future__ import annotations

import logging
from typing import Annotated, Any

import anthropic
from fastapi import APIRouter, Depends, HTTPException, Request, status
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field

from barline_api.auth import PhotoUser
from barline_api.limits import PHOTO_MAX_BODY_BYTES, PHOTO_PATH, RateWindow
from barline_api.photo.reader import MEDIA_TYPES, REFUSAL_NOT_A_PHOTO, ModelCall, Refused, read_sheet, sdk_call
from barline_api.settings import settings

log = logging.getLogger("barline_api.photo")

router = APIRouter(prefix="/photo", tags=["photo"], include_in_schema=False)

#: Readings one account may ask for in the window before it is told to wait. A leaked token spends money per call;
#: this is the brake until the daily tally (migration 0006) lands, and it is per copy of the function.
RATE_LIMIT = 10
RATE_WINDOW_SECONDS = 600
rate = RateWindow(RATE_LIMIT, RATE_WINDOW_SECONDS)

MODEL_FAILED = "The reader could not be reached. Try again in a minute."
MODEL_TIMED_OUT = "The reader took too long on that sheet. Try again with a clearer photo."
TOO_MANY = "That is a lot of sheets in a short time. Try again in a few minutes."


class PhotoBody(BaseModel):
    """One photo as base64 with its type. The size cap on the field is the route's own body ceiling, so a body the middleware let through is never re-echoed by the parser."""

    model_config = ConfigDict(extra="forbid")

    image: str = Field(min_length=1, max_length=PHOTO_MAX_BODY_BYTES)
    mediaType: str = Field(max_length=16)


class Access(BaseModel):
    ok: bool = True


class PhotoReading(BaseModel):
    grid: dict[str, Any]
    title: str | None
    bpm: int | None
    uncertainBars: list[int]
    costCents: int


def require_photo_key() -> str:
    """The model key, or 503: a listed user while the key is unset is told the feature is not set up. An unlisted user never gets this far."""
    key = settings().photo_model_key
    if not key:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, {"message": "Photo import is not set up on this build."})
    return key


PhotoKey = Annotated[str, Depends(require_photo_key)]


def get_model_call(key: PhotoKey) -> ModelCall:
    """The model call for this request: one client per call, which is what a serverless function is anyway."""
    return sdk_call(key)


Call = Annotated[ModelCall, Depends(get_model_call)]


def _refused(message: str) -> HTTPException:
    return HTTPException(422, {"message": message})


async def photo_validation_error(request: Request, exc: RequestValidationError) -> JSONResponse:
    """A body the photo route cannot parse is answered with the one sentence and nothing of the body, since FastAPI's own reply would echo the photo back."""
    return JSONResponse(status_code=422, content={"detail": {"message": REFUSAL_NOT_A_PHOTO}})


def is_photo_path(request: Request) -> bool:
    return request.url.path.rstrip("/") == PHOTO_PATH


@router.get("/access", response_model=Access)
def photo_access(_user: PhotoUser, _key: PhotoKey) -> Access:
    """200 for an account on the list while the feature is set up. Everyone else gets the answer an unknown route gets, from the dependency."""
    return Access()


@router.post("/chart", response_model=PhotoReading)
def read_photo(body: PhotoBody, user_id: PhotoUser, call: Call) -> PhotoReading:
    """One photo to one grid, or one sentence. The user is the token's; the body carries no owner."""
    if body.mediaType not in MEDIA_TYPES:
        raise _refused(REFUSAL_NOT_A_PHOTO)
    # A slot in the window is spent on every attempt, a photo that fails to decode included: the window is about how often an account asks.
    if not rate.allow(user_id):
        raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, {"message": TOO_MANY})
    try:
        reading = read_sheet(body.image, body.mediaType, call, settings().photo_max_cost_cents)
    except Refused as e:
        raise _refused(e.message) from None
    except anthropic.APITimeoutError:
        log.warning("photo: the model timed out (%d bytes)", len(body.image))
        raise HTTPException(status.HTTP_504_GATEWAY_TIMEOUT, {"message": MODEL_TIMED_OUT}) from None
    except anthropic.APIStatusError as e:
        log.warning("photo: the model answered %s (%d bytes)", e.status_code, len(body.image))
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, {"message": MODEL_FAILED}) from None
    except anthropic.APIConnectionError:
        log.warning("photo: the model could not be reached (%d bytes)", len(body.image))
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, {"message": MODEL_FAILED}) from None
    return PhotoReading(grid=reading.grid, title=reading.title, bpm=reading.bpm, uncertainBars=reading.uncertain_bars, costCents=reading.cost_cents)
