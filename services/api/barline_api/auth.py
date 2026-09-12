"""Supabase token verification (M2-19).

A signed-in browser sends its Supabase access token as a bearer token. The
API checks the signature against the project's published signing keys (the
JWKS at `{SUPABASE_URL}/auth/v1/.well-known/jwks.json`), the issuer
(`{SUPABASE_URL}/auth/v1`), the audience (`authenticated`) and the expiry,
and takes the user id from `sub`. Keys are fetched once and cached, with a
refetch when an unknown key id arrives, so a key rotation needs no deploy.
That refetch has a floor on it (`UNKNOWN_KID_FLOOR_SECONDS`), because the id
is read from the unverified header: without one, anyone could make the API
call the auth server as fast as they could send made-up ids.

Older projects sign tokens with a shared HS256 secret instead; when
SUPABASE_JWT_SECRET is set, an HS256 token is checked against it. A token
signed with an asymmetric key is always checked against the JWKS, so a
project that has moved to signing keys keeps working with the secret still
set.

`require_user` is the FastAPI dependency: 401 on a missing, malformed,
expired, wrongly issued, wrongly addressed or badly signed token. Endpoints
that work without a token (the catalogue) simply do not depend on it.
`require_user_where_there_are_users` is the middle case: a token where the API
has a project to check one against, and none where it has not.
"""

from __future__ import annotations

import time
import uuid
from typing import Annotated, Any

import httpx
import jwt
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from jwt import PyJWK

from barline_api.settings import Settings, settings

JWT_AUDIENCE = "authenticated"
"""Supabase access tokens for signed-in users carry this audience."""

JWKS_ALGORITHMS = ("RS256", "ES256")
"""Algorithms a published signing key may use; anything else is refused."""

SECRET_ALGORITHM = "HS256"

JWKS_TTL_SECONDS = 600
"""How long a fetched key set is trusted before the next request refetches it."""

UNKNOWN_KID_FLOOR_SECONDS = 30
"""
The shortest gap between two fetches made because a key id was unknown.

An unknown id is either a rotation to follow or a made-up id, and the two are
indistinguishable from the header alone, which anyone can write. Without a
floor the second case turns an unauthenticated request into a call to the auth
server at the sender's rate, and every one of those requests waits on the fetch
before it can answer 401. With one, a rotation is picked up within the floor
rather than instantly, which costs nothing: a rotation is rare and the tokens
it signs are refused for at most this long.
"""


class AuthError(Exception):
    """The token was refused; the message is safe to show a client."""


def fetch_jwks(url: str) -> dict[str, Any]:
    """Fetches the key set. Tests replace this with a function returning a fake set."""
    reply = httpx.get(url, timeout=5.0)
    reply.raise_for_status()
    return reply.json()


class JwksCache:
    """The project's signing keys by key id, refetched when stale or when an unknown id arrives."""

    def __init__(self, url: str, ttl: float = JWKS_TTL_SECONDS, clock=time.monotonic, floor: float = UNKNOWN_KID_FLOOR_SECONDS) -> None:
        self.url = url
        self.ttl = ttl
        self.clock = clock
        self.floor = floor
        self.keys: dict[str, PyJWK] = {}
        self.fetched_at: float | None = None

    def refresh(self) -> None:
        data = fetch_jwks(self.url)
        keys: dict[str, PyJWK] = {}
        for entry in data.get("keys", []):
            kid = entry.get("kid")
            if not kid or (entry.get("alg", "") not in JWKS_ALGORITHMS and entry.get("kty") not in ("RSA", "EC")):
                continue
            try:
                keys[kid] = PyJWK(entry)
            except jwt.PyJWTError:
                continue
        self.keys = keys
        self.fetched_at = self.clock()

    def key_for(self, kid: str) -> PyJWK:
        now = self.clock()
        if self.fetched_at is None or now - self.fetched_at > self.ttl:
            self.refresh()
        elif kid not in self.keys and now - self.fetched_at >= self.floor:
            # An id the set does not carry: worth one fetch, and not more often than the floor. Remembering
            # which ids were missing would buy nothing, since the floor caps fetches whatever id arrives,
            # and it would strand a rotated id that first arrived inside a window until the whole set aged out.
            self.refresh()
        try:
            return self.keys[kid]
        except KeyError:
            raise AuthError("The token was signed with a key this project does not publish.") from None


_caches: dict[str, JwksCache] = {}


def jwks_cache(url: str) -> JwksCache:
    cache = _caches.get(url)
    if cache is None:
        cache = _caches[url] = JwksCache(url)
    return cache


