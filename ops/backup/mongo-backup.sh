#!/usr/bin/env bash
# Logical backup of the eSwear database (gzip archive). Production relies on
# Atlas continuous backup (point-in-time); this is for pre-migration
# snapshots, local copies and the restore drill (mongo-restore-test.sh).
#
#   ops/backup/mongo-backup.sh [out-dir]          # MONGO_URL from the env or .env
#   MONGO_TOOLS=docker ops/backup/mongo-backup.sh # use the tools inside the dev Mongo container
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
OUT_DIR="${1:-$ROOT/backups}"
if [[ -z "${MONGO_URL:-}" && -f "$ROOT/.env" ]]; then
  MONGO_URL="$(grep -E '^MONGO_URL=' "$ROOT/.env" | cut -d= -f2-)"
fi
: "${MONGO_URL:?Set MONGO_URL}"

mkdir -p "$OUT_DIR"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
FILE="$OUT_DIR/eswear-$STAMP.archive.gz"

source "$(dirname "$0")/tools.sh"
mongo_tool mongodump --uri="$MONGO_URL" --archive --gzip --quiet > "$FILE"

echo "Backup written: $FILE ($(du -h "$FILE" | cut -f1))"
