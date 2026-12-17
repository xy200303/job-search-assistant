#!/usr/bin/env sh
# 一键备份 PostgreSQL 数据库与卷宗库本地文件（私有化升级前必跑）
set -eu

BACKUP_ROOT="${BACKUP_ROOT:-./backups}"
TS="$(date +%Y%m%d_%H%M%S)"
DEST="${BACKUP_ROOT}/${TS}"
mkdir -p "${DEST}"

echo "[1/3] Dumping PostgreSQL database..."
pg_dump "${POSTGRES_DSN:?POSTGRES_DSN is required}" -Fc -f "${DEST}/db.dump"

if [ -n "${STORAGE_LOCAL_DIR:-}" ] && [ -d "${STORAGE_LOCAL_DIR}" ]; then
  echo "[2/3] Archiving dossier & attachment files..."
  tar -czf "${DEST}/storage.tar.gz" -C "${STORAGE_LOCAL_DIR}" .
fi

echo "[3/3] Generating SHA256 checksums..."
(cd "${DEST}" && sha256sum * > SHA256SUMS)
echo "Backup completed: ${DEST}"
