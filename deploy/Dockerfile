ARG NODE_IMAGE=node:24-alpine
ARG GO_IMAGE=golang:1.26-alpine
FROM ${NODE_IMAGE} AS web-builder
WORKDIR /build/web
COPY web/package*.json ./
RUN npm ci --no-audit --no-fund
COPY web/ ./
RUN npm run build

FROM ${GO_IMAGE} AS go-builder
WORKDIR /build/backend
ARG GOPROXY=https://proxy.golang.org,direct
ENV CGO_ENABLED=0 GOMAXPROCS=4
COPY backend/go.mod backend/go.sum ./
RUN --mount=type=cache,target=/go/pkg/mod go mod download
COPY backend/ ./
RUN --mount=type=cache,target=/go/pkg/mod --mount=type=cache,target=/root/.cache/go-build \
    go build -mod=readonly -trimpath -ldflags="-s -w" -o /out/hub ./cmd/server

FROM python:3.11-slim-bookworm
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=2 \
    ANALYTICS_PYTHON=/usr/local/bin/python CAREER_SKILLS_DIR=/app/skills/resume \
    SPA_DIST_PATH=/app/web/dist HTTP_ADDR=:8080 GIN_MODE=release
WORKDIR /app
COPY analytics/pyproject.toml /build/analytics/pyproject.toml
ARG PIP_INDEX_URL=https://pypi.org/simple
RUN python -c "import tomllib; print(*tomllib.load(open('/build/analytics/pyproject.toml','rb'))['project']['dependencies'],sep='\n')" > /build/requirements.txt \
    && python -m pip install --disable-pip-version-check --no-cache-dir --only-binary=:all: -r /build/requirements.txt \
    && python -m pip check
ENV PYTHONPATH=/app/analytics/src
COPY analytics/src/ /app/analytics/src/
COPY skills/resume/ /app/skills/resume/
COPY --from=web-builder /build/web/dist /app/web/dist
COPY --from=go-builder /out/hub /app/hub
USER 10001:10001
RUN python -m resume_assistant_analytics.cli --help >/dev/null && test -r /app/web/dist/index.html
EXPOSE 8080
ENTRYPOINT ["/app/hub"]
