#!/bin/sh
# Replaces the database and the app files with those of an archive.
# Stop the web app first: docker compose stop web
set -eu

archive="${1:?Usage: restore /backups/abondance-<date>.tar}"
[ -f "$archive" ] || { echo "No such archive: $archive" >&2; exit 1; }

others="$(psql -tAc "select count(*) from pg_stat_activity
  where datname = current_database() and pid <> pg_backend_pid()")"
if [ "$others" -gt 0 ]; then
  echo "The database is in use ($others connections). Stop the web app first: docker compose stop web" >&2
  exit 1
fi

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
tar -C "$work" -xf "$archive"
for part in database.dump files.tar; do
  [ -f "$work/$part" ] || { echo "Incomplete archive: $part is missing" >&2; exit 1; }
done

echo "Restoring the database from $archive..."
psql -q -v ON_ERROR_STOP=1 -c 'drop schema if exists public cascade' \
  -c 'drop schema if exists drizzle cascade' -c 'create schema public'
pg_restore --no-owner --exit-on-error --dbname="$PGDATABASE" "$work/database.dump"

echo "Restoring the app files..."
find /data -mindepth 1 -delete
tar -C /data -xf "$work/files.tar"

echo "Restored: $(psql -tAc "select count(*) from information_schema.tables where table_schema = 'public'") tables, $(find /data -type f | wc -l | tr -d ' ') files."
echo "Start the web app again: docker compose start web"
