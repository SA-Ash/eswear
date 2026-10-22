# ØSwear (eswear.in)

Storefront + customer portal (Next.js) and backend (NestJS, MongoDB, Redis/BullMQ) in one pnpm + Turborepo monorepo.

```
apps/web            Next.js frontend                     → http://localhost:3000
apps/server         NestJS API (main.api.ts)             → http://localhost:4000  (Swagger: /docs)
                    and worker (main.worker.ts): outbox relay, queues, cron
packages/shared     zod schemas, error codes, money + pagination helpers, event registry
packages/api-client typed API client generated from docs/api/openapi.json
infra/              docker-compose for MongoDB (replica set rs0), Redis, Mailpit
docs/               architecture, build plan, decisions, HANDOFF log, OpenAPI
```

## First run

Requires Node ≥ 22, pnpm 10 and Docker.

```bash
corepack enable pnpm            # or: npm i -g pnpm@10
pnpm install
cp .env.example .env
docker compose -f infra/docker-compose.yml up -d
pnpm migrate
pnpm dev                        # web + API + worker
```

The browser calls the API same-origin through `/api/*` (Next.js rewrite), e.g. `http://localhost:3000/api/ready`.

## Everyday commands

| Command                        | What it does                                                                                                        |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------- |
| `pnpm dev`                     | Web, API and worker with reload                                                                                     |
| `pnpm build`                   | Build every package                                                                                                 |
| `pnpm lint` / `pnpm typecheck` | Across the monorepo                                                                                                 |
| `pnpm test`                    | Unit tests                                                                                                          |
| `pnpm test:e2e`                | Server e2e tests (starts its own MongoDB replica set and Redis; needs `redis-server` installed or `TEST_REDIS_URL`) |
| `pnpm migrate`                 | Apply MongoDB migrations (indexes are only created here)                                                            |
| `pnpm api:gen`                 | Regenerate `docs/api/openapi.json` and `@eswear/api-client` (run after changing endpoints)                          |

## Working on the backend

Follow `docs/eswear-build-plan.md` task by task. Before each task read `docs/eswear-backend-architecture.md`, `docs/decisions.md` and `docs/HANDOFF.md`, and append your task's handoff section when done.
