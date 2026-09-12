"""Reports from the app, filed as GitHub issues, against a fake GitHub played by an httpx MockTransport."""

from __future__ import annotations

import json

import httpx
import pytest
from fastapi.testclient import TestClient

from barline_api import feedback
from barline_api.feedback import GitHubIssues, RateWindow, get_issues, issue_body, issue_title
from barline_api.main import app

TOKEN = "github-token-for-tests-only"


class FakeGitHub:
    """Enough of the issues API: a POST that files, and a GET that says how many were filed in the last hour."""

    def __init__(self, status_code: int = 201, recent: int = 0, body: str | None = None) -> None:
        self.requests: list[httpx.Request] = []
        self.created: list[httpx.Request] = []
        self.status_code = status_code
        self.recent = recent
        self.body = body

    def transport(self) -> httpx.MockTransport:
        return httpx.MockTransport(self.handle)

    def handle(self, request: httpx.Request) -> httpx.Response:
        self.requests.append(request)
        assert request.headers["authorization"] == f"Bearer {TOKEN}"
        assert request.url.host == "api.github.com" and request.url.path == "/repos/aott33/barline/issues"
        if request.method == "GET":
            q = dict(request.url.params)
            assert q["labels"] == "from the app" and q["state"] == "all" and "since" in q
            return httpx.Response(200, json=[{"number": i} for i in range(self.recent)])
        self.created.append(request)
        if self.status_code != 201:
            return httpx.Response(self.status_code, json={"message": "no"})
        if self.body is not None:
            return httpx.Response(201, content=self.body)
        return httpx.Response(201, json={"number": 7})


def use(fake: FakeGitHub, monkeypatch: pytest.MonkeyPatch) -> None:
    app.dependency_overrides[get_issues] = lambda: GitHubIssues("aott33/barline", TOKEN, transport=fake.transport())
    monkeypatch.setattr(feedback, "rate", RateWindow(feedback.RATE_LIMIT, feedback.RATE_WINDOW_SECONDS))


@pytest.fixture
def github(monkeypatch: pytest.MonkeyPatch):
    fake = FakeGitHub()
    use(fake, monkeypatch)
    yield fake
    app.dependency_overrides.pop(get_issues, None)


REPORT = {
    "kind": "bug",
    "text": "The count says 3 after the snare.\nOn the half-time chart, at 76.",
    "version": "1.0.3",
    "screen": "chart",
    "chart": "Half-time feel, snare on 3",
    "agent": "Mozilla/5.0 (Linux; Android 14) Chrome/128",
    "display": "installed",
    "error": "",
    "website": "",
}


def test_files_an_issue_with_the_words_and_the_facts(github: FakeGitHub) -> None:
    res = TestClient(app).post("/feedback", json=REPORT)
    assert res.status_code == 201 and res.json() == {"ok": True}
    assert len(github.created) == 1
    body = json.loads(github.created[0].content)
    assert body["title"] == "Bug: The count says 3 after the snare."
    assert body["labels"] == ["from the app", "bug"]
    # The words sit in a fence, so nothing in them is markdown.
    assert body["body"].startswith("```\nThe count says 3 after the snare.\nOn the half-time chart, at 76.\n```\n\nAbout this report")
    assert "- Version: 1.0.3" in body["body"]
    assert "- Chart: Half-time feel, snare on 3" in body["body"]
    assert "- Opened as: the installed app" in body["body"]
    assert "Last error" not in body["body"]


def test_an_idea_is_labelled_as_one_and_a_long_first_line_is_cut_for_the_title(github: FakeGitHub) -> None:
    text = "Please " + "a" * 100 + "\nmore"
    res = TestClient(app).post("/feedback", json={**REPORT, "kind": "idea", "text": text})
    assert res.status_code == 201
    body = json.loads(github.created[0].content)
    assert body["labels"] == ["from the app", "idea"]
    assert body["title"].startswith("Idea: Please ") and len(body["title"]) <= len("Idea: ") + feedback.TITLE_MAX
    assert body["title"].endswith("…")


def test_the_honeypot_answers_as_filed_and_files_nothing(github: FakeGitHub) -> None:
    res = TestClient(app).post("/feedback", json={**REPORT, "website": "http://spam.example"})
    assert res.status_code == 201 and res.json() == {"ok": True}
    assert github.requests == []


