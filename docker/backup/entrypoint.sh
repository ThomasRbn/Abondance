#!/bin/sh
# backup  — run a backup now
# restore — restore an archive: restore /backups/abondance-<date>.tar
# (none)  — back up on BACKUP_SCHEDULE, in the foreground
set -eu

case "${1:-schedule}" in
  backup) exec backup ;;
  restore) shift; exec restore "$@" ;;
  schedule) ;;
  *) exec "$@" ;;
esac

: "${BACKUP_SCHEDULE:=30 3 * * *}"

# crond starts jobs with an empty environment: hand it the settings.
export -p | grep -E ' (PG[A-Z]*|BACKUP_[A-Z_]*|TZ)=' > /run/backup.env
echo "$BACKUP_SCHEDULE . /run/backup.env && backup > /proc/1/fd/1 2>&1" \
  > /etc/crontabs/root
echo "Backups scheduled: $BACKUP_SCHEDULE, kept ${BACKUP_KEEP_DAYS:-14} days, in /backups."
exec crond -f -l 8
