"""Reports from the app, filed as GitHub issues.

A drummer at a kit has no GitHub account and should not need one, so the app
sends the report here and this files it: a private repository issue with the
person's words and the facts the app can supply (the version, the screen, the
catalogue chart if any, the browser, whether the app was installed, and the
last error the crash screen caught). Nothing about the person: no email, no
address, no chart of their own.

The token lives in the API's Vercel environment, like the service role key,
and appears in one header and nowhere else. Anyone can call this without a
token, so what it costs is bounded: the body by the size middleware, the
fields by their lengths, the rate per address by a small in-memory window,
and bots by a field a person never sees. A report with that field filled in
is answered as if it were sent and filed nowhere.
"""

from __future__ import annotations

import re
import time
from collections import defaultdict, deque
from typing import Annotated, Literal

import httpx
from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel, Field

from barline_api.settings import settings

router = APIRouter(prefix="/feedback", tags=["feedback"])

#: Reports one address may send in the window before it is asked to wait.
RATE_LIMIT = 5
RATE_WINDOW_SECONDS = 600

#: The longest title an issue gets; the rest of the first line stays in the body.
TITLE_MAX = 72

LABEL_FROM_APP = "from the app"

Kind = Literal["bug", "idea"]


class Report(BaseModel):
    """What the app sends. The `website` field is the honeypot: the form hides it and a person never fills it."""

    kind: Kind
    text: str = Field(min_length=3, max_length=2000)
    version: str = Field(default="", max_length=40)
    screen: str = Field(default="", max_length=160)
    chart: str = Field(default="", max_length=160)
    agent: str = Field(default="", max_length=300)
    display: Literal["installed", "browser", ""] = ""
    error: str = Field(default="", max_length=600)
    website: str = Field(default="", max_length=200)


class Filed(BaseModel):
    ok: bool = True


class GitHubError(Exception):
    def __init__(self, status_code: int) -> None:
        super().__init__(f"GitHub answered {status_code}.")
        self.status = status_code


class GitHubIssues:
    """The one call this needs: create an issue. The token is sent as a header and appears nowhere else."""

    def __init__(self, repo: str, token: str, transport: httpx.BaseTransport | None = None) -> None:
        self._repo = repo
        self._client = httpx.Client(
            base_url="https://api.github.com",
            headers={
                "Authorization": f"Bearer {token}",
                "Accept": "application/vnd.github+json",
                "X-GitHub-Api-Version": "2022-11-28",
                "User-Agent": "barline-api",
            },
            timeout=10.0,
            transport=transport,
        )

    def close(self) -> None:
        self._client.close()

    def create(self, title: str, body: str, labels: list[str]) -> int:
        res = self._client.post(f"/repos/{self._repo}/issues", json={"title": title, "body": body, "labels": labels})
        if res.status_code != 201:
            raise GitHubError(res.status_code)
        number = res.json().get("number")
        return int(number) if isinstance(number, int) else 0


def get_issues() -> GitHubIssues:
    s = settings()
    if not s.feedback_configured or not s.github_token:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Reports are not set up on this build.")
    return GitHubIssues(s.github_repo, s.github_token)


Issues = Annotated[GitHubIssues, Depends(get_issues)]


class RateWindow:
    """Recent report times per address, in memory. On a platform that runs several copies each copy counts alone; the honeypot and the field caps do the rest."""

    def __init__(self, limit: int = RATE_LIMIT, window: float = RATE_WINDOW_SECONDS) -> None:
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
        return True


rate = RateWindow()


def client_address(request: Request) -> str:
    """The caller's address: the first hop of X-Forwarded-For behind the platform's proxy, else the socket."""
    forwarded = request.headers.get("x-forwarded-for", "")
    first = forwarded.split(",")[0].strip()
    if first:
        return first
    return request.client.host if request.client else "unknown"


_CONTROL = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")


def clean(text: str) -> str:
    return _CONTROL.sub("", text).strip()


def issue_title(kind: Kind, text: str) -> str:
    first = clean(text).splitlines()[0].strip() if clean(text) else ""
    lead = "Bug" if kind == "bug" else "Idea"
    if not first:
        return lead
    if len(first) > TITLE_MAX:
        first = first[: TITLE_MAX - 1].rstrip() + "…"
    return f"{lead}: {first}"


def issue_body(report: Report) -> str:
    facts = [
        ("Version", report.version),
        ("Screen", report.screen),
        ("Chart", report.chart),
        ("Browser", report.agent),
        ("Opened as", {"installed": "the installed app", "browser": "a browser tab", "": ""}[report.display]),
        ("Last error", report.error),
    ]
    lines = [clean(report.text), "", "About this report", ""]
    lines += [f"- {name}: {clean(value)}" for name, value in facts if clean(value)]
    return "\n".join(lines).rstrip() + "\n"


@router.post("", status_code=status.HTTP_201_CREATED, response_model=Filed)
def send_report(report: Report, request: Request, issues: Issues) -> Filed:
    """File a report as an issue. Needs no token; bounded by the caps above and a per-address window."""
    try:
        if report.website.strip():
            # A field no person sees was filled in. Answer as if it were filed, and file nothing.
            return Filed()
        if not rate.allow(client_address(request)):
            raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, "That is a lot of reports in a short time. Try again in a few minutes.")
        try:
            issues.create(issue_title(report.kind, report.text), issue_body(report), [LABEL_FROM_APP, report.kind])
        except GitHubError as e:
            raise HTTPException(status.HTTP_502_BAD_GATEWAY, str(e)) from None
        except httpx.HTTPError:
            raise HTTPException(status.HTTP_502_BAD_GATEWAY, "GitHub could not be reached.") from None
        return Filed()
    finally:
        issues.close()
