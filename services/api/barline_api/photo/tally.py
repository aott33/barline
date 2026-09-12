"""The photo tally (M3-121.6): what an account has spent on readings today.

The route's in-memory window is a burst brake and nothing more: it lives in
one copy of the function, forgets on a cold start, and counts nothing across
the copies a busy minute spawns. This is the durable count. The route asks
`spent_since` before it calls the model and writes a row with `record`
after the model has answered, a paid-for refusal included.

Two requests that arrive together both read the same under-cap total and both
go on to call the model, so the caps bound the day's spend with an overshoot
of about one reading per request in flight, not to the penny. That is the
honest claim: a bill that cannot run away, rather than a bill that cannot be
exceeded.

The rows are the account's bill, so the owner comes from the verified token
and never from the body, the same rule the charts table is written under.
The photo is not here: a row is an id, an owner, a time and a number of
cents.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

import httpx

from barline_api.postgrest import rest_client, rows

TABLE = "photo_calls"

#: The window the caps are counted over.
WINDOW = timedelta(hours=24)

#: The most rows one window is ever read as. Both caps refuse long before this, so reaching it
#: means the caps are not doing their job; the route treats a full page as over the line rather
#: than paging through a bill.
MAX_ROWS = 1000

#: The photo route reads this table before the model call and writes to it after, both inside the
#: function's own 60 seconds, most of which the model is entitled to. Spelled per phase and summed
#: below, because httpx applies a bare float to each phase in turn: a point query on an indexed
#: table is milliseconds, and going over this must never be what kills the request.
TIMEOUT = httpx.Timeout(connect=1.0, read=1.5, write=0.5, pool=0.5)

#: The most one call to this table can take, which is what the photo route budgets against.
TIMEOUT_SECONDS = TIMEOUT.connect + TIMEOUT.read + TIMEOUT.write + TIMEOUT.pool


@dataclass(frozen=True)
class Spend:
    """What an account has asked for and been charged in the window."""

    calls: int
    cents: int
    #: True when the read filled a page, so the numbers are a floor and not a total.
    capped: bool = False


class PhotoTally:
    def __init__(self, rest_url: str, service_role_key: str, transport: httpx.BaseTransport | None = None) -> None:
        self._client = rest_client(rest_url, service_role_key, transport, timeout=TIMEOUT)

    def close(self) -> None:
        self._client.close()

    def spent_since(self, user_id: str, since: datetime) -> Spend:
        """This account's readings at or after `since`, counted and added up."""
        reply = self._client.get(
            f"/{TABLE}",
            params={
                "user_id": f"eq.{user_id}",
                "called_at": f"gte.{since.isoformat()}",
                "select": "cost_cents",
                "limit": MAX_ROWS,
            },
        )
        found = rows(reply)
        cents = sum(int(r.get("cost_cents") or 0) for r in found)
        return Spend(calls=len(found), cents=cents, capped=len(found) >= MAX_ROWS)

    def spent_today(self, user_id: str) -> Spend:
        """The window the caps are read over, ending now."""
        return self.spent_since(user_id, datetime.now(UTC) - WINDOW)

    def record(self, user_id: str, cost_cents: int) -> None:
        """Writes one reading to the account's bill. The row names the owner the route took from the token."""
        reply = self._client.post(f"/{TABLE}", json={"user_id": user_id, "cost_cents": max(0, int(cost_cents))})
        rows(reply)
