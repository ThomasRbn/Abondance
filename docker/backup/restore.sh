#!/bin/sh
# Replaces the database and the app files with those of an archive.
# Stop the web app first: docker compose stop web
#
# Everything is read and restored aside first: the live database and files
# are only replaced once the archive has proved complete.
set -eu

archive="${1:?Usage: restore /backups/abondance-<date>.tar}"
[ -f "$archive" ] || { echo "No such archive: $archive" >&2; exit 1; }

live="$PGDATABASE"
staging="${live}_restoring"
previous="${live}_before_restore"
admin() { psql -q -v ON_ERROR_STOP=1 --dbname=postgres "$@"; }

others="$(psql -tAc "select count(*) from pg_stat_activity
  where datname = current_database() and pid <> pg_backend_pid()")"
if [ "$others" -gt 0 ]; then
  echo "The database is in use ($others connections). Stop the web app first: docker compose stop web" >&2
  exit 1
fi

work="$(mktemp -d)"
cleanup() {
  rm -rf "$work"
  admin -c "drop database if exists \"$staging\"" 2>/dev/null || true
}
trap cleanup EXIT

echo "Reading $archive..."
tar -C "$work" -xf "$archive"
for part in database.dump files.tar; do
  [ -f "$work/$part" ] || { echo "Incomplete archive: $part is missing" >&2; exit 1; }
done
mkdir "$work/files"
tar -C "$work/files" -xf "$work/files.tar"

echo "Restoring the database aside..."
admin -c "drop database if exists \"$staging\"" -c "create database \"$staging\""
pg_restore --no-owner --exit-on-error --dbname="$staging" "$work/database.dump"

echo "Switching to the restored data..."
admin -c "drop database if exists \"$previous\"" \
  -c "alter database \"$live\" rename to \"$previous\"" \
  -c "alter database \"$staging\" rename to \"$live\""
find /data -mindepth 1 -delete
cp -a "$work/files/." /data/
admin -c "drop database \"$previous\""

echo "Restored: $(psql -tAc "select count(*) from information_schema.tables where table_schema = 'public'") tables, $(find /data -type f | wc -l | tr -d ' ') files."
echo "Start the web app again: docker compose start web"
