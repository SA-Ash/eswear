# syntax=docker/dockerfile:1.7
# SWEAR website image (Next.js standalone server), from the repo root:
#   docker build -f apps/web/Dockerfile -t eswear-web \
#     --build-arg API_ORIGIN=http://api:4000 --build-arg GOOGLE_OAUTH_CLIENT_ID=… .
#   docker run -p 3000:3000 eswear-web
#
# next.config.ts is read at build time: the API address the site proxies /api/*
# to and the public switches (NEXT_PUBLIC_*) are baked in, so they're build args.
# Runtime secrets (NEXT_REVALIDATE_SECRET, GOOGLE_MAPS_API_KEY) come from the env.

ARG NODE_VERSION=22

FROM node:${NODE_VERSION}-bookworm-slim AS base
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH CI=true NEXT_TELEMETRY_DISABLED=1
RUN corepack enable
WORKDIR /repo

# 1. Keep only the website and the workspace packages it depends on.
FROM base AS prune
COPY . .
RUN pnpm dlx turbo@2.11.10 prune @eswear/web --docker

# 2. Install (cached on the lockfile), then build the standalone server.
FROM base AS build
ENV MONGOMS_DISABLE_POSTINSTALL=1
COPY --from=prune /repo/out/json/ .
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store pnpm install --frozen-lockfile
COPY --from=prune /repo/out/full/ .
ARG API_ORIGIN=http://api:4000
ARG GOOGLE_OAUTH_CLIENT_ID=""
ARG REFILL_CHECKOUT_ENABLED=false
ARG FREE_DELIVERY=true
ARG COD_ENABLED=false
ARG EXPRESS_DELIVERY_ENABLED=false
ARG MSG91_WIDGET_ID=""
ARG MSG91_WIDGET_TOKEN=""
ENV NEXT_STANDALONE=1 \
    API_ORIGIN=$API_ORIGIN \
    GOOGLE_OAUTH_CLIENT_ID=$GOOGLE_OAUTH_CLIENT_ID \
    REFILL_CHECKOUT_ENABLED=$REFILL_CHECKOUT_ENABLED \
    FREE_DELIVERY=$FREE_DELIVERY \
    COD_ENABLED=$COD_ENABLED \
    EXPRESS_DELIVERY_ENABLED=$EXPRESS_DELIVERY_ENABLED \
    MSG91_WIDGET_ID=$MSG91_WIDGET_ID \
    MSG91_WIDGET_TOKEN=$MSG91_WIDGET_TOKEN
RUN pnpm turbo run build --filter=@eswear/web...

# 3. Runtime: Node + the traced server, static files and public assets.
FROM node:${NODE_VERSION}-bookworm-slim AS runtime
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0
WORKDIR /app
COPY --from=build --chown=node:node /repo/apps/web/.next/standalone ./
COPY --from=build --chown=node:node /repo/apps/web/.next/static ./apps/web/.next/static
COPY --from=build --chown=node:node /repo/apps/web/public ./apps/web/public
USER node
EXPOSE 3000
CMD ["node", "apps/web/server.js"]
