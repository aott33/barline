"""Bounds on what a request may cost before it is allowed to cost it.

`POST /charts/validate` takes any JSON, needs no token and answers every
schema error it finds. Without a bound that is a small request buying a large
response on metered compute, reachable by anyone. `PUT /charts/{id}` is
behind a token but has the same shape, and its 64 KB ceiling is a database
check that only runs after the document has been parsed and validated.

So the body is measured before it is parsed, and the issue list is cut before
it is serialised. The cap is the same 64 KB the `charts` table enforces, so
the API refuses exactly what the database would have refused anyway, without
doing the work first.

One path is different. `POST /photo/chart` (M3-121) carries a photo, which
is bigger than any chart, so that path alone has its own ceiling; every
other path keeps the 64 KB, and the test suite pins both so a change to one
cannot quietly widen the other.
"""

from __future__ import annotations

import json
import time
from collections import defaultdict, deque
from collections.abc import Awaitable, Callable, MutableMapping
from typing import Any

from barline_api.chart.validate import Issue

#: The largest request body the API will read, matching the `charts` table's own check.
MAX_BODY_BYTES = 65536

#: The one path that carries a photo, and its own ceiling: a phone's JPEG scaled to 1600 pixels on the
#: long edge is under a megabyte, and base64 in a JSON body adds a third; 4 MB leaves room for a phone
#: that could not scale, and no more.
PHOTO_PATH = "/photo/chart"
PHOTO_MAX_BODY_BYTES = 4 * 1024 * 1024

#: The most issues one reply will carry. A document with more is broken in ways the first fifty describe.
MAX_ISSUES = 50

Scope = MutableMapping[str, Any]
Receive = Callable[[], Awaitable[MutableMapping[str, Any]]]
Send = Callable[[MutableMapping[str, Any]], Awaitable[None]]


def cap_issues(issues: list[Issue]) -> tuple[list[Issue], int]:
    """The issues worth sending and how many were left out, so the caller can say so rather than lie by omission."""
    if len(issues) <= MAX_ISSUES:
        return issues, 0
    return issues[:MAX_ISSUES], len(issues) - MAX_ISSUES


class BodySizeLimitMiddleware:
    """Refuses an oversized body with 413 before the route parses it.

    Content-Length is checked first, so an honest large request is refused
    without reading a byte. A request that sends no length, or lies about it,
    is counted as it streams and cut at the same ceiling: the count is what
    decides, never the header alone.
    """

    def __init__(
        self,
        app: Callable[[Scope, Receive, Send], Awaitable[None]],
        max_bytes: int = MAX_BODY_BYTES,
        per_path: dict[str, tuple[int, str]] | None = None,
    ) -> None:
        self.app = app
        self.max_bytes = max_bytes
        self.per_path = {PHOTO_PATH: (PHOTO_MAX_BODY_BYTES, "photo")} if per_path is None else per_path

    def limit_for(self, path: str) -> tuple[int, str]:
        """The ceiling for one path and the word for what was too big: its own where it has one, the 64 KB and "chart" everywhere else. An exact match, so a path that merely starts with the photo route gets the default."""
        return self.per_path.get(path.rstrip("/") or "/", (self.max_bytes, "chart"))

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope.get("type") != "http":
            await self.app(scope, receive, send)
            return

        limit, what = self.limit_for(str(scope.get("path", "")))
        declared = _content_length(scope)
        if declared is not None and declared > limit:
            await _too_large(send, limit, what)
            return

        seen = 0
        refused = False

        async def counting_receive() -> MutableMapping[str, Any]:
            nonlocal seen, refused
            message = await receive()
            if message.get("type") == "http.request":
                seen += len(message.get("body", b""))
                if seen > limit:
                    refused = True
                    # Ends the body cleanly so the parser stops rather than hanging on a stream we abandoned.
                    return {"type": "http.request", "body": b"", "more_body": False}
            return message

        async def guarded_send(message: MutableMapping[str, Any]) -> None:
            # The route may still answer from the truncated body; the cap's answer wins.
            if refused and message.get("type") == "http.response.start":
                await _too_large(send, limit, what)
                return
            if refused and message.get("type") == "http.response.body":
                return
            await send(message)

        await self.app(scope, counting_receive, guarded_send)


def _content_length(scope: Scope) -> int | None:
    for name, value in scope.get("headers", []):
        if name.lower() == b"content-length":
            try:
                return int(value)
            except ValueError:
                return None
    return None


async def _too_large(send: Send, limit: int, what: str) -> None:
    body = json.dumps({"detail": f"That {what} is larger than the {limit} byte limit."}).encode()
    await send(
        {
            "type": "http.response.start",
            "status": 413,
            "headers": [(b"content-type", b"application/json"), (b"content-length", str(len(body)).encode())],
        }
    )
    await send({"type": "http.response.body", "body": body})


class RateWindow:
    """Recent call times per key (an address for reports, a user id for photos), in memory. On a platform that runs several copies each copy counts alone; the other caps do the rest."""

    def __init__(self, limit: int, window: float) -> None:
        self.limit = limit
        self.window = window
        self._hits: dict[str, deque[float]] = defaultdict(deque)

    def allow(self, key: str, now: float | None = None) -> bool:
        t = time.monotonic() if now is None else now
        hits = self._hits[key]
        while hits and t - hits[0] > self.window:
            hits.popleft()
        if len(hits) >= self.limit:
            return False
        hits.append(t)
        # Addresses whose window has emptied are forgotten, so the table never grows past the recent callers.
        for stale in [k for k, h in self._hits.items() if h and t - h[-1] > self.window]:
            del self._hits[stale]
        return True
