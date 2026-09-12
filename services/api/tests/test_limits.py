"""The body size cap and the issue cap: what a request may cost before it is allowed to cost it."""

from __future__ import annotations

import json
import uuid

from fastapi.testclient import TestClient

from barline_api.chart.validate import Issue
from barline_api.limits import MAX_BODY_BYTES, MAX_ISSUES, PHOTO_MAX_BODY_BYTES, PHOTO_PATH, cap_issues
from barline_api.main import app

client = TestClient(app)


def test_a_body_over_the_cap_is_refused_before_it_is_parsed() -> None:
    # Valid JSON, so a 413 can only come from the size cap rather than from the parser.
    oversized = {"pad": "x" * (MAX_BODY_BYTES + 1000)}
    reply = client.post("/charts/validate", json=oversized)
    assert reply.status_code == 413
    assert str(MAX_BODY_BYTES) in reply.json()["detail"]


def test_a_body_under_the_cap_still_validates() -> None:
    reply = client.post("/charts/validate", json={"not": "a chart"})
    assert reply.status_code == 200
    assert reply.json()["valid"] is False


def test_the_count_decides_not_the_header() -> None:
    """A request that understates its length is still cut at the ceiling."""
    body = json.dumps({"pad": "x" * (MAX_BODY_BYTES + 1000)}).encode()
    reply = client.request(
        "POST",
        "/charts/validate",
        content=body,
        headers={"Content-Type": "application/json", "Content-Length": "10"},
    )
    assert reply.status_code == 413


def test_the_authenticated_write_is_capped_too() -> None:
    """PUT /charts/{id} has the same unbounded shape; the cap sits in front of every route."""
    oversized = {"pad": "x" * (MAX_BODY_BYTES + 1000)}
    reply = client.put("/charts/11111111-0000-0000-0000-000000000001", json=oversized)
    assert reply.status_code == 413


def test_issues_are_cut_and_the_remainder_is_counted() -> None:
    many = [Issue(rule=1, message=f"issue {i}") for i in range(MAX_ISSUES + 12)]
    shown, omitted = cap_issues(many)
    assert len(shown) == MAX_ISSUES
    assert omitted == 12


def test_a_short_issue_list_is_left_alone() -> None:
    few = [Issue(rule=1, message="only one")]
    shown, omitted = cap_issues(few)
    assert shown == few
    assert omitted == 0


def test_a_valid_reply_says_nothing_was_omitted() -> None:
    reply = client.post("/charts/validate", json={"not": "a chart"})
    assert reply.json()["omitted"] == 0


def test_the_photo_path_has_its_own_ceiling_and_no_other_path_does() -> None:
    """A body the chart paths refuse gets past the size cap on the photo path, and only there."""
    over_chart = json.dumps({"pad": "x" * (MAX_BODY_BYTES + 1000)}).encode()
    # Past the middleware on the photo path: the answer is whatever the route says, never the 413 the cap writes.
    reply = client.request("POST", PHOTO_PATH, content=over_chart, headers={"Content-Type": "application/json"})
    assert reply.status_code != 413
    # The same body at a path that only starts like the photo path, or at the chart paths, is cut at 64 KB.
    for path in (f"{PHOTO_PATH}/extra", "/photo", "/charts/validate", f"/charts/{uuid.uuid4()}"):
        method = "PUT" if path.startswith("/charts/") and path != "/charts/validate" else "POST"
        reply = client.request(method, path, content=over_chart, headers={"Content-Type": "application/json"})
        assert reply.status_code == 413, path
        assert str(MAX_BODY_BYTES) in reply.json()["detail"]


def test_a_photo_over_its_own_ceiling_is_refused_before_it_is_read() -> None:
    reply = client.request(
        "POST",
        PHOTO_PATH,
        content=b"{",
        headers={"Content-Type": "application/json", "Content-Length": str(PHOTO_MAX_BODY_BYTES + 1)},
    )
    assert reply.status_code == 413
    assert str(PHOTO_MAX_BODY_BYTES) in reply.json()["detail"]
    assert "photo" in reply.json()["detail"]


def test_a_streamed_photo_is_counted_and_cut_at_its_own_ceiling() -> None:
    body = json.dumps({"image": "x" * (PHOTO_MAX_BODY_BYTES + 1000), "mediaType": "image/jpeg"}).encode()
    reply = client.request("POST", PHOTO_PATH, content=body, headers={"Content-Type": "application/json", "Content-Length": "10"})
    assert reply.status_code == 413
