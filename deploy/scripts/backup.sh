#!/usr/bin/env sh
set -eu
umask 077

database=${DATABASE_DSN:-${POSTGRES_DSN:-}}
storage=${UPLOAD_LOCAL_DIR:-${STORAGE_LOCAL_DIR:-}}
: "${database:?DATABASE_DSN is required}"
if [ -n "$storage" ] && [ ! -d "$storage" ]; then
  echo "Upload directory is inaccessible" >&2
  exit 1
fi

root=${BACKUP_ROOT:-./backups}
destination="$root/$(date +%Y%m%d_%H%M%S)"
mkdir -p "$root"
mkdir "$destination"
pg_dump --dbname="$database" -Fc -f "$destination/db.dump"
if [ -n "$storage" ]; then
  tar -czf "$destination/storage.tar.gz" -C "$storage" .
else
  echo "No UPLOAD_LOCAL_DIR set. Database only." >&2
fi
(cd "$destination" && sha256sum * > SHA256SUMS)
echo "Backup completed: $destination"
