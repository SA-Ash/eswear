#!/usr/bin/env bash
# Restore drill: restores an archive into a scratch database
# (<db>_restore_check), compares document counts per collection with the live
# database, then drops the scratch copy. Exit code 1 on any mismatch.
#
#   ops/backup/mongo-restore-test.sh backups/eswear-20261022T101500Z.archive.gz
#
# Counts can differ on a busy database (writes after the backup); run it
# against a quiet copy, or read the per-collection report.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
ARCHIVE="${1:?Pass the archive to restore}"
if [[ -z "${MONGO_URL:-}" && -f "$ROOT/.env" ]]; then
  MONGO_URL="$(grep -E '^MONGO_URL=' "$ROOT/.env" | cut -d= -f2-)"
fi
: "${MONGO_URL:?Set MONGO_URL}"

DB="$(echo "$MONGO_URL" | sed -E 's#^mongodb(\+srv)?://[^/]+/([^?]*).*#\2#')"
SCRATCH="${DB}_restore_check"
source "$(dirname "$0")/tools.sh"

echo "Restoring $ARCHIVE into $SCRATCH ..."
mongo_tool mongorestore --uri="$MONGO_URL" --archive --gzip --drop \
  --nsFrom="$DB.*" --nsTo="$SCRATCH.*" --quiet < "$ARCHIVE"

COUNT_JS='
const live = db.getSiblingDB(process.env.LIVE_DB), copy = db.getSiblingDB(process.env.COPY_DB);
let bad = 0;
for (const c of live.getCollectionNames().filter((n) => !n.startsWith("system.")).sort()) {
  const a = live.getCollection(c).countDocuments(), b = copy.getCollection(c).countDocuments();
  const ia = live.getCollection(c).getIndexes().length, ib = copy.getCollection(c).getIndexes().length;
  const ok = a === b && ia === ib;
  if (!ok) bad++;
  print(`${ok ? "ok  " : "DIFF"} ${c.padEnd(28)} docs ${a} / ${b}   indexes ${ia} / ${ib}`);
}
copy.dropDatabase();
print(bad ? `${bad} collection(s) differ` : "Restore verified: every collection matches");
quit(bad ? 1 : 0);'

if [[ "${MONGO_TOOLS:-}" == "docker" ]] || ! command -v mongosh >/dev/null 2>&1; then
  docker exec -i -e LIVE_DB="$DB" -e COPY_DB="$SCRATCH" "$MONGO_CONTAINER" \
    mongosh --quiet "${MONGO_URL//localhost:27017/127.0.0.1:27017}" --eval "$COUNT_JS"
else
  LIVE_DB="$DB" COPY_DB="$SCRATCH" mongosh --quiet "$MONGO_URL" --eval "$COUNT_JS"
fi
