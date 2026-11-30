"""Private charts: the validated write path (M3-2).

`PUT /charts/{id}` takes a chart document with its title and rights source,
runs the schema and the eight rules, and writes the row for the signed-in
user; `DELETE /charts/{id}` soft-deletes the user's own row. Reads never
come through here: the browser pulls its own rows from Supabase under
row-level security.

The owner is the user id from the verified token and nothing else. The body
never names an owner, and a chart id already held by another account is
refused rather than taken over. A private chart stays private: a body
whose rights status is anything but `private` is refused before validation.
"""

from __future__ import annotations

import uuid
from dataclasses import asdict
from datetime import UTC, datetime
from typing import Annotated, Any, Literal

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, ConfigDict, Field

from barline_api.auth import CurrentUser
from barline_api.chart.validate import Issue, validate
from barline_api.limits import cap_issues
from barline_api.settings import settings
from barline_api.storage import ChartStorage, StorageError

router = APIRouter(prefix="/charts", tags=["charts"])

CAP_PER_ACCOUNT = 200
"""The row cap migration 0004 enforces; named here only for the message."""

RightsSource = Literal["original", "imported"]


class ChartWrite(BaseModel):
    """The body of PUT /charts/{id}. camelCase, as the app writes its records."""

    model_config = ConfigDict(extra="forbid")

    title: str = Field(min_length=1, max_length=120)
    rightsSource: RightsSource
    rightsStatus: str = "private"
    updatedAt: int = Field(description="The client's write time, milliseconds since the epoch; the latest-write-wins key.", ge=0)
    chart: dict[str, Any]


class ChartWritten(BaseModel):
    id: str
    updatedAt: int
    syncedAt: int
    deletedAt: int | None


class ChartDeleted(BaseModel):
    id: str
    updatedAt: int
    deletedAt: int


def get_storage() -> ChartStorage:
    """The charts table for this request. 503 until the environment names the project and the service role key."""
    s = settings()
    if not s.storage_configured or not s.rest_url or not s.service_role_key:
        raise HTTPException(
            status.HTTP_503_SERVICE_UNAVAILABLE,
            "The API is not configured to store charts (SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY unset).",
        )
    return ChartStorage(s.rest_url, s.service_role_key)


Storage = Annotated[ChartStorage, Depends(get_storage)]


def _to_ms(value: Any) -> int | None:
    if not isinstance(value, str) or not value:
        return None
    try:
        return int(datetime.fromisoformat(value).timestamp() * 1000)
    except ValueError:
        return None


def _from_ms(ms: int) -> str:
    return datetime.fromtimestamp(ms / 1000, tz=UTC).isoformat()


def _now_iso() -> str:
    return datetime.now(tz=UTC).isoformat()


def _unprocessable(message: str, issues: list[Issue] | None = None) -> HTTPException:
    detail: dict[str, Any] = {"message": message}
    if issues:
        detail["issues"] = [asdict(i) for i in issues]
        detail["rules"] = sorted({i.rule for i in issues})
        detail["bars"] = sorted({i.bar for i in issues if i.bar is not None})
    return HTTPException(422, detail)


def _storage_failure(e: StorageError) -> HTTPException:
    if e.code == "23505":
        return HTTPException(status.HTTP_409_CONFLICT, "That chart id is already taken.")
    if e.code == "P0001":
        return HTTPException(status.HTTP_409_CONFLICT, f"This account already holds {CAP_PER_ACCOUNT} charts, which is the most it can hold.")
    if e.code == "23514":
        return _unprocessable("The database refused the chart: it is over a size limit the account enforces.")
    return HTTPException(status.HTTP_502_BAD_GATEWAY, f"Chart storage answered {e.status}.")


def check_body(chart_id: uuid.UUID, body: ChartWrite) -> None:
    """Everything refused before the validator runs: status, id and rights agreement."""
    if body.rightsStatus != "private":
        raise _unprocessable("A private chart stays private: rightsStatus must be 'private'.")
    doc_id = body.chart.get("id")
    if doc_id != str(chart_id):
        raise _unprocessable("The chart's id must match the id in the address.")
    rights = body.chart.get("rights")
    if isinstance(rights, dict):
        if rights.get("status", "private") != "private":
            raise _unprocessable("A private chart stays private: rights.status must be 'private'.")
        if rights.get("source", body.rightsSource) != body.rightsSource:
            raise _unprocessable("rights.source in the chart must agree with rightsSource.")


@router.put("/{chart_id}", response_model=ChartWritten)
def put_chart(chart_id: uuid.UUID, body: ChartWrite, user_id: CurrentUser, storage: Storage) -> ChartWritten:
    """Validates and stores the chart under the signed-in user. 422 names the rules and bars that failed."""
    check_body(chart_id, body)
    issues = validate(body.chart)
    if issues:
        # Same cap as the public validate endpoint: a reply is bounded whoever asked for it.
        shown, _ = cap_issues(issues)
        raise _unprocessable("The chart did not pass validation.", shown)
    fields = {
        "title": body.title,
        "chart": body.chart,
        "rights_source": body.rightsSource,
        "rights_status": "private",
        "updated_at": _from_ms(body.updatedAt),
        "deleted_at": None,
    }
    try:
        rows = storage.update_own(str(chart_id), user_id, fields)
        if not rows:
            rows = storage.insert({"id": str(chart_id), "user_id": user_id, **fields})
    except StorageError as e:
        raise _storage_failure(e) from None
    finally:
        storage.close()
    row = rows[0]
    return ChartWritten(
        id=str(row.get("id", chart_id)),
        updatedAt=_to_ms(row.get("updated_at")) or body.updatedAt,
        syncedAt=_to_ms(row.get("synced_at")) or 0,
        deletedAt=_to_ms(row.get("deleted_at")),
    )


@router.delete("/{chart_id}", response_model=ChartDeleted)
def delete_chart(chart_id: uuid.UUID, user_id: CurrentUser, storage: Storage) -> ChartDeleted:
    """Soft-deletes the signed-in user's chart: the row stays with deleted_at set so other devices learn of it. 404 for anyone else's."""
    now = _now_iso()
    try:
        rows = storage.update_own(str(chart_id), user_id, {"deleted_at": now, "updated_at": now})
    except StorageError as e:
        raise _storage_failure(e) from None
    finally:
        storage.close()
    if not rows:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "No chart with that id in this account.")
    row = rows[0]
    stamp = _to_ms(now) or 0
    return ChartDeleted(id=str(row.get("id", chart_id)), updatedAt=_to_ms(row.get("updated_at")) or stamp, deletedAt=_to_ms(row.get("deleted_at")) or stamp)
