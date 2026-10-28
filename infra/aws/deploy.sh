#!/usr/bin/env bash
# Runs on the server (CI calls it through AWS SSM): pull the images for a tag,
# run migrations, restart. Rollback = run it again with the previous tag:
#   /opt/eswear/deploy.sh <git-sha>          (tags in /opt/eswear/.deploy-history)
set -euo pipefail
cd /opt/eswear

set -a; . ./.env; set +a          # REGISTRY, AWS_REGION, DOMAIN, API_DOMAIN, ACME_EMAIL
TAG="${1:?usage: deploy.sh <image tag>}"   # after .env, so its default TAG doesn't win
export TAG

aws ecr get-login-password --region "$AWS_REGION" | docker login --username AWS --password-stdin "${REGISTRY%%/*}"
docker compose pull web api worker
# Migrations are safe to run twice; a failure stops the deploy before the restart.
docker compose run --rm --no-deps api migrate
docker compose up -d --remove-orphans
docker image prune -f >/dev/null

echo "$(date -u +%FT%TZ) $TAG" >> .deploy-history
echo "Deployed $TAG"
