"""The schema location can be overridden for containers, and a missing schema fails at startup with a clear message."""

import json

import pytest
from fastapi.testclient import TestClient

from barline_api.chart import validate as v
from barline_api.main import app, check_schema


@pytest.fixture(autouse=True)
def fresh_cache():
    """Each test sees the schema loaded from scratch, and leaves nothing cached for the next one."""
    v.schema_validator.cache_clear()
    yield
    v.schema_validator.cache_clear()


def test_default_path_is_the_monorepo_schema(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv(v.SCHEMA_PATH_ENV, raising=False)
    assert v.schema_path() == v.DEFAULT_SCHEMA_PATH
    assert v.DEFAULT_SCHEMA_PATH.is_file()
    monkeypatch.setenv(v.SCHEMA_PATH_ENV, "   ")
    assert v.schema_path() == v.DEFAULT_SCHEMA_PATH


def test_env_override_points_at_another_copy(tmp_path, monkeypatch: pytest.MonkeyPatch) -> None:
    copy = tmp_path / "schema" / "barline-chart.schema.json"
    copy.parent.mkdir()
    copy.write_text(v.DEFAULT_SCHEMA_PATH.read_text())
    monkeypatch.setenv(v.SCHEMA_PATH_ENV, str(copy))
    assert v.schema_path() == copy.resolve()
    check_schema()
    assert v.schema_validator().schema["$defs"]["drum"]["enum"]
    with TestClient(app) as client:
        assert client.get("/health").json() == {"status": "ok", "schema": str(copy.resolve())}


def test_missing_schema_fails_fast_with_the_path_in_the_message(tmp_path, monkeypatch: pytest.MonkeyPatch) -> None:
    missing = tmp_path / "nowhere.json"
    monkeypatch.setenv(v.SCHEMA_PATH_ENV, str(missing))
    with pytest.raises(v.SchemaNotFound) as info:
        check_schema()
    assert str(missing) in str(info.value)
    assert v.SCHEMA_PATH_ENV in str(info.value)
    # Startup runs the same check, so the app refuses to come up.
    with pytest.raises(v.SchemaNotFound), TestClient(app):
        pass


def test_unreadable_schema_is_reported_the_same_way(tmp_path, monkeypatch: pytest.MonkeyPatch) -> None:
    broken = tmp_path / "broken.json"
    broken.write_text("{not json")
    monkeypatch.setenv(v.SCHEMA_PATH_ENV, str(broken))
    with pytest.raises(v.SchemaNotFound):
        check_schema()
    assert json.loads(v.DEFAULT_SCHEMA_PATH.read_text())["$defs"]  # the real one is still fine