def reset_jwks_caches() -> None:
    """For tests: forget every fetched key set."""
    _caches.clear()


def verify_token(token: str, s: Settings | None = None) -> str:
    """The user id (`sub`) of a valid token. Raises AuthError otherwise."""
    s = s or settings()
    if not s.auth_configured:
        raise AuthError("The API is not configured to verify sign-ins.")
    try:
        header = jwt.get_unverified_header(token)
    except jwt.PyJWTError:
        raise AuthError("That is not a valid token.") from None
    alg = header.get("alg")
    if alg in JWKS_ALGORITHMS:
        kid = header.get("kid")
        if not kid:
            raise AuthError("The token names no signing key.")
        try:
            key = jwks_cache(s.jwks_url or "").key_for(kid)
        except (httpx.HTTPError, ValueError) as e:
            raise AuthError(f"The project's signing keys could not be fetched ({e.__class__.__name__}).") from None
        signing_key: Any = key.key
    elif alg == SECRET_ALGORITHM:
        if not s.jwt_secret:
            raise AuthError("The token uses a shared secret this API does not have.")
        signing_key = s.jwt_secret
    else:
        raise AuthError("The token uses an algorithm this API does not accept.")
    try:
        claims = jwt.decode(
            token,
            signing_key,
            algorithms=[alg],
            audience=JWT_AUDIENCE,
            issuer=s.jwt_issuer,
            options={"require": ["exp", "sub", "iss", "aud"]},
        )
    except jwt.ExpiredSignatureError:
        raise AuthError("The sign-in has expired. Sign in again.") from None
    except jwt.InvalidIssuerError:
        raise AuthError("The token was issued for another project.") from None
    except jwt.InvalidAudienceError:
        raise AuthError("The token was issued for another audience.") from None
    except jwt.PyJWTError:
        raise AuthError("The token could not be verified.") from None
    sub = claims.get("sub")
    if not isinstance(sub, str) or not sub:
        raise AuthError("The token names no user.")
    # The user id goes into a PostgREST filter, so it is a uuid or nothing.
    try:
        return str(uuid.UUID(sub))
    except ValueError:
        raise AuthError("The token names no user.") from None


_bearer = HTTPBearer(auto_error=False)


def _unauthorized(message: str) -> HTTPException:
    return HTTPException(status.HTTP_401_UNAUTHORIZED, message, headers={"WWW-Authenticate": "Bearer"})


def require_user(credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(_bearer)]) -> str:
    """The signed-in user's id, or 401. Endpoints that need a user depend on this."""
    if credentials is None or credentials.scheme.lower() != "bearer" or not credentials.credentials:
        raise _unauthorized("Sign in to do that.")
    s = settings()
    if not s.auth_configured:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "The API is not configured for accounts (SUPABASE_URL unset).")
    try:
        return verify_token(credentials.credentials, s)
    except AuthError as e:
        raise _unauthorized(str(e)) from None


CurrentUser = Annotated[str, Depends(require_user)]


def require_user_where_there_are_users(credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(_bearer)]) -> str | None:
    """The signed-in user's id where the API has a project, None where it has none (M3-112).

    For an endpoint that is a tool rather than a feature. The deployed API is
    configured for accounts, so there it asks for a token like everything else
    and stops being compute anyone can spend. An API run with no environment
    set, which is how the tour, the contributing steps and the README run it,
    has nobody to ask, so it asks for nothing and those still work as written.
    """
    if not settings().auth_configured:
        return None
    return require_user(credentials)


MaybeCurrentUser = Annotated[str | None, Depends(require_user_where_there_are_users)]


def require_photo_user(user_id: CurrentUser) -> str:
    """The signed-in user's id when photo import is on for that account (M3-121), else the answer an unknown route gets.

    The gate is the allow list in the API's own environment and nothing in the
    request: the id is the verified token's, so a body cannot name another
    account, and the list is read on every call so widening it needs no
    deploy. A signed-in user off the list gets a plain 404 with the body
    FastAPI gives a path that does not exist; the route's existence is in the
    web bundle anyway, and what is kept is the list. A missing or bad token is
    still 401, as on every user endpoint. A listed user while the model key is
    unset gets past this and meets the route's 503, so a misconfiguration is
    visible to the one person testing it and to nobody else.
    """
    if user_id not in settings().photo_allowed_users:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Not Found")
    return user_id


PhotoUser = Annotated[str, Depends(require_photo_user)]
