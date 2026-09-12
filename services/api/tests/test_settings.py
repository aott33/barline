"""The photo import settings (M3-121): the allow list is uuids or nothing, and the log says how many, never which."""

from __future__ import annotations

import pytest

from barline_api.photo.reader import DEFAULT_EFFORT, EFFORT_LEVELS
from barline_api.settings import (
    DEFAULT_PHOTO_DAILY_CALLS,
    DEFAULT_PHOTO_DAILY_CENTS,
    DEFAULT_PHOTO_MAX_COST_CENTS,
    describe,
    photo_line,
    settings,
)

USER_A = "aaaaaaaa-0000-0000-0000-000000000001"
USER_B = "bbbbbbbb-0000-0000-0000-000000000002"


def test_the_allow_list_keeps_uuids_and_drops_everything_else(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("BARLINE_PHOTO_ALLOWED_USERS", f" {USER_A} ,not-an-id,{USER_B.upper()},,not-an-address")
    assert settings().photo_allowed_users == frozenset({USER_A, USER_B})


def test_photo_import_is_off_without_the_key_or_the_list(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("BARLINE_PHOTO_MODEL_KEY", raising=False)
    monkeypatch.setenv("BARLINE_PHOTO_ALLOWED_USERS", USER_A)
    assert settings().photo_configured is False
    monkeypatch.setenv("BARLINE_PHOTO_MODEL_KEY", "model-key-for-tests-only")
    monkeypatch.delenv("BARLINE_PHOTO_ALLOWED_USERS", raising=False)
    assert settings().photo_configured is False
    monkeypatch.setenv("BARLINE_PHOTO_ALLOWED_USERS", USER_A)
    assert settings().photo_configured is True


def test_the_startup_line_counts_accounts_and_never_names_one(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("BARLINE_PHOTO_MODEL_KEY", "model-key-for-tests-only")
    monkeypatch.setenv("BARLINE_PHOTO_ALLOWED_USERS", f"{USER_A},{USER_B}")
    line = describe(settings())
    assert "photo import on for 2 accounts" in line
    assert USER_A not in line and USER_B not in line and "model-key-for-tests-only" not in line
    monkeypatch.setenv("BARLINE_PHOTO_ALLOWED_USERS", USER_A)
    assert photo_line(settings()) == "on for 1 account"
    monkeypatch.delenv("BARLINE_PHOTO_MODEL_KEY", raising=False)
    assert photo_line(settings()).startswith("off")


def test_the_cost_cap_has_a_default_and_refuses_nonsense(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("BARLINE_PHOTO_MAX_COST_CENTS", raising=False)
    assert settings().photo_max_cost_cents == DEFAULT_PHOTO_MAX_COST_CENTS
    monkeypatch.setenv("BARLINE_PHOTO_MAX_COST_CENTS", "40")
    assert settings().photo_max_cost_cents == 40
    for bad in ("0", "-5", "many"):
        monkeypatch.setenv("BARLINE_PHOTO_MAX_COST_CENTS", bad)
        assert settings().photo_max_cost_cents == DEFAULT_PHOTO_MAX_COST_CENTS


def test_the_daily_caps_have_defaults_and_refuse_nonsense(monkeypatch: pytest.MonkeyPatch) -> None:
    """A cap set to nothing, to zero or to a word is the default cap. There is no way to spell 'no cap'."""
    for name, default, field in (
        ("BARLINE_PHOTO_DAILY_CALLS", DEFAULT_PHOTO_DAILY_CALLS, "photo_daily_calls"),
        ("BARLINE_PHOTO_DAILY_CENTS", DEFAULT_PHOTO_DAILY_CENTS, "photo_daily_cents"),
    ):
        monkeypatch.delenv(name, raising=False)
        assert getattr(settings(), field) == default
        monkeypatch.setenv(name, "7")
        assert getattr(settings(), field) == 7
        for bad in ("0", "-5", "lots", ""):
            monkeypatch.setenv(name, bad)
            assert getattr(settings(), field) == default


def test_the_effort_is_one_of_three_and_a_typo_is_the_default(monkeypatch: pytest.MonkeyPatch) -> None:
    """Nobody should be able to spell their way into a level the reader was never measured at."""
    monkeypatch.delenv("BARLINE_PHOTO_EFFORT", raising=False)
    assert settings().photo_effort == DEFAULT_EFFORT
    for level in EFFORT_LEVELS:
        monkeypatch.setenv("BARLINE_PHOTO_EFFORT", level.upper() + " ")
        assert settings().photo_effort == level
    for bad in ("max", "xhigh", "hard", ""):
        monkeypatch.setenv("BARLINE_PHOTO_EFFORT", bad)
        assert settings().photo_effort == DEFAULT_EFFORT
