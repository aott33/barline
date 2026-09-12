"""The photo endpoints (M3-121.2): one probe and one reading, behind the allow list.

`GET /photo/access` says whether the signed-in account may read a sheet, so
the phone shows the control to that account and nobody else. `POST
/photo/chart` takes one photo and answers the grid the editor builds the
chart from, the bars the reader was unsure of, and what the call cost; or
one plain sentence saying why not.

Every reading is counted against the account's day before it is made and
recorded after it is made (M3-121.6), so a list that grows cannot run up a
bill. A tally that cannot be read refuses the sheet: not knowing what has
been spent is not the same as nothing having been.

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
import httpx
from fastapi import APIRouter, Depends, HTTPException, Request, status
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field

from barline_api.auth import PhotoUser
from barline_api.limits import PHOTO_MAX_BODY_BYTES, PHOTO_PATH, RateWindow
from barline_api.photo.reader import MEDIA_TYPES, REFUSAL_NOT_A_PHOTO, ModelCall, Refused, read_sheet, sdk_call
from barline_api.photo.tally import PhotoTally
from barline_api.postgrest import StorageError
from barline_api.settings import settings

log = logging.getLogger("barline_api.photo")

router = APIRouter(prefix="/photo", tags=["photo"], include_in_schema=False)

#: Readings one account may ask for in the window before it is told to wait. This is the burst brake, held in
#: one copy of the function's memory: it costs no round trip and it forgets on a cold start. The daily caps in
#: the tally are the durable ones, and they are what a leaked token actually runs into.
RATE_LIMIT = 10
RATE_WINDOW_SECONDS = 600
rate = RateWindow(RATE_LIMIT, RATE_WINDOW_SECONDS)

ENOUGH_TODAY = "That is enough sheets for today. Try again tomorrow."
TALLY_UNREACHABLE = "Bar Line could not check today's readings just now. Try again in a minute."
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


def get_tally() -> PhotoTally:
    """The account's bill for this request. Without a database there is no count, and without a count nothing is spent."""
    s = settings()
    if not s.storage_configured or not s.rest_url or not s.service_role_key:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, {"message": "Photo import is not set up on this build."})
    return PhotoTally(s.rest_url, s.service_role_key)


Tally = Annotated[PhotoTally, Depends(get_tally)]


def _record(tally: PhotoTally, user_id: str, cost_cents: int | None) -> None:
    """Puts a paid reading on the account's bill.

    A row that will not write is logged and never raised. The model has
    already answered and been paid by the time this runs, so failing the
    request here would throw away a sheet the account has bought and still
    not save the money. `None` means the model was never called.
    """
    if cost_cents is None:
        return
    try:
        tally.record(user_id, cost_cents)
    except (StorageError, httpx.HTTPError):
        log.warning("photo: a reading could not be put on the tally")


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
def read_photo(body: PhotoBody, user_id: PhotoUser, call: Call, tally: Tally) -> PhotoReading:
    """One photo to one grid, or one sentence. The user is the token's; the body carries no owner."""
    # The tally is opened by the dependency, so every way out of here goes through the close below.
    try:
        if body.mediaType not in MEDIA_TYPES:
            raise _refused(REFUSAL_NOT_A_PHOTO)
        # A slot in the window is spent on every attempt, a photo that fails to decode included: the window is about how often an account asks.
        if not rate.allow(user_id):
            raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, {"message": TOO_MANY})
        s = settings()
        # The day's bill, before a penny more is spent on it. A tally that cannot be read refuses the
        # sheet rather than guessing: not knowing what has been spent is not the same as nothing.
        try:
            spent = tally.spent_today(user_id)
        except (StorageError, httpx.HTTPError):
            log.warning("photo: today's tally could not be read")
            raise HTTPException(status.HTTP_502_BAD_GATEWAY, {"message": TALLY_UNREACHABLE}) from None
        if spent.capped or spent.calls >= s.photo_daily_calls or spent.cents >= s.photo_daily_cents:
            raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, {"message": ENOUGH_TODAY})
        try:
            reading = read_sheet(body.image, body.mediaType, call, s.photo_max_cost_cents)
        except Refused as e:
            # A refusal the model was paid for is still a reading on the bill; one refused before the call is not.
            _record(tally, user_id, e.cost_cents)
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
        _record(tally, user_id, reading.cost_cents)
        return PhotoReading(grid=reading.grid, title=reading.title, bpm=reading.bpm, uncertainBars=reading.uncertain_bars, costCents=reading.cost_cents)
    finally:
        tally.close()
