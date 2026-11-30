"""Token verification (M2-19): a key pair made here, a fake JWKS served by a monkeypatched fetch, and every way a token can be wrong."""

from __future__ import annotations

import json
import time
from pathlib import Path
from typing import Any

import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import rsa
from fastapi import FastAPI
from fastapi.testclient import TestClient
from jwt.algorithms import RSAAlgorithm

from barline_api import auth
from barline_api.auth import AuthError, CurrentUser, verify_token
from barline_api.main import app
from barline_api.settings import settings

PROJECT = "https://project.supabase.co"
ISSUER = f"{PROJECT}/auth/v1"
USER = "aaaaaaaa-0000-0000-0000-000000000001"


@pytest.fixture
def keypair():
    private = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    return private, private.public_key()


@pytest.fixture
def jwks(keypair, monkeypatch: pytest.MonkeyPatch):
    """A fake key set for the project, served to the cache by a fake fetch; counts fetches."""
    _, public = keypair
    entry: dict[str, Any] = dict(RSAAlgorithm.to_jwk(public, as_dict=True), kid="key-1", alg="RS256", use="sig")
    served = {"keys": [entry], "fetches": 0}

    def fake_fetch(url: str) -> dict[str, Any]:
        assert url == f"{ISSUER}/.well-known/jwks.json"
        served["fetches"] += 1
        return {"keys": served["keys"]}

    monkeypatch.setattr(auth, "fetch_jwks", fake_fetch)
    auth.reset_jwks_caches()
    monkeypatch.setenv("SUPABASE_URL", PROJECT)
    monkeypatch.delenv("SUPABASE_JWT_SECRET", raising=False)
    yield served
    auth.reset_jwks_caches()


def make_token(private, *, kid="key-1", issuer=ISSUER, audience="authenticated", sub=USER, expires_in=3600, alg="RS256", key=None) -> str:
    now = int(time.time())
    claims = {"sub": sub, "iss": issuer, "aud": audience, "iat": now, "exp": now + expires_in, "role": "authenticated"}
    return jwt.encode(claims, key or private, algorithm=alg, headers={"kid": kid} if kid else None)


def test_valid_token_yields_the_user_id_and_the_key_set_is_fetched_once(keypair, jwks) -> None:
    private, _ = keypair
    assert verify_token(make_token(private)) == USER
    assert verify_token(make_token(private)) == USER
    assert jwks["fetches"] == 1


def test_expired_token_is_refused(keypair, jwks) -> None:
    private, _ = keypair
    with pytest.raises(AuthError, match="expired"):
        verify_token(make_token(private, expires_in=-60))


def test_wrong_issuer_is_refused(keypair, jwks) -> None:
    private, _ = keypair
    with pytest.raises(AuthError, match="another project"):
        verify_token(make_token(private, issuer="https://other.supabase.co/auth/v1"))


def test_wrong_audience_is_refused(keypair, jwks) -> None:
    private, _ = keypair
    with pytest.raises(AuthError, match="another audience"):
        verify_token(make_token(private, audience="anon"))


def test_bad_signature_is_refused(keypair, jwks) -> None:
    private, _ = keypair
    other = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    with pytest.raises(AuthError, match="could not be verified"):
        verify_token(make_token(other))  # signed by a key the project does not publish, under the published kid
    with pytest.raises(AuthError, match="does not publish"):
        verify_token(make_token(private, kid="key-9"))
    with pytest.raises(AuthError, match="not a valid token"):
        verify_token("not.a.token")


def test_unknown_key_id_refetches_once_the_floor_has_passed_so_rotation_needs_no_deploy(keypair, jwks) -> None:
    private, _ = keypair
    assert verify_token(make_token(private)) == USER
    rotated = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    entry = dict(RSAAlgorithm.to_jwk(rotated.public_key(), as_dict=True), kid="key-2", alg="RS256", use="sig")
    jwks["keys"].append(entry)
    cache = auth.jwks_cache(f"{ISSUER}/.well-known/jwks.json")
    # Straight after a fetch the new id waits: the id comes from the unverified header, so anyone can write one.
    with pytest.raises(AuthError, match="does not publish"):
        verify_token(make_token(rotated, kid="key-2"))
    assert jwks["fetches"] == 1
    # Once the floor has passed the rotation is picked up, with no deploy and nothing to configure, and
    # being refused inside the window does not strand the id: the floor is the only thing holding it.
    cache.fetched_at -= auth.UNKNOWN_KID_FLOOR_SECONDS
    assert verify_token(make_token(rotated, kid="key-2")) == USER
    assert jwks["fetches"] == 2


