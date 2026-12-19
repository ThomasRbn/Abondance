#!/bin/sh
# Writes /backups/abondance-<date>.tar: the database (pg_dump custom format)
# and the app files (photos and other uploads), then removes old archives.
set -eu

keep_days="${BACKUP_KEEP_DAYS:-14}"
case "$keep_days" in
  '' | *[!0-9]*)
    echo "BACKUP_KEEP_DAYS must be a number of days, not \"$keep_days\"" >&2
    exit 1
    ;;
esac

name="abondance-$(date -u +%Y%m%d-%H%M%S)"
work="$(mktemp -d)"
# A unique, hidden name: two backups started in the same second do not
# write to the same file, and a cut-off backup never looks complete.
partial="$(mktemp "/backups/.$name.tar.partial.XXXXXX")"
# On failure, such as a full disk, leave nothing behind.
trap 'rm -rf "$work" "$partial"' EXIT

pg_dump --format=custom --no-owner --file="$work/database.dump"
# Leave out the folders and lock file of a restore in progress.
tar -C /data --exclude=./.restoring --exclude=./.before-restore \
  --exclude=./.restore.lock -cf "$work/files.tar" .
printf 'created=%s\npostgres=%s\n' "$(date -u +%FT%TZ)" \
  "$(psql -tAc 'show server_version')" > "$work/info.txt"

tar -C "$work" -cf "$partial" database.dump files.tar info.txt
# Password hashes and the session secret are in there: for root only, as
# mktemp made it.
mv "$partial" "/backups/$name.tar"
echo "Backup written: /backups/$name.tar ($(du -h "/backups/$name.tar" | cut -f1))"

# Old archives, and what backups that were cut off left behind.
find /backups -maxdepth 1 \
  \( -name 'abondance-*.tar' -o -name '.abondance-*.partial.*' \) \
  -mtime "+$keep_days" -print -delete | sed 's/^/Old backup removed: /'
