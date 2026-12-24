#!/bin/sh
# Every file in /run/secrets becomes a setting with the same name, so secrets
# never appear in the compose file, in the image or in `docker inspect`.
set -eu
for file in /run/secrets/*; do
  [ -s "$file" ] || continue
  value=$(cat "$file")
  export "$(basename "$file")=$value"
done
if [ -n "${DB_PASSWORD:-}" ]; then
  export DATABASE_URL="postgresql://resm:$DB_PASSWORD@${DB_HOST:-db}:5432/resm"
fi
exec "$@"
