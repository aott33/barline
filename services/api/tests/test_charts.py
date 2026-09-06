"""The validated write path (M3-2) against a fake Supabase REST layer played by an httpx MockTransport."""

from __future__ import annotations

import json
import time
import uuid
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs

import httpx
import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import rsa
from fastapi.testclient import TestClient
from jwt.algorithms import RSAAlgorithm

from barline_api import auth
from barline_api.charts import get_storage
from barline_api.main import app
from barline_api.storage import ChartStorage

FIXTURES = Path(__file__).resolve().parents[3] / "packages" / "chart-schema" / "fixtures"
PROJECT = "https://project.supabase.co"
ISSUER = f"{PROJECT}/auth/v1"
USER_A = "aaaaaaaa-0000-0000-0000-000000000001"
USER_B = "bbbbbbbb-0000-0000-0000-000000000002"
SERVICE_KEY = "service-role-key-for-tests-only"
CAP = 200


class FakeSupabase:
    """Enough of PostgREST for the charts table: PATCH filtered by id and owner, plain POST, the cap, unique ids. Records every request."""

    def __init__(self) -> None:
        self.rows: dict[str, dict[str, Any]] = {}
        self.requests: list[httpx.Request] = []

    def transport(self) -> httpx.MockTransport:
        return httpx.MockTransport(self.handle)

    @staticmethod
    def _now() -> str:
        return "2026-09-06T12:00:00+00:00"

    def handle(self, request: httpx.Request) -> httpx.Response:
        self.requests.append(request)
        assert request.headers["apikey"] == SERVICE_KEY and request.headers["authorization"] == f"Bearer {SERVICE_KEY}"
        assert request.url.path == "/rest/v1/charts"
        if request.method == "PATCH":
            q = parse_qs(request.url.query.decode())
            chart_id, owner = q["id"][0].removeprefix("eq."), q["user_id"][0].removeprefix("eq.")
            row = self.rows.get(chart_id)
            if row is None or row["user_id"] != owner:
                return httpx.Response(200, json=[])
            row.update(json.loads(request.content))
            row["synced_at"] = self._now()
            return httpx.Response(200, json=[row])
        if request.method == "POST":
            row = json.loads(request.content)
            if row["id"] in self.rows:
                return httpx.Response(409, json={"code": "23505", "message": "duplicate key value violates unique constraint \"charts_pkey\""})
            if sum(1 for r in self.rows.values() if r["user_id"] == row["user_id"]) >= CAP:
                return httpx.Response(400, json={"code": "P0001", "message": f"This account already holds {CAP} charts rows, which is the most it can hold."})
            if not 1 <= len(row["title"]) <= 120 or row["rights_status"] != "private":
                return httpx.Response(400, json={"code": "23514", "message": "new row violates check constraint"})
            row["synced_at"] = self._now()
            self.rows[row["id"]] = row
            return httpx.Response(201, json=[row])
        return httpx.Response(405)


@pytest.fixture
def db(monkeypatch: pytest.MonkeyPatch):
    fake = FakeSupabase()
    app.dependency_overrides[get_storage] = lambda: ChartStorage(f"{PROJECT}/rest/v1", SERVICE_KEY, transport=fake.transport())
    yield fake
    app.dependency_overrides.clear()


@pytest.fixture
def signer(monkeypatch: pytest.MonkeyPatch):
    private = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    entry = dict(RSAAlgorithm.to_jwk(private.public_key(), as_dict=True), kid="k1", alg="RS256", use="sig")
    monkeypatch.setattr(auth, "fetch_jwks", lambda url: {"keys": [entry]})
    auth.reset_jwks_caches()
    monkeypatch.setenv("SUPABASE_URL", PROJECT)
    monkeypatch.setenv("SUPABASE_SERVICE_ROLE_KEY", SERVICE_KEY)

    def token(sub: str = USER_A, expires_in: int = 3600) -> str:
        now = int(time.time())
        claims = {"sub": sub, "iss": ISSUER, "aud": "authenticated", "iat": now, "exp": now + expires_in}
        return jwt.encode(claims, private, algorithm="RS256", headers={"kid": "k1"})

    yield token
    auth.reset_jwks_caches()


