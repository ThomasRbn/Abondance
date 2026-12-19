#!/bin/sh
# Replaces the database and the app files with those of an archive.
# Stop the app first: docker compose stop web worker
#
# Everything is read and restored aside first: the live database and files
# are only replaced once the archive has proved complete.
set -eu

archive="${1:?Usage: restore /backups/abondance-<date>.tar}"
[ -f "$archive" ] || { echo "No such archive: $archive" >&2; exit 1; }

# Only one restore may run at a time: the kernel releases the lock if this
# process is killed, and with (force) below clears any orphaned pg_restore.
lock_file=/data/.restore.lock
if [ -L "$lock_file" ] || [ -d "$lock_file" ]; then
  echo "Refusing to use invalid lock path: $lock_file" >&2
  exit 1
fi
exec 9>>"$lock_file"
if ! flock -n 9; then
  echo "Another restore is already running." >&2
  exit 1
fi
chown -h "$(stat -c %u:%g /data)" "$lock_file"

live="$PGDATABASE"
staging="${live}_restoring"
previous="${live}_before_restore"
admin() { psql -q -v ON_ERROR_STOP=1 --dbname=postgres "$@"; }

# PostgreSQL's own workers do not count, and a session that is just closing
# gets a few seconds: the app keeps its connections open.
count_others() {
  psql -tAc "select count(*) from pg_stat_activity
    where datname = current_database() and pid <> pg_backend_pid()
      and backend_type = 'client backend'"
}
others="$(count_others)"
for _ in 1 2 3 4 5; do
  [ "$others" -gt 0 ] || break
  sleep 1
  others="$(count_others)"
done
if [ "$others" -gt 0 ]; then
  echo "The database is in use ($others connections). Stop the app first: docker compose stop web worker" >&2
  exit 1
fi

work="$(mktemp -d)"
files_staging=/data/.restoring
files_previous=/data/.before-restore
switched=no
cleanup() {
  status=$?
  rm -rf "$work"
  if [ "$switched" = no ]; then
    rm -rf "$files_staging"
    admin -c "drop database if exists \"$staging\" with (force)" 2>/dev/null || true
  elif [ "$status" -ne 0 ]; then
    # Interrupted mid-switch: delete nothing, say where everything is.
    echo "Restore interrupted while switching. Nothing was deleted:" >&2
    echo "  restored files not yet moved: $files_staging" >&2
    echo "  files from before the restore: $files_previous" >&2
    echo "  database from before the restore: $previous" >&2
  fi
}
trap cleanup EXIT

echo "Reading $archive..."
tar -C "$work" -xf "$archive"
for part in database.dump files.tar; do
  [ -f "$work/$part" ] || { echo "Incomplete archive: $part is missing" >&2; exit 1; }
done

# Unpack the files into the volume now: if space runs out, nothing has changed.
rm -rf "$files_staging" "$files_previous"
mkdir "$files_staging"
tar -C "$files_staging" -xf "$work/files.tar"
rm -f "$files_staging/.restore.lock"
# BusyBox tar does not restore the owner of symbolic links: give each the
# owner of its folder, the app's.
find "$files_staging" -type l -exec sh -c \
  'chown -h "$(stat -c %u:%g "$(dirname "$1")")" "$1"' _ {} \;

echo "Restoring the database aside..."
admin -c "drop database if exists \"$staging\" with (force)" -c "create database \"$staging\""
pg_restore --no-owner --exit-on-error --dbname="$staging" "$work/database.dump"

echo "Switching to the restored data..."
switched=yes
admin -c "drop database if exists \"$previous\"" \
  -c "alter database \"$live\" rename to \"$previous\"" \
  -c "alter database \"$staging\" rename to \"$live\""
# Moves every entry of a folder into another, within the volume: no extra
# space needed. Globs rather than a list of names, so that any file name
# works, even one with a line break; a failed move stops the restore.
move_all() {
  for entry in "$1"/* "$1"/.[!.]* "$1"/..?*; do
    [ -e "$entry" ] || [ -L "$entry" ] || continue
    case "$entry" in "$files_staging" | "$files_previous" | "$lock_file") continue ;; esac
    mv "$entry" "$2/"
  done
}
mkdir "$files_previous"
move_all /data "$files_previous"
move_all "$files_staging" /data
rmdir "$files_staging"
rm -rf "$files_previous"
admin -c "drop database \"$previous\""

echo "Restored: $(psql -tAc "select count(*) from information_schema.tables where table_schema = 'public'") tables, $(find /data -type f ! -path "$lock_file" | wc -l | tr -d ' ') files."
echo "Start the app again: docker compose up -d --wait"
