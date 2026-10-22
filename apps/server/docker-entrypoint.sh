#!/bin/sh
# One image, four roles:  api (default) | worker | migrate | seed
set -e
case "${1:-api}" in
  api)     exec node --enable-source-maps dist/src/main.api.js ;;
  worker)  exec node --enable-source-maps dist/src/main.worker.js ;;
  migrate) exec node node_modules/migrate-mongo/bin/migrate-mongo.js up -f migrate-mongo-config.js ;;
  # Catalog (launch range), stock for new SKUs, launch sale, coupons, content. Safe to re-run.
  seed)    exec node dist/scripts/seed.js ;;
  *)       exec "$@" ;;
esac
