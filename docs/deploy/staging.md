# Staging setup (T04)

Every push to `main` runs CI (`.github/workflows/ci.yml`). Once staging exists, the same workflow deploys it. Until the steps below are done, the `deploy-staging` job is skipped and CI stays green.

**Hosting (default assumed, see `docs/decisions.md` §7):** API and worker on **Render** (two services running the same Docker image), web on **Vercel**, MongoDB **Atlas** (Mumbai), **Upstash** Redis, images in **GitHub Container Registry**.

## 1. Data stores

1. **MongoDB Atlas**: create a staging project and an M0/M10 cluster in Mumbai (`ap-south-1`). Database user + network access (allow Render's outbound IPs, or `0.0.0.0/0` for staging only). Connection string with a database name: `mongodb+srv://USER:PASS@cluster.xxxx.mongodb.net/eswear_staging?retryWrites=true&w=majority`.
2. **Upstash Redis**: create a Redis database in Mumbai; copy the `rediss://` URL. Set eviction **off** (BullMQ needs it).

## 2. API and worker (Render)

Create two services from the image `ghcr.io/<github-owner>/eswear-server:staging` (make the GHCR package readable by Render: Render → registry credential with a GitHub token that has `read:packages`).

| Service                 | Type              | Command         | Health check |
| ----------------------- | ----------------- | --------------- | ------------ |
| `eswear-api-staging`    | Web Service       | `api` (default) | `/ready`     |
| `eswear-worker-staging` | Background Worker | `worker`        | —            |

Environment variables (both services): everything in `.env.example` that has a value for staging, at least:

```
NODE_ENV=production
MONGO_URL=<Atlas URL>
REDIS_URL=<Upstash URL>
REDIS_PREFIX=eswear-staging
WEB_ORIGINS=https://staging.eswear.in
API_PORT=4000
OPENAPI_UI=true            # optional: Swagger at /docs on staging
```

Custom domain for the API service: `api-staging.eswear.in`.

Copy each service's **Deploy Hook URL** (Settings → Deploy Hook).

## 3. Web (Vercel)

1. Import the GitHub repo; **Root Directory** `apps/web`; framework Next.js (Vercel detects pnpm + the monorepo).
2. Environment variable `API_ORIGIN=https://api-staging.eswear.in` (Next.js proxies `/api/*` there, so cookies stay first-party).
3. Domain `staging.eswear.in`.
4. Create a token (Account → Tokens); note the org and project ids (`.vercel/project.json` after `vercel link`).

## 4. GitHub settings

Repo → Settings → Environments → **staging**:

| Kind     | Name                                                 | Value                                    |
| -------- | ---------------------------------------------------- | ---------------------------------------- |
| Secret   | `STAGING_MONGO_URL`                                  | Atlas URL (used to run migrations)       |
| Secret   | `STAGING_API_DEPLOY_HOOK`                            | Render deploy hook of the api service    |
| Secret   | `STAGING_WORKER_DEPLOY_HOOK`                         | Render deploy hook of the worker service |
| Secret   | `VERCEL_TOKEN`, `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID` | From step 3                              |
| Variable | `STAGING_API_URL`                                    | `https://api-staging.eswear.in`          |
| Variable | `STAGING_WEB_URL`                                    | `https://staging.eswear.in`              |
| Variable | `STAGING_WEB_DOMAIN`                                 | `staging.eswear.in`                      |

Repo → Settings → Variables → **`STAGING_ENABLED=true`** turns the deploy job on.

## 5. What a deploy does

1. CI passes (lint, typecheck, unit, e2e, build).
2. Builds `apps/server/Dockerfile` and pushes `eswear-server:staging` and `:<sha>` to GHCR.
3. Runs `migrate` with that image against staging (migrations are safe to run twice).
4. Calls the api and worker deploy hooks with the new image.
5. Builds and deploys the web app to Vercel and points `staging.eswear.in` at it.
6. Waits until `https://api-staging.eswear.in/ready` returns `{"status":"ok"}`.

Check the worker logs for `Relay running` after a deploy.

## Building the image locally

```bash
docker build -f apps/server/Dockerfile -t eswear-server .
docker run --rm --env-file .env --network host eswear-server migrate
docker run --rm --env-file .env --network host eswear-server api      # :4000
docker run --rm --env-file .env --network host eswear-server worker
```

(On Linux your user must be in the `docker` group: `sudo usermod -aG docker $USER`, then log out and in.)
