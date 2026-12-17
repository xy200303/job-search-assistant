# 多阶段单镜像构建：打包 Web 前端 + 编译 Go 云端中台（SPA_DIST_PATH 单端口托管）
FROM node:24-alpine AS web-builder
WORKDIR /build/web
COPY web/package*.json ./
RUN npm ci
COPY web/ ./
RUN npm run build

FROM golang:1.26-alpine AS go-builder
WORKDIR /build/backend
COPY backend/go.mod backend/go.sum ./
RUN go mod download
COPY backend/ ./
RUN CGO_ENABLED=0 GOOS=linux go build -trimpath -ldflags="-s -w" -o /out/aether-pm-hub ./cmd/server

FROM alpine:3.23
RUN adduser -D -u 10001 appuser && apk add --no-cache ca-certificates tzdata
WORKDIR /app
COPY --from=go-builder /out/aether-pm-hub /app/aether-pm-hub
COPY --from=web-builder /build/web/dist /app/web/dist
ENV SPA_DIST_PATH=/app/web/dist \
    HTTP_ADDR=:8080
USER appuser
EXPOSE 8080
ENTRYPOINT ["/app/aether-pm-hub"]
