"""The Supabase REST layer (PostgREST) as the service role: the client every table module shares.

The service role bypasses row-level security, which is Supabase's design for
a trusted server. It means every call built on this client must carry the
owner the API took from the verified token, and must filter by that owner,
because the database will not do it. That rule lives with each table's own
module; what lives here is only the plumbing they have in common.

The key is sent as a header and appears nowhere else: not in errors, not in
logs. Tests pass an httpx transport that plays the database.
"""

from __future__ import annotations

from typing import Any

import httpx

#: A Supabase REST call is a round trip to the project, not a long job. Short enough that a wedged
#: database does not hold a serverless function open, long enough for a cold project to answer.
TIMEOUT_SECONDS = 10.0


class StorageError(Exception):
    """PostgREST answered with an error. `code` is the Postgres SQLSTATE when it gave one."""

    def __init__(self, status: int, message: str, code: str | None = None) -> None:
        super().__init__(message)
        self.status = status
        self.code = code


def rest_client(
    rest_url: str,
    service_role_key: str,
    transport: httpx.BaseTransport | None = None,
    timeout: float | httpx.Timeout = TIMEOUT_SECONDS,
) -> httpx.Client:
    """A client pointed at the project's REST layer, authenticated as the service role.

    `timeout` is for a caller working inside a deadline of its own: the photo
    route spends most of its function on the model call and can only lend the
    database a few seconds either side of it. Pass an `httpx.Timeout` rather
    than a float to bound a whole call: a float is per phase, so a float of
    `n` is worth `4n` in the worst case.
    """
    return httpx.Client(
        base_url=rest_url,
        headers={
            "apikey": service_role_key,
            "Authorization": f"Bearer {service_role_key}",
            "Content-Type": "application/json",
            "Accept": "application/json",
        },
        timeout=timeout,
        transport=transport,
    )


def rows(reply: httpx.Response) -> list[dict[str, Any]]:
    """The rows PostgREST answered with, or `StorageError` carrying its status, message and SQLSTATE."""
    if reply.is_success:
        body = reply.json() if reply.content else []
        return body if isinstance(body, list) else [body]
    code: str | None = None
    message = reply.text[:200]
    try:
        detail = reply.json()
        if isinstance(detail, dict):
            code = detail.get("code")
            message = str(detail.get("message") or detail.get("details") or message)
    except ValueError:
        pass
    raise StorageError(reply.status_code, message, code)