def bearer(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def body(chart_id: str, **over: Any) -> dict[str, Any]:
    chart = json.loads((FIXTURES / "teacher-beats.chart.json").read_text())
    chart["id"] = chart_id
    chart.pop("rights", None)
    out = {"title": "Lesson beat", "rightsSource": "original", "updatedAt": 1_700_000_000_000, "chart": chart}
    out.update(over)
    return out


def test_valid_chart_is_inserted_then_updated_under_the_token_user(db, signer) -> None:
    client = TestClient(app)
    cid = str(uuid.uuid4())
    r = client.put(f"/charts/{cid}", json=body(cid), headers=bearer(signer()))
    assert r.status_code == 200, r.text
    assert r.json() == {"id": cid, "updatedAt": 1_700_000_000_000, "syncedAt": 1_788_696_000_000, "deletedAt": None}
    row = db.rows[cid]
    assert row["user_id"] == USER_A and row["rights_source"] == "original" and row["rights_status"] == "private"
    assert row["deleted_at"] is None and row["chart"]["id"] == cid and row["title"] == "Lesson beat"
    assert [req.method for req in db.requests] == ["PATCH", "POST"]  # nothing to update, so inserted

    r = client.put(f"/charts/{cid}", json=body(cid, title="Lesson beat, renamed", updatedAt=1_700_000_001_000), headers=bearer(signer()))
    assert r.status_code == 200 and r.json()["updatedAt"] == 1_700_000_001_000
    assert db.rows[cid]["title"] == "Lesson beat, renamed" and len(db.rows) == 1
    assert [req.method for req in db.requests][-1:] == ["PATCH"]  # updated in place, no insert


def test_body_never_chooses_the_owner(db, signer) -> None:
    cid = str(uuid.uuid4())
    payload = body(cid)
    payload["userId"] = USER_B
    r = TestClient(app).put(f"/charts/{cid}", json=payload, headers=bearer(signer()))
    assert r.status_code == 422  # extra fields are refused outright
    assert cid not in db.rows


def test_invalid_chart_is_422_naming_rules_and_bars(db, signer) -> None:
    cid = str(uuid.uuid4())
    payload = body(cid)
    payload["chart"]["bars"][0]["voices"][0]["events"].pop()  # bar 0 no longer sums (rule 1)
    payload["chart"]["bars"][2]["voices"][0]["events"][0]["notes"] = [{"drum": "snare", "art": ["open"]}]  # rule 4 in bar 2
    r = TestClient(app).put(f"/charts/{cid}", json=payload, headers=bearer(signer()))
    assert r.status_code == 422, r.text
    detail = r.json()["detail"]
    assert detail["message"] == "The chart did not pass validation."
    assert detail["rules"] == [1, 4] and detail["bars"] == [0, 2]
    assert {"rule": 1, "bar": 0, "voice": 0}.items() <= detail["issues"][0].items()
    assert db.rows == {} and db.requests == []  # nothing reached storage

    payload = body(cid)
    payload["chart"]["bogus"] = 1
    r = TestClient(app).put(f"/charts/{cid}", json=payload, headers=bearer(signer()))
    assert r.status_code == 422 and r.json()["detail"]["rules"] == [0]


def test_private_only_and_id_agreement(db, signer) -> None:
    client, cid = TestClient(app), str(uuid.uuid4())
    r = client.put(f"/charts/{cid}", json=body(cid, rightsStatus="published"), headers=bearer(signer()))
    assert r.status_code == 422 and "private" in r.json()["detail"]["message"]
    payload = body(cid)
    payload["chart"]["rights"] = {"source": "original", "status": "reviewed"}
    r = client.put(f"/charts/{cid}", json=payload, headers=bearer(signer()))
    assert r.status_code == 422 and "private" in r.json()["detail"]["message"]
    payload = body(cid, rightsSource="imported")
    payload["chart"]["rights"] = {"source": "original", "status": "private"}
    r = client.put(f"/charts/{cid}", json=payload, headers=bearer(signer()))
    assert r.status_code == 422 and "agree" in r.json()["detail"]["message"]
    payload = body(cid, rightsSource="imported")
    payload["chart"]["rights"] = {"source": "imported", "status": "private"}
    r = client.put(f"/charts/{cid}", json=payload, headers=bearer(signer()))
    assert r.status_code == 200 and db.rows[cid]["rights_source"] == "imported"
    r = client.put(f"/charts/{cid}", json=body(str(uuid.uuid4())), headers=bearer(signer()))
    assert r.status_code == 422 and "address" in r.json()["detail"]["message"]
    r = client.put("/charts/not-a-uuid", json=body("not-a-uuid"), headers=bearer(signer()))
    assert r.status_code == 422
    r = client.put(f"/charts/{cid}", json=body(cid, title=""), headers=bearer(signer()))
    assert r.status_code == 422
    r = client.put(f"/charts/{cid}", json=body(cid, title="t" * 121), headers=bearer(signer()))
    assert r.status_code == 422


def test_another_users_id_cannot_be_taken_over(db, signer) -> None:
    client, cid = TestClient(app), str(uuid.uuid4())
    assert client.put(f"/charts/{cid}", json=body(cid), headers=bearer(signer(USER_A))).status_code == 200
    r = client.put(f"/charts/{cid}", json=body(cid, title="Taken"), headers=bearer(signer(USER_B)))
    assert r.status_code == 409
    assert db.rows[cid]["user_id"] == USER_A and db.rows[cid]["title"] == "Lesson beat"


def test_cap_is_reported_plainly(db, signer) -> None:
    for i in range(CAP):
        db.rows[f"fill-{i}"] = {"id": f"fill-{i}", "user_id": USER_A, "title": "fill", "rights_status": "private"}
    cid = str(uuid.uuid4())
    r = TestClient(app).put(f"/charts/{cid}", json=body(cid), headers=bearer(signer()))
    assert r.status_code == 409 and r.json()["detail"] == "This account already holds 200 charts, which is the most it can hold."


def test_soft_delete_is_the_owners_only(db, signer) -> None:
    client, cid = TestClient(app), str(uuid.uuid4())
    assert client.put(f"/charts/{cid}", json=body(cid), headers=bearer(signer(USER_A))).status_code == 200
    r = client.delete(f"/charts/{cid}", headers=bearer(signer(USER_B)))
    assert r.status_code == 404 and db.rows[cid]["deleted_at"] is None
    r = client.delete(f"/charts/{cid}", headers=bearer(signer(USER_A)))
    assert r.status_code == 200, r.text
    assert r.json()["id"] == cid and r.json()["deletedAt"] > 0 and r.json()["updatedAt"] == r.json()["deletedAt"]
    assert db.rows[cid]["deleted_at"] is not None and cid in db.rows  # the row stays
    r = client.delete(f"/charts/{uuid.uuid4()}", headers=bearer(signer(USER_A)))
    assert r.status_code == 404
    # A later PUT brings it back: latest write wins, on the device as here.
    r = client.put(f"/charts/{cid}", json=body(cid, updatedAt=1_700_000_009_000), headers=bearer(signer(USER_A)))
    assert r.status_code == 200 and db.rows[cid]["deleted_at"] is None


def test_expired_or_missing_token_is_401_before_anything_else(db, signer) -> None:
    client, cid = TestClient(app), str(uuid.uuid4())
    r = client.put(f"/charts/{cid}", json=body(cid), headers=bearer(signer(expires_in=-5)))
    assert r.status_code == 401 and "expired" in r.json()["detail"]
    r = client.put(f"/charts/{cid}", json=body(cid))
    assert r.status_code == 401
    r = client.delete(f"/charts/{cid}")
    assert r.status_code == 401
    assert db.requests == []


def test_without_supabase_env_the_chart_endpoints_are_503_and_validate_still_works(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("SUPABASE_URL", raising=False)
    monkeypatch.delenv("SUPABASE_SERVICE_ROLE_KEY", raising=False)
    client, cid = TestClient(app), str(uuid.uuid4())
    r = client.put(f"/charts/{cid}", json=body(cid), headers=bearer("anything"))
    assert r.status_code == 503 and "SUPABASE_URL" in r.json()["detail"]
    r = client.post("/charts/validate", json=body(cid)["chart"])
    assert r.status_code == 200 and r.json()["valid"] is True


def test_service_key_never_appears_in_a_response(db, signer, monkeypatch: pytest.MonkeyPatch) -> None:
    """A storage failure is reported by status alone."""
    def broken(request: httpx.Request) -> httpx.Response:
        return httpx.Response(500, text=f"boom {request.headers['apikey']}")

    app.dependency_overrides[get_storage] = lambda: ChartStorage(f"{PROJECT}/rest/v1", SERVICE_KEY, transport=httpx.MockTransport(broken))
    cid = str(uuid.uuid4())
    r = TestClient(app).put(f"/charts/{cid}", json=body(cid), headers=bearer(signer()))
    assert r.status_code == 502 and SERVICE_KEY not in r.text
