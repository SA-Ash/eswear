# syntax=docker/dockerfile:1.7
# ØSwear server image: one image, started as `api` (default), `worker` or `migrate`.
#   docker build -f apps/server/Dockerfile -t eswear-server .      (from the repo root)
#   docker run --env-file .env -p 4000:4000 eswear-server api
#   docker run --env-file .env eswear-server worker
#   docker run --env-file .env eswear-server migrate

ARG NODE_VERSION=22

FROM node:${NODE_VERSION}-bookworm-slim AS base
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH CI=true
RUN corepack enable
WORKDIR /repo

# 1. Keep only the server and the workspace packages it depends on.
FROM base AS prune
COPY . .
RUN pnpm dlx turbo@2.11.10 prune @eswear/server --docker

# 2. Install (cached on the lockfile), build, then copy a production-only tree to /app.
FROM base AS build
# Skip mongodb-memory-server's 100+ MB test binary download.
ENV MONGOMS_DISABLE_POSTINSTALL=1
COPY --from=prune /repo/out/json/ .
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store pnpm install --frozen-lockfile
COPY --from=prune /repo/out/full/ .
RUN pnpm turbo run build --filter=@eswear/server...
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm --filter @eswear/server deploy --prod --legacy /app

# 3. Runtime: just Node, the built server and production dependencies.
FROM node:${NODE_VERSION}-bookworm-slim AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build --chown=node:node /app .
USER node
EXPOSE 4000
# No HEALTHCHECK here: the same image runs the worker (no HTTP). Configure the
# platform's health check on the api service: GET /health (liveness), /ready.
ENTRYPOINT ["./docker-entrypoint.sh"]
CMD ["api"]
