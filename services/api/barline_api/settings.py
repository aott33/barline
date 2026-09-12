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
- GITHUB_FEEDBACK_TOKEN: secret. A fine-grained GitHub token limited to the
  repository below with issues read and write, and nothing else. Lets the
  API file a report from the app as an issue. Lives only in the API's Vercel
  project environment, like the service role key.
- GITHUB_FEEDBACK_REPO: owner/name of the repository reports are filed in.
  Defaults to the main repository.
- BARLINE_PHOTO_MODEL_KEY: secret. The key the photo reader calls the model
  API with (M3-121). Held here like the service role key: the API's Vercel
  project environment only, never the web app's, never the repo. Passed to
  the SDK client explicitly, so no key is ever picked up from the
  environment by another name.
- BARLINE_PHOTO_ALLOWED_USERS: comma-separated auth user ids (uuids) that
  may use photo import while it is tested. The one place the list lives; an
  id is never written in the repo, and the startup log says how many there
  are, never which. Anything that is not a uuid is dropped.
- BARLINE_PHOTO_MAX_COST_CENTS: optional. The most one photo reading may cost
  before the API refuses to hand it over. Defaults to 25.
- BARLINE_PHOTO_DAILY_CALLS: optional. The most readings one account may ask
  for in 24 hours. Defaults to 40, which is more sheets than a teacher
  photographs in a day and few enough that a leaked token is not a bill.
- BARLINE_PHOTO_EFFORT: optional. How hard the reader is asked to think:
  low, medium or high. Defaults to medium. The model thinks by default and
  spends that thinking from the same ceiling it writes the grid into, so this
  trades accuracy on a hard sheet against the risk of a long sheet being cut
  off. Anything else falls back to the default. Sweep it on real sheets with
  the benchmark rather than arguing it.
- BARLINE_PHOTO_DAILY_CENTS: optional. The most one account's readings may
  cost in 24 hours. Defaults to 200. A typical sheet costs about 4 cents and
  the per-call cap refuses anything over 25, so this is the brake that binds
  on a day of dense sheets rather than the count above. Raise it in the
  project's environment rather than in the code.
"""

from __future__ import annotations

import os
import uuid
from dataclasses import dataclass

from barline_api.photo.reader import DEFAULT_EFFORT, EFFORT_LEVELS

DEFAULT_ALLOWED_ORIGINS = ("https://barline.io",)
DEFAULT_FEEDBACK_REPO = "aott33/barline"
DEFAULT_PHOTO_MAX_COST_CENTS = 25
DEFAULT_PHOTO_DAILY_CALLS = 40
DEFAULT_PHOTO_DAILY_CENTS = 200


@dataclass(frozen=True)
class Settings:
    supabase_url: str | None
    service_role_key: str | None
    jwt_secret: str | None
    allowed_origins: tuple[str, ...]
    github_token: str | None
    github_repo: str
    photo_model_key: str | None
    photo_allowed_users: frozenset[str]
    photo_max_cost_cents: int
    photo_daily_calls: int
    photo_daily_cents: int
    photo_effort: str

    @property
    def photo_configured(self) -> bool:
        """A sheet can be read: the model key is set and at least one account is allowed to ask."""
        return self.photo_model_key is not None and bool(self.photo_allowed_users)

    @property
    def feedback_configured(self) -> bool:
        """Reports from the app can be filed: the GitHub token is set."""
        return self.github_token is not None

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


def _user_ids(raw: str | None) -> frozenset[str]:
    """The uuids in a comma-separated list, in the canonical spelling the token check produces; anything else is dropped."""
    out: set[str] = set()
    for part in (raw or "").split(","):
        try:
            out.add(str(uuid.UUID(part.strip())))
        except ValueError:
            continue
    return frozenset(out)


def _positive(raw: str | None, default: int) -> int:
    """A whole number above zero, or the default: a cap set to nonsense is the default cap, never no cap."""
    try:
        value = int(raw) if raw else default
    except ValueError:
        return default
    return value if value > 0 else default


def _effort(raw: str | None) -> str:
    """One of the reader's effort levels, or the default: a typo is the default, never a level nobody meant."""
    value = (raw or "").strip().lower()
    return value if value in EFFORT_LEVELS else DEFAULT_EFFORT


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
        github_token=_value("GITHUB_FEEDBACK_TOKEN"),
        github_repo=_value("GITHUB_FEEDBACK_REPO") or DEFAULT_FEEDBACK_REPO,
        photo_model_key=_value("BARLINE_PHOTO_MODEL_KEY"),
        photo_allowed_users=_user_ids(_value("BARLINE_PHOTO_ALLOWED_USERS")),
        photo_max_cost_cents=_positive(_value("BARLINE_PHOTO_MAX_COST_CENTS"), DEFAULT_PHOTO_MAX_COST_CENTS),
        photo_daily_calls=_positive(_value("BARLINE_PHOTO_DAILY_CALLS"), DEFAULT_PHOTO_DAILY_CALLS),
        photo_daily_cents=_positive(_value("BARLINE_PHOTO_DAILY_CENTS"), DEFAULT_PHOTO_DAILY_CENTS),
        photo_effort=_effort(_value("BARLINE_PHOTO_EFFORT")),
    )


def describe(s: Settings) -> str:
    """One line for the startup log saying what is configured. Names only, never values."""
    return (
        f"auth {'on' if s.auth_configured else 'off (SUPABASE_URL unset)'}, "
        f"chart storage {'on' if s.storage_configured else 'off (SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY unset)'}, "
        f"token secret {'set' if s.jwt_secret else 'unset (signing keys from the project JWKS)'}, "
        f"reports {'on' if s.feedback_configured else 'off (GITHUB_FEEDBACK_TOKEN unset)'}, "
        f"photo import {photo_line(s)}"
    )


def photo_line(s: Settings) -> str:
    """How many accounts may read a sheet, never which. The count is the one fact worth a log line and the ids are the one thing that must never be in one."""
    if not s.photo_configured:
        return "off (BARLINE_PHOTO_MODEL_KEY or BARLINE_PHOTO_ALLOWED_USERS unset)"
    n = len(s.photo_allowed_users)
    return f"on for {n} account{'' if n == 1 else 's'}"
