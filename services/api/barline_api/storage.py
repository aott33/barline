"""The charts table over Supabase's REST layer, as the service role.

The service role bypasses row-level security, which is Supabase's design for
a trusted server: it means every write here must carry the owner the API
took from the verified token, and must filter by that owner, because the
database will not do it. The two write paths are built for that:

- `update_own` is a PATCH filtered by both the chart id and the owner, so it
  touches a row only when the signed-in user owns it and answers with the
  rows it changed (none means "not yours or not there").
- `insert` is a plain insert, never an upsert, so an id that already belongs
  to another account fails on the primary key instead of being taken over.

The client itself and the error it raises live in `postgrest.py`, which the
other table modules share. `StorageError` is re-exported here because this
module's callers have always caught it by this name.
"""

from __future__ import annotations

from typing import Any

import httpx

from barline_api.postgrest import StorageError, rest_client, rows

__all__ = ["TABLE", "ChartStorage", "StorageError"]

TABLE = "charts"


class ChartStorage:
    def __init__(self, rest_url: str, service_role_key: str, transport: httpx.BaseTransport | None = None) -> None:
        self._client = rest_client(rest_url, service_role_key, transport)

    def close(self) -> None:
        self._client.close()

    def update_own(self, chart_id: str, user_id: str, fields: dict[str, Any]) -> list[dict[str, Any]]:
        """Changes the row with this id if this user owns it; the changed rows, empty when there is none."""
        reply = self._client.patch(
            f"/{TABLE}",
            params={"id": f"eq.{chart_id}", "user_id": f"eq.{user_id}"},
            json=fields,
            headers={"Prefer": "return=representation"},
        )
        return rows(reply)

    def insert(self, row: dict[str, Any]) -> list[dict[str, Any]]:
        """Inserts a new row and returns it. Fails on an id that already exists, whoever owns it."""
        reply = self._client.post(f"/{TABLE}", json=row, headers={"Prefer": "return=representation"})
        return rows(reply)
