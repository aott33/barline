# Bar Line API. Build from the repo root so the chart schema can be copied in:
#   docker build -f services/api/Dockerfile -t barline-api .
# The schema is the contract shared with the TypeScript side; it is copied
# beside the service and BARLINE_SCHEMA_PATH points at the copy.
FROM python:3.12-slim

COPY --from=ghcr.io/astral-sh/uv:0.8.17 /uv /usr/local/bin/uv

ENV UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy \
    UV_NO_DEV=1 \
    BARLINE_SCHEMA_PATH=/app/schema/barline-chart.schema.json

WORKDIR /app

# Dependencies first, so a code change does not redo them.
COPY services/api/pyproject.toml services/api/uv.lock ./
RUN uv sync --frozen --no-install-project

COPY services/api/barline_api ./barline_api
COPY packages/chart-schema/schema ./schema
RUN uv sync --frozen

EXPOSE 8000
CMD ["uv", "run", "--no-sync", "uvicorn", "barline_api.main:app", "--host", "0.0.0.0", "--port", "8000"]
