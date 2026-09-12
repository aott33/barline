"""The paid flag (M3-52.2): the token's own answer, no row meaning free, and a read that failed never meaning false."""

from __future__ import annotations

import time
from typing import Any
from urllib.parse import parse_qs

import httpx
import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import rsa
from fastapi.testclient import TestClient
from jwt.algorithms import RSAAlgorithm

from barline_api import auth
from barline_api.account import get_entitlements
from barline_api.entitlements import EntitlementStorage
from barline_api.main import app

PROJECT = "https://project.supabase.co"
ISSUER = f"{PROJECT}/auth/v1"
USER_A = "aaaaaaaa-0000-0000-0000-000000000001"
USER_B = "bbbbbbbb-0000-0000-0000-000000000002"
SERVICE_KEY = "service-role-key-for-tests-only"


class FakeEntitlements:
    """Enough of PostgREST for one filtered read. Records every request."""

    def __init__(self, rows: dict[str, bool] | None = None) -> None:
        self.rows = rows or {}
        self.requests: list[Any] = []
        self.fails_with: int | None = None

    def transport(self) -> httpx.MockTransport:
        return httpx.MockTransport(self.handle)

    def handle(self, request: httpx.Request) -> httpx.Response:
        self.requests.append(request)
        assert request.headers["apikey"] == SERVICE_KEY
        assert request.url.path == "/rest/v1/entitlements"
        if self.fails_with:
            return httpx.Response(self.fails_with, json={"message": "no"})
        owner = parse_qs(request.url.query.decode())["user_id"][0].removeprefix("eq.")
        return httpx.Response(200, json=[{"paid": self.rows[owner]}] if owner in self.rows else [])


@pytest.fixture
def signer(monkeypatch: pytest.MonkeyPatch):
    private = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    entry = dict(RSAAlgorithm.to_jwk(private.public_key(), as_dict=True), kid="k1", alg="RS256", use="sig")
    monkeypatch.setattr(auth, "fetch_jwks", lambda url: {"keys": [entry]})
    auth.reset_jwks_caches()
    monkeypatch.setenv("SUPABASE_URL", PROJECT)
    monkeypatch.setenv("SUPABASE_SERVICE_ROLE_KEY", SERVICE_KEY)

    def token(sub: str = USER_A) -> str:
        now = int(time.time())
        claims = {"sub": sub, "iss": ISSUER, "aud": "authenticated", "iat": now, "exp": now + 3600}
        return jwt.encode(claims, private, algorithm="RS256", headers={"kid": "k1"})

    yield token
    auth.reset_jwks_caches()
    app.dependency_overrides.pop(get_entitlements, None)


def use(fake: FakeEntitlements) -> None:
    app.dependency_overrides[get_entitlements] = lambda: EntitlementStorage(f"{PROJECT}/rest/v1", SERVICE_KEY, transport=fake.transport())


def bearer(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def test_the_answer_is_for_the_token_and_no_row_is_free(signer) -> None:
    fake = FakeEntitlements({USER_B: True})
    use(fake)
    client = TestClient(app)
    # A has no row at all, which is the free answer and writes nothing anywhere.
    r = client.get("/account/entitlement", headers=bearer(signer(USER_A)))
    assert r.status_code == 200 and r.json() == {"paid": False}
    # The account asked about is the token's, and it is in the filter rather than anything the caller sent.
    assert parse_qs(fake.requests[0].url.query.decode())["user_id"] == [f"eq.{USER_A}"]
    assert all(q.method == "GET" for q in fake.requests)


def test_a_paying_account_is_told_so_and_nothing_else(signer) -> None:
    use(FakeEntitlements({USER_A: True}))
    r = TestClient(app).get("/account/entitlement", headers=bearer(signer()))
    assert r.status_code == 200 and r.json() == {"paid": True}
    # Not the source, not when it changed, not the id: one screen sentence needs one boolean.
    assert set(r.json()) == {"paid"}


def test_a_row_that_says_false_is_free(signer) -> None:
    use(FakeEntitlements({USER_A: False}))
    r = TestClient(app).get("/account/entitlement", headers=bearer(signer()))
    assert r.status_code == 200 and r.json() == {"paid": False}


def test_no_token_is_no_answer(signer) -> None:
    use(FakeEntitlements({USER_A: True}))
    assert TestClient(app).get("/account/entitlement").status_code == 401


def test_a_read_that_failed_is_never_a_false(signer) -> None:
    """The story that enforces a number has to tell 'this account is free' from 'we could not ask'."""
    fake = FakeEntitlements({USER_A: True})
    fake.fails_with = 500
    use(fake)
    r = TestClient(app).get("/account/entitlement", headers=bearer(signer()))
    assert r.status_code == 502
    assert "paid" not in r.text


def test_without_a_database_it_says_it_is_not_set_up(signer, monkeypatch: pytest.MonkeyPatch) -> None:
    app.dependency_overrides.pop(get_entitlements, None)
    monkeypatch.delenv("SUPABASE_SERVICE_ROLE_KEY", raising=False)
    r = TestClient(app).get("/account/entitlement", headers=bearer(signer()))
    assert r.status_code == 503 and "not configured" in r.json()["detail"]
