"""Server settings, read from the environment.

Every value is optional at import time so the validation endpoint and the
tests run with no environment at all; the endpoints that need Supabase ask
for `require_supabase()` and answer 503 when it is not configured. Values are
read on each call (cheap, and tests change them), and nothing here is ever
logged: the service role key in particular must never appear in a log line,
an error message or a response.

Variables:

- SUPABASE_URL: the project URL, public. The JWT issuer is `{url}/auth/v1`
  and the JWKS lives at `{url}/auth/v1/.well-known/jwks.json`.
- SUPABASE_SERVICE_ROLE_KEY: secret. Lets the API write the charts table on
  behalf of the user named in the verified token. Lives only in the API's
  Vercel project environment, never in the web app's and never in the repo.
- SUPABASE_JWT_SECRET: optional, secret. Older projects sign access tokens
  with a shared HS256 secret instead of publishing signing keys; set it only
  for such a project. When both are possible the JWKS is preferred.
- BARLINE_ALLOWED_ORIGINS: comma-separated browser origins allowed by CORS.
  Defaults to the production app alone.
"""

from __future__ import annotations

import os
from dataclasses import dataclass

DEFAULT_ALLOWED_ORIGINS = ("https://barline.io",)


@dataclass(frozen=True)
class Settings:
    supabase_url: str | None
    service_role_key: str | None
    jwt_secret: str | None
    allowed_origins: tuple[str, ...]

    @property
    def jwt_issuer(self) -> str | None:
        return f"{self.supabase_url}/auth/v1" if self.supabase_url else None

    @property
    def jwks_url(self) -> str | None:
        return f"{self.supabase_url}/auth/v1/.well-known/jwks.json" if self.supabase_url else None

    @property
    def rest_url(self) -> str | None:
        return f"{self.supabase_url}/rest/v1" if self.supabase_url else None

    @property
    def auth_configured(self) -> bool:
        """Tokens can be verified: the issuer is known, and signing keys can be fetched or the secret is set."""
        return self.supabase_url is not None

    @property
    def storage_configured(self) -> bool:
        """Charts can be written: the URL and the service role key are both set."""
        return self.supabase_url is not None and self.service_role_key is not None


def _value(name: str) -> str | None:
    raw = os.environ.get(name, "").strip()
    return raw or None


def settings() -> Settings:
    """The settings as the environment has them right now."""
    url = _value("SUPABASE_URL")
    origins_raw = _value("BARLINE_ALLOWED_ORIGINS")
    origins = tuple(o.strip() for o in origins_raw.split(",") if o.strip()) if origins_raw else DEFAULT_ALLOWED_ORIGINS
    return Settings(
        supabase_url=url.rstrip("/") if url else None,
        service_role_key=_value("SUPABASE_SERVICE_ROLE_KEY"),
        jwt_secret=_value("SUPABASE_JWT_SECRET"),
        allowed_origins=origins,
    )


def describe(s: Settings) -> str:
    """One line for the startup log saying what is configured. Names only, never values."""
    return (
        f"auth {'on' if s.auth_configured else 'off (SUPABASE_URL unset)'}, "
        f"chart storage {'on' if s.storage_configured else 'off (SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY unset)'}, "
        f"token secret {'set' if s.jwt_secret else 'unset (signing keys from the project JWKS)'}"
    )
