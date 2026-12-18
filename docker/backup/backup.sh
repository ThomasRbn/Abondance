#!/bin/sh
# Writes /backups/abondance-<date>.tar: the database (pg_dump custom format)
# and the app files (photos and other uploads), then removes old archives.
set -eu

keep_days="${BACKUP_KEEP_DAYS:-14}"
name="abondance-$(date -u +%Y%m%d-%H%M%S)"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

pg_dump --format=custom --no-owner --file="$work/database.dump"
tar -C /data -cf "$work/files.tar" .
printf 'created=%s\npostgres=%s\n' "$(date -u +%FT%TZ)" \
  "$(psql -tAc 'show server_version')" > "$work/info.txt"

# Write under a temporary name, so a cut-off backup never looks complete.
tar -C "$work" -cf "/backups/$name.tar.partial" database.dump files.tar info.txt
mv "/backups/$name.tar.partial" "/backups/$name.tar"
echo "Backup written: /backups/$name.tar ($(du -h "/backups/$name.tar" | cut -f1))"

find /backups -maxdepth 1 -name 'abondance-*.tar' -mtime "+$keep_days" \
  -print -delete | sed 's/^/Old backup removed: /'
