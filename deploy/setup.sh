#!/bin/sh
# Prepares a server once: makes the settings file and the secrets.
# Existing files are never changed.
set -eu
cd "$(dirname "$0")"
umask 077
mkdir -p "${1:-secrets}"
[ -f live.env ] || cp live.env.example live.env
cd "${1:-secrets}"
make() { [ -e "$1" ] || printf '%s' "$2" > "$1"; }
make DB_PASSWORD "$(openssl rand -hex 24)"
make AUTH_SECRET "$(openssl rand -base64 32)"
# These come from other companies. Paste each into its file; empty means not used.
for name in RAZORPAY_KEY_SECRET RAZORPAY_WEBHOOK_SECRET EMAIL_API_KEY S3_SECRET_KEY MSG91_AUTH_KEY WHATSAPP_TOKEN BACKUP_REMOTE_SECRET; do make "$name" ""; done
# The folder is closed to others; the programs in the containers must be able to read the files.
chmod 644 ./*
echo "Ready. Now fill in deploy/live.env and the files in deploy/${1:-secrets}."
