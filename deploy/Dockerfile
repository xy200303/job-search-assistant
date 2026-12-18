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
    go build -mod=readonly -trimpath -ldflags="-s -w" -o /out/hub ./cmd/server && \
    go build -mod=readonly -trimpath -ldflags="-s -w" -o /out/graph ./cmd/graph

FROM python:3.11-slim-bookworm
ENV SPA_DIST_PATH=/app/web/dist HTTP_ADDR=:8080 GIN_MODE=release
WORKDIR /app
COPY --from=web-builder /build/web/dist /app/web/dist
COPY --from=go-builder /out/hub /app/hub
COPY --from=go-builder /out/graph /app/graph
USER 10001:10001
RUN test -r /app/web/dist/index.html
EXPOSE 8080
ENTRYPOINT ["/app/hub"]
