"""The charts table over Supabase's REST layer (PostgREST), as the service role.

The service role bypasses row-level security, which is Supabase's design for
a trusted server: it means every write here must carry the owner the API
took from the verified token, and must filter by that owner, because the
database will not do it. The two write paths are built for that:

- `update_own` is a PATCH filtered by both the chart id and the owner, so it
  touches a row only when the signed-in user owns it and answers with the
  rows it changed (none means "not yours or not there").
- `insert` is a plain insert, never an upsert, so an id that already belongs
  to another account fails on the primary key instead of being taken over.

The key is sent as a header and appears nowhere else: not in errors, not in
logs. Tests pass an httpx transport that plays the database.
"""

from __future__ import annotations

from typing import Any

import httpx

TABLE = "charts"


class StorageError(Exception):
    """PostgREST answered with an error. `code` is the Postgres SQLSTATE when it gave one."""

    def __init__(self, status: int, message: str, code: str | None = None) -> None:
        super().__init__(message)
        self.status = status
        self.code = code


class ChartStorage:
    def __init__(self, rest_url: str, service_role_key: str, transport: httpx.BaseTransport | None = None) -> None:
        self._client = httpx.Client(
            base_url=rest_url,
            headers={
                "apikey": service_role_key,
                "Authorization": f"Bearer {service_role_key}",
                "Content-Type": "application/json",
                "Accept": "application/json",
            },
            timeout=10.0,
            transport=transport,
        )

    def close(self) -> None:
        self._client.close()

    @staticmethod
    def _rows(reply: httpx.Response) -> list[dict[str, Any]]:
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

    def update_own(self, chart_id: str, user_id: str, fields: dict[str, Any]) -> list[dict[str, Any]]:
        """Changes the row with this id if this user owns it; the changed rows, empty when there is none."""
        reply = self._client.patch(
            f"/{TABLE}",
            params={"id": f"eq.{chart_id}", "user_id": f"eq.{user_id}"},
            json=fields,
            headers={"Prefer": "return=representation"},
        )
        return self._rows(reply)

    def insert(self, row: dict[str, Any]) -> list[dict[str, Any]]:
        """Inserts a new row and returns it. Fails on an id that already exists, whoever owns it."""
        reply = self._client.post(f"/{TABLE}", json=row, headers={"Prefer": "return=representation"})
        return self._rows(reply)
