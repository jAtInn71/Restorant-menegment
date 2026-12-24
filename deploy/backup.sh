#!/bin/sh
# Copies the database and the uploaded files, and proves each copy by restoring
# it into an empty database. A copy that cannot be restored is not kept.
#   backup daily   every night (what the server runs)
#   backup now     once, right away
set -eu
export PGHOST="${DB_HOST:-db}" PGUSER=resm PGPASSWORD="$DB_PASSWORD" PGDATABASE=resm
DIR=/backups
KEEP_DAYS="${BACKUP_KEEP_DAYS:-14}"
CHECK_DB=resm_backup_check

# Shown to the platform admin under System health.
note() {
  psql -qX -v ON_ERROR_STOP=1 -v error="$1" <<'SQL'
INSERT INTO job_runs (name, started_at, finished_at, last_error) VALUES ('backup', now(), now(), nullif(:'error', ''))
ON CONFLICT (name) DO UPDATE SET started_at = now(), finished_at = now(), last_error = excluded.last_error;
SQL
}

# Rows in tables from which the program never deletes.
count_rows() {
  psql -qXAt -v ON_ERROR_STOP=1 -d "$1" -c \
    "SELECT (SELECT count(*) FROM tenants) + (SELECT count(*) FROM orders) + (SELECT count(*) FROM payments) + (SELECT count(*) FROM subscription_invoices WHERE number IS NOT NULL)"
}

one_backup() (
  set -eu
  stamp=$(date +%Y-%m-%d_%H%M%S)
  work="$DIR/.unfinished"
  rm -rf "$work"
  mkdir -p "$work"
  before=$(count_rows resm)
  pg_dump -Fc -f "$work/database.dump"

  dropdb --if-exists --force "$CHECK_DB"
  createdb "$CHECK_DB"
  pg_restore --exit-on-error --no-owner -d "$CHECK_DB" "$work/database.dump"
  after=$(count_rows "$CHECK_DB")
  dropdb --force "$CHECK_DB"
  if [ "$after" -lt "$before" ]; then
    echo "Only $after of $before rows came back" >&2
    exit 1
  fi

  tar -czf "$work/files.tar.gz" -C /data .
  tar -tzf "$work/files.tar.gz" >/dev/null
  mv "$work" "$DIR/$stamp"
  echo "$(date): backup $stamp is complete and was restored as a test ($after rows)"

  if [ -n "${BACKUP_REMOTE_BUCKET:-}" ]; then
    rclone copy "$DIR/$stamp" ":s3:$BACKUP_REMOTE_BUCKET/$stamp" --s3-provider Other \
      --s3-endpoint "$BACKUP_REMOTE_ENDPOINT" --s3-access-key-id "$BACKUP_REMOTE_KEY" \
      --s3-secret-access-key "$BACKUP_REMOTE_SECRET" --s3-region "${BACKUP_REMOTE_REGION:-auto}" --s3-no-check-bucket
  fi
  # Runs only after a good backup, so old ones are never the last ones to go.
  find "$DIR" -mindepth 1 -maxdepth 1 -type d -name '20*' -mtime "+$KEEP_DAYS" -exec rm -rf {} +
)

run() {
  # `set -e` does not work inside an `if`, so the exit code is taken apart.
  set +e
  one_backup
  code=$?
  set -e
  if [ "$code" -ne 0 ]; then
    note "The backup failed. Look at the log of the backup service"
  elif [ -z "${BACKUP_REMOTE_BUCKET:-}" ]; then
    note "Backups are kept only on this server. If it breaks, they are gone too. Fill in BACKUP_REMOTE_BUCKET"
  else
    note ""
  fi
  return "$code"
}

case "${1:-now}" in
  now) run ;;
  daily)
    # The first one at once, then every night at the given hour.
    while true; do
      run || true
      now=$(date +%s)
      next=$(date -d "$(date +%Y-%m-%d) ${BACKUP_HOUR:-03}:00:00" +%s)
      [ "$next" -gt "$now" ] || next=$((next + 86400))
      sleep $((next - now))
    done
    ;;
  *) echo "Use: backup now | backup daily" >&2; exit 2 ;;
esac
