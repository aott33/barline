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
    def __init__(self, status_code: int = 201) -> None:
        self.requests: list[httpx.Request] = []
        self.status_code = status_code

    def transport(self) -> httpx.MockTransport:
        return httpx.MockTransport(self.handle)

    def handle(self, request: httpx.Request) -> httpx.Response:
        self.requests.append(request)
        assert request.headers["authorization"] == f"Bearer {TOKEN}"
        assert request.url.host == "api.github.com"
        if self.status_code != 201:
            return httpx.Response(self.status_code, json={"message": "no"})
        return httpx.Response(201, json={"number": 7})


@pytest.fixture
def github(monkeypatch: pytest.MonkeyPatch):
    fake = FakeGitHub()
    app.dependency_overrides[get_issues] = lambda: GitHubIssues("aott33/barline", TOKEN, transport=fake.transport())
    monkeypatch.setattr(feedback, "rate", RateWindow())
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
    assert len(github.requests) == 1
    req = github.requests[0]
    assert req.method == "POST" and req.url.path == "/repos/aott33/barline/issues"
    body = json.loads(req.content)
    assert body["title"] == "Bug: The count says 3 after the snare."
    assert body["labels"] == ["from the app", "bug"]
    assert "On the half-time chart, at 76." in body["body"]
    assert "- Version: 1.0.3" in body["body"]
    assert "- Chart: Half-time feel, snare on 3" in body["body"]
    assert "- Opened as: the installed app" in body["body"]
    assert "Last error" not in body["body"]


def test_an_idea_is_labelled_as_one_and_a_long_first_line_is_cut_for_the_title(github: FakeGitHub) -> None:
    text = "Please " + "a" * 100 + "\nmore"
    res = TestClient(app).post("/feedback", json={**REPORT, "kind": "idea", "text": text})
    assert res.status_code == 201
    body = json.loads(github.requests[0].content)
    assert body["labels"] == ["from the app", "idea"]
    assert body["title"].startswith("Idea: Please ") and len(body["title"]) <= len("Idea: ") + feedback.TITLE_MAX
    assert body["title"].endswith("…")


def test_the_honeypot_answers_as_filed_and_files_nothing(github: FakeGitHub) -> None:
    res = TestClient(app).post("/feedback", json={**REPORT, "website": "http://spam.example"})
    assert res.status_code == 201 and res.json() == {"ok": True}
    assert github.requests == []


def test_too_many_from_one_address_is_asked_to_wait(github: FakeGitHub) -> None:
    client = TestClient(app)
    for _ in range(feedback.RATE_LIMIT):
        assert client.post("/feedback", json=REPORT, headers={"x-forwarded-for": "203.0.113.9, 10.0.0.1"}).status_code == 201
    res = client.post("/feedback", json=REPORT, headers={"x-forwarded-for": "203.0.113.9, 10.0.0.1"})
    assert res.status_code == 429
    # Another address is not held back by the first.
    assert client.post("/feedback", json=REPORT, headers={"x-forwarded-for": "203.0.113.10"}).status_code == 201
    assert len(github.requests) == feedback.RATE_LIMIT + 1


def test_the_window_forgets_old_reports() -> None:
    w = RateWindow(limit=2, window=10)
    assert w.allow("a", now=0) and w.allow("a", now=1) and not w.allow("a", now=2)
    assert w.allow("a", now=12)


def test_bad_reports_are_refused_before_github_is_called(github: FakeGitHub) -> None:
    client = TestClient(app)
    assert client.post("/feedback", json={**REPORT, "kind": "rant"}).status_code == 422
    assert client.post("/feedback", json={**REPORT, "text": "no"}).status_code == 422
    assert client.post("/feedback", json={**REPORT, "text": "x" * 2001}).status_code == 422
    assert client.post("/feedback", json={**REPORT, "display": "tv"}).status_code == 422
    assert github.requests == []


def test_a_github_failure_is_a_502_that_names_the_status(monkeypatch: pytest.MonkeyPatch) -> None:
    fake = FakeGitHub(status_code=500)
    app.dependency_overrides[get_issues] = lambda: GitHubIssues("aott33/barline", TOKEN, transport=fake.transport())
    monkeypatch.setattr(feedback, "rate", RateWindow())
    try:
        res = TestClient(app).post("/feedback", json=REPORT)
        assert res.status_code == 502 and "500" in res.json()["detail"]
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
    assert body.startswith("It broke\n\nAbout this report\n\n- Version: 1.0.3\n- Last error: TypeError: x")
    assert "- Screen:" not in body
