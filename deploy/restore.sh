#!/bin/sh
# Goes back to a backup. Run it on the server, in the folder of the project:
#   deploy/restore.sh                       shows the backups
#   deploy/restore.sh 2026-12-24_030000     goes back to that one
# The database of today is kept under another name, so this can be undone.
set -eu
cd "$(dirname "$0")/.."
# No input for docker, or it would swallow the answer typed below.
compose() { docker compose -f docker-compose.prod.yml --env-file "${ENV_FILE:-deploy/live.env}" ${PROJECT:+-p "$PROJECT"} "$@" </dev/null; }

if [ $# -eq 0 ]; then
  compose exec -T backup sh -c 'ls -1 /backups'
  exit 0
fi
stamp=$1
case "$stamp" in *[!0-9_-]*) echo "This is not the name of a backup" >&2; exit 2 ;; esac
compose exec -T backup test -f "/backups/$stamp/database.dump" || { echo "There is no backup $stamp" >&2; exit 1; }

old="resm_before_$(date +%Y%m%d%H%M%S)"
echo "Everything entered after $stamp will disappear from the program."
echo "The database of now stays on the server as $old."
printf 'Type the name of the backup again to go on: '
read -r answer
[ "$answer" = "$stamp" ] || { echo "Stopped. Nothing was changed."; exit 1; }

# First the slow part, next to the running program. If it fails nothing has changed.
compose exec -T backup with-secrets sh -euc '
  export PGHOST="${DB_HOST:-db}" PGUSER=resm PGPASSWORD="$DB_PASSWORD"
  dropdb --if-exists --force resm_restored
  createdb resm_restored
  pg_restore --exit-on-error --no-owner -d resm_restored "/backups/$1/database.dump"
' sh "$stamp"

compose stop app
compose exec -T backup with-secrets sh -euc '
  export PGHOST="${DB_HOST:-db}" PGUSER=resm PGPASSWORD="$DB_PASSWORD"
  psql -qX -v ON_ERROR_STOP=1 -d postgres -v old="$1" <<SQL
SELECT count(pg_terminate_backend(pid)) FROM pg_stat_activity WHERE datname = '"'resm'"' \g /dev/null
BEGIN;
ALTER DATABASE resm RENAME TO :"old";
ALTER DATABASE resm_restored RENAME TO resm;
COMMIT;
SQL
  # Only adds what is missing; photos that came later do no harm.
  tar -xzkf "/backups/$2/files.tar.gz" -C /data
' sh "$old" "$stamp"
compose run --rm migrate
compose start app
echo "Done. When all is well, the old database $old can be deleted by hand."