def test_too_many_from_one_address_is_asked_to_wait(github: FakeGitHub) -> None:
    client = TestClient(app)
    # The address is the last hop, the one the platform's proxy wrote; the first hop is the caller's claim.
    for _ in range(feedback.RATE_LIMIT):
        assert client.post("/feedback", json=REPORT, headers={"x-forwarded-for": "1.2.3.4, 203.0.113.9"}).status_code == 201
    res = client.post("/feedback", json=REPORT, headers={"x-forwarded-for": "5.6.7.8, 203.0.113.9"})
    assert res.status_code == 429
    # Another address is not held back by the first, and the honeypot never counts against anyone.
    assert client.post("/feedback", json=REPORT, headers={"x-forwarded-for": "203.0.113.10"}).status_code == 201
    assert len(github.created) == feedback.RATE_LIMIT + 1
    for _ in range(feedback.RATE_LIMIT + 2):
        assert client.post("/feedback", json={**REPORT, "website": "x"}, headers={"x-forwarded-for": "203.0.113.11"}).status_code == 201
    assert client.post("/feedback", json=REPORT, headers={"x-forwarded-for": "203.0.113.11"}).status_code == 201


def test_the_repository_itself_caps_an_hour_from_everyone(monkeypatch: pytest.MonkeyPatch) -> None:
    fake = FakeGitHub(recent=feedback.HOURLY_CAP)
    use(fake, monkeypatch)
    try:
        client = TestClient(app)
        assert client.post("/feedback", json=REPORT, headers={"x-forwarded-for": "203.0.113.20"}).status_code == 429
        assert client.post("/feedback", json=REPORT, headers={"x-forwarded-for": "203.0.113.21"}).status_code == 429
        assert fake.created == []
    finally:
        app.dependency_overrides.pop(get_issues, None)


def test_the_address_without_a_header_is_the_socket() -> None:
    from starlette.requests import Request as StarletteRequest

    scope = {"type": "http", "headers": [], "client": ("10.9.8.7", 1234)}
    assert feedback.client_address(StarletteRequest(scope)) == "10.9.8.7"  # type: ignore[arg-type]


def test_the_window_forgets_old_reports_and_old_addresses() -> None:
    w = RateWindow(limit=2, window=10)
    assert w.allow("a", now=0) and w.allow("a", now=1) and not w.allow("a", now=2)
    assert w.allow("a", now=12)
    assert w.allow("b", now=30)
    assert "a" not in w._hits


def test_bad_reports_are_refused_before_github_is_called(github: FakeGitHub) -> None:
    client = TestClient(app)
    assert client.post("/feedback", json={**REPORT, "kind": "rant"}).status_code == 422
    assert client.post("/feedback", json={**REPORT, "text": "no"}).status_code == 422
    assert client.post("/feedback", json={**REPORT, "text": "x" * 2001}).status_code == 422
    assert client.post("/feedback", json={**REPORT, "display": "tv"}).status_code == 422
    assert github.requests == []


@pytest.mark.parametrize("status_code", [500, 401, 404])
def test_a_github_failure_is_a_502_that_names_the_status(monkeypatch: pytest.MonkeyPatch, status_code: int) -> None:
    fake = FakeGitHub(status_code=status_code)
    use(fake, monkeypatch)
    try:
        res = TestClient(app).post("/feedback", json=REPORT)
        assert res.status_code == 502 and str(status_code) in res.json()["detail"]
        assert TOKEN not in res.text
    finally:
        app.dependency_overrides.pop(get_issues, None)


def test_a_filed_issue_with_an_unreadable_answer_still_counts_as_filed(monkeypatch: pytest.MonkeyPatch) -> None:
    fake = FakeGitHub(body="not json")
    use(fake, monkeypatch)
    try:
        assert TestClient(app).post("/feedback", json=REPORT).status_code == 201
    finally:
        app.dependency_overrides.pop(get_issues, None)


def test_without_a_token_reports_are_not_set_up(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("GITHUB_FEEDBACK_TOKEN", raising=False)
    res = TestClient(app).post("/feedback", json=REPORT)
    assert res.status_code == 503
    assert res.json()["detail"] == "Reports are not set up on this build."


def test_the_title_and_body_helpers() -> None:
    assert issue_title("bug", "   \n\n") == "Bug"
    assert issue_title("idea", "Dark\x00 mode") == "Idea: Dark mode"
    body = issue_body(feedback.Report(kind="bug", text="It broke", version="1.0.3", error="TypeError: x"))
    assert body.startswith("```\nIt broke\n```\n\nAbout this report\n\n- Version: 1.0.3\n- Last error: TypeError: x")
    assert "- Screen:" not in body


def test_a_fact_cannot_write_fact_lines_of_its_own_and_words_cannot_escape_the_fence() -> None:
    body = issue_body(feedback.Report(kind="bug", text="fine", chart="x\n\n## forged\n- Version: 9.9.9"))
    assert "- Chart: x ## forged - Version: 9.9.9" in body
    assert "\n## forged" not in body and "\n- Version: 9.9.9" not in body
    words = "```\n# not a heading @nobody #1\n```"
    body = issue_body(feedback.Report(kind="bug", text=words))
    assert body.startswith("````\n" + words + "\n````")
