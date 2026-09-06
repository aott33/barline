"""The Vercel layout: services/api on its own, no packages/ folder beside it, the schema copied in at build."""

import os
import shutil
import subprocess
import sys
from pathlib import Path

SERVICE = Path(__file__).resolve().parents[1]
SCHEMA = SERVICE.parents[1] / "packages" / "chart-schema" / "schema" / "barline-chart.schema.json"


def test_bundle_script_copies_the_schema_byte_for_byte(tmp_path) -> None:
    sys.path.insert(0, str(SERVICE / "scripts"))
    import bundle_schema

    out = bundle_schema.bundle(SCHEMA, tmp_path / "barline_api" / "schema" / "barline-chart.schema.json")
    assert out.read_bytes() == SCHEMA.read_bytes()


def test_function_layout_finds_the_bundled_schema_without_env(tmp_path) -> None:
    """A copy of services/api alone, as Vercel builds it: the build command bundles the schema, the app starts, the entry imports."""
    root = tmp_path / "api-root"
    shutil.copytree(SERVICE / "barline_api", root / "barline_api", ignore=shutil.ignore_patterns("__pycache__", "schema"))
    shutil.copytree(SERVICE / "api", root / "api", ignore=shutil.ignore_patterns("__pycache__"))
    shutil.copytree(SERVICE / "scripts", root / "scripts", ignore=shutil.ignore_patterns("__pycache__"))
    assert not (root / "barline_api" / "schema").exists()
    env = {k: v for k, v in os.environ.items() if k != "BARLINE_SCHEMA_PATH"}
    env["PYTHONPATH"] = str(root)
    # Without the bundle the walk to the monorepo finds nothing: startup must fail, not answer 500 on the first request.
    probe = "from barline_api.main import check_schema; check_schema()"
    failed = subprocess.run([sys.executable, "-c", probe], cwd=root, env=env, capture_output=True, text=True, check=False)
    assert failed.returncode != 0 and "BARLINE_SCHEMA_PATH" in failed.stderr
    # The build command, with an explicit source since this copy has no packages/ folder two levels up.
    built = subprocess.run(
        [sys.executable, "scripts/bundle_schema.py", str(SCHEMA), "barline_api/schema/barline-chart.schema.json"],
        cwd=root, env=env, capture_output=True, text=True, check=False,
    )
    assert built.returncode == 0, built.stderr
    assert (root / "barline_api" / "schema" / "barline-chart.schema.json").is_file()
    entry = "import api.index as e; from barline_api.chart.validate import schema_path; e.app.openapi(); print(schema_path())"
    ok = subprocess.run([sys.executable, "-c", entry], cwd=root, env=env, capture_output=True, text=True, check=False)
    assert ok.returncode == 0, ok.stderr
    assert ok.stdout.strip() == str(root / "barline_api" / "schema" / "barline-chart.schema.json")