def test_made_up_key_ids_cannot_call_the_auth_server_at_the_senders_rate(jwks) -> None:
    """The finding this floor answers: one refetch per floor however many unknown ids arrive."""
    now = [1000.0]
    cache = auth.JwksCache(f"{ISSUER}/.well-known/jwks.json", clock=lambda: now[0])
    for i in range(50):
        with pytest.raises(AuthError, match="does not publish"):
            cache.key_for(f"made-up-{i}")
        now[0] += 0.1
    assert jwks["fetches"] == 1  # the first one, when nothing was cached at all
    now[0] += auth.UNKNOWN_KID_FLOOR_SECONDS
    with pytest.raises(AuthError, match="does not publish"):
        cache.key_for("made-up-later")
    assert jwks["fetches"] == 2


def test_hs256_secret_is_used_when_set_and_jwks_still_preferred_for_signed_keys(keypair, jwks, monkeypatch: pytest.MonkeyPatch) -> None:
    private, _ = keypair
    secret = "a-shared-secret-for-the-test-only-not-a-real-one"
    with pytest.raises(AuthError, match="shared secret"):
        verify_token(make_token(private, kid=None, alg="HS256", key=secret))
    monkeypatch.setenv("SUPABASE_JWT_SECRET", secret)
    assert verify_token(make_token(private, kid=None, alg="HS256", key=secret)) == USER
    with pytest.raises(AuthError):
        verify_token(make_token(private, kid=None, alg="HS256", key="another-secret"))
    assert verify_token(make_token(private)) == USER  # RS256 still goes to the JWKS


def test_unsigned_and_odd_algorithms_are_refused(keypair, jwks) -> None:
    now = int(time.time())
    claims = {"sub": USER, "iss": ISSUER, "aud": "authenticated", "iat": now, "exp": now + 60}
    unsigned = jwt.encode(claims, key=None, algorithm="none")
    with pytest.raises(AuthError, match="algorithm"):
        verify_token(unsigned)
    with pytest.raises(AuthError, match="names no signing key"):
        verify_token(make_token(keypair[0], kid=None))


def test_unconfigured_api_refuses_every_token(monkeypatch: pytest.MonkeyPatch, keypair) -> None:
    monkeypatch.delenv("SUPABASE_URL", raising=False)
    assert not settings().auth_configured
    with pytest.raises(AuthError, match="not configured"):
        verify_token(make_token(keypair[0]))


# The dependency on a route ----------------------------------------------------

guarded = FastAPI()


@guarded.get("/whoami")
def whoami(user_id: CurrentUser) -> dict[str, str]:
    return {"user": user_id}


def test_dependency_answers_401_with_a_bearer_challenge(keypair, jwks) -> None:
    private, _ = keypair
    client = TestClient(guarded)
    r = client.get("/whoami")
    assert r.status_code == 401 and r.headers["www-authenticate"] == "Bearer"
    assert r.json()["detail"] == "Sign in to do that."
    r = client.get("/whoami", headers={"Authorization": "Basic abc"})
    assert r.status_code == 401
    r = client.get("/whoami", headers={"Authorization": f"Bearer {make_token(private, expires_in=-1)}"})
    assert r.status_code == 401 and "expired" in r.json()["detail"]
    r = client.get("/whoami", headers={"Authorization": f"Bearer {make_token(private)}"})
    assert r.status_code == 200 and r.json() == {"user": USER}


def test_dependency_is_503_not_401_when_the_api_has_no_project(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("SUPABASE_URL", raising=False)
    r = TestClient(guarded).get("/whoami", headers={"Authorization": "Bearer whatever"})
    assert r.status_code == 503


def a_valid_chart() -> dict:
    fixture = Path(__file__).resolve().parents[3] / "packages" / "chart-schema" / "fixtures" / "teacher-beats.chart.json"
    return json.loads(fixture.read_text())


def test_health_and_validation_need_no_token_where_there_is_no_project(monkeypatch: pytest.MonkeyPatch) -> None:
    """An API run with no environment set, which is the tour and the contributing steps, asks for nothing."""
    monkeypatch.delenv("SUPABASE_URL", raising=False)
    client = TestClient(app)
    assert client.get("/health").status_code == 200
    r = client.post("/charts/validate", json=a_valid_chart())
    assert r.status_code == 200 and r.json()["valid"] is True


def test_validation_needs_a_token_where_there_is_a_project(keypair, jwks) -> None:
    """M3-112: the deployed API has a project, so validate is not compute anyone can spend."""
    private, _ = keypair
    client = TestClient(app)
    r = client.post("/charts/validate", json=a_valid_chart())
    assert r.status_code == 401 and r.headers["www-authenticate"] == "Bearer"
    r = client.post("/charts/validate", json=a_valid_chart(), headers={"Authorization": f"Bearer {make_token(private, expires_in=-1)}"})
    assert r.status_code == 401 and "expired" in r.json()["detail"]
    r = client.post("/charts/validate", json=a_valid_chart(), headers={"Authorization": f"Bearer {make_token(private)}"})
    assert r.status_code == 200 and r.json()["valid"] is True


def test_health_still_needs_no_token_where_there_is_a_project(jwks) -> None:
    """The one endpoint a platform check calls, and it says nothing a caller could not guess."""
    assert TestClient(app).get("/health").status_code == 200
