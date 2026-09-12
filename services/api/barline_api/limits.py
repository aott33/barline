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
"""

from __future__ import annotations

import json
from collections.abc import Awaitable, Callable, MutableMapping
from typing import Any

from barline_api.chart.validate import Issue

#: The largest request body the API will read, matching the `charts` table's own check.
MAX_BODY_BYTES = 65536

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

    def __init__(self, app: Callable[[Scope, Receive, Send], Awaitable[None]], max_bytes: int = MAX_BODY_BYTES) -> None:
        self.app = app
        self.max_bytes = max_bytes

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope.get("type") != "http":
            await self.app(scope, receive, send)
            return

        declared = _content_length(scope)
        if declared is not None and declared > self.max_bytes:
            await _too_large(send, self.max_bytes)
            return

        seen = 0
        refused = False

        async def counting_receive() -> MutableMapping[str, Any]:
            nonlocal seen, refused
            message = await receive()
            if message.get("type") == "http.request":
                seen += len(message.get("body", b""))
                if seen > self.max_bytes:
                    refused = True
                    # Ends the body cleanly so the parser stops rather than hanging on a stream we abandoned.
                    return {"type": "http.request", "body": b"", "more_body": False}
            return message

        async def guarded_send(message: MutableMapping[str, Any]) -> None:
            # The route may still answer from the truncated body; the cap's answer wins.
            if refused and message.get("type") == "http.response.start":
                await _too_large(send, self.max_bytes)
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


async def _too_large(send: Send, limit: int) -> None:
    body = json.dumps({"detail": f"That chart is larger than the {limit} byte limit."}).encode()
    await send(
        {
            "type": "http.response.start",
            "status": 413,
            "headers": [(b"content-type", b"application/json"), (b"content-length", str(len(body)).encode())],
        }
    )
    await send({"type": "http.response.body", "body": body})
