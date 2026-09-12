"""The paid flag over Supabase's REST layer, as the service role (M3-52.2).

One question, asked one way: does this account pay to write? The answer is a
row in `entitlements` or the absence of one, and the absence is the free
answer, so an account that has never paid costs one filtered read and no
write anywhere.

Nothing here decides what a drummer may do. In 2.0 the account screen shows
one sentence when the answer is true and that is all: no count, no paywall,
no line in the editor, and `PUT /charts/{id}` does not read this at all.

The one rule worth stating twice: a read that failed is not a `false`. The
route answers an error rather than an answer, because the story that
enforces a number has to be able to tell "this account is free" from "we
could not ask", and losing that distinction would be losing it in the one
place where getting it wrong bills somebody.
"""

from __future__ import annotations

import httpx

from barline_api.postgrest import rest_client, rows

TABLE = "entitlements"


class EntitlementStorage:
    def __init__(self, rest_url: str, service_role_key: str, transport: httpx.BaseTransport | None = None) -> None:
        self._client = rest_client(rest_url, service_role_key, transport)

    def close(self) -> None:
        self._client.close()

    def is_paid(self, user_id: str) -> bool:
        """Whether this account pays to write. No row is the free answer; a read that fails raises rather than answering."""
        reply = self._client.get(f"/{TABLE}", params={"user_id": f"eq.{user_id}", "select": "paid", "limit": 1})
        found = rows(reply)
        return bool(found and found[0].get("paid"))
