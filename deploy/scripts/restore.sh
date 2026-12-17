#!/usr/bin/env sh
# 从指定备份目录校验并恢复 PostgreSQL 与卷宗库文件
set -eu

SRC="${1:?Usage: restore.sh <backup_dir>}"
echo "[1/3] Verifying checksums in ${SRC}..."
(cd "${SRC}" && sha256sum -c SHA256SUMS)

echo "[2/3] Restoring PostgreSQL database..."
pg_restore --clean --if-exists -d "${POSTGRES_DSN:?POSTGRES_DSN is required}" "${SRC}/db.dump"

if [ -f "${SRC}/storage.tar.gz" ] && [ -n "${STORAGE_LOCAL_DIR:-}" ]; then
  echo "[3/3] Restoring dossier & attachment files..."
  mkdir -p "${STORAGE_LOCAL_DIR}"
  tar -xzf "${SRC}/storage.tar.gz" -C "${STORAGE_LOCAL_DIR}"
fi

echo "Restore completed successfully."
