#!/usr/bin/env sh
set -eu

source_dir=${1:?Usage: restore.sh <backup_dir>}
database=${DATABASE_DSN:-${POSTGRES_DSN:-}}
storage=${UPLOAD_LOCAL_DIR:-${STORAGE_LOCAL_DIR:-}}
: "${database:?DATABASE_DSN is required}"
(cd "$source_dir" && sha256sum -c SHA256SUMS)
grep -Eq '^[[:xdigit:]]{64} [ *]db\.dump$' "$source_dir/SHA256SUMS"
if [ -f "$source_dir/storage.tar.gz" ]; then
  : "${storage:?UPLOAD_LOCAL_DIR is required for a backup with files}"
  grep -Eq '^[[:xdigit:]]{64} [ *]storage\.tar\.gz$' "$source_dir/SHA256SUMS"
  tar -tzf "$source_dir/storage.tar.gz" >/dev/null
  mkdir -p "$storage"
  test -w "$storage"
fi

pg_restore --single-transaction --clean --if-exists -d "$database" "$source_dir/db.dump"
if [ -f "$source_dir/storage.tar.gz" ]; then
  tar -xzf "$source_dir/storage.tar.gz" -C "$storage"
fi
echo "Restore completed successfully."
