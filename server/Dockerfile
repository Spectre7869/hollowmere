# syntax=docker/dockerfile:1.7
#
# Hollowmere World_Server image (Colyseus rooms plus the Space, Session, Media, and Chat
# services). The build context is the repository root, because the server imports the
# `shared` workspace as TypeScript source:
#
#   docker build -f server/Dockerfile -t hollowmere-server .
#   docker build -f server/Dockerfile --target migrate -t hollowmere-migrate .
#
# Targets:
#   runtime (default)  the World_Server: production dependencies, non-root, port 2567.
#   migrate            a one-off `prisma migrate deploy` job; not run on server start.
#
# Secrets (DATABASE_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET) are never baked into the
# image; the container host injects them as environment variables at run time.
# See deploy/README.md.

ARG NODE_IMAGE=node:22-bookworm-slim

# ---------------------------------------------------------------------------
# build: dev dependencies, the generated Prisma client, and the generated assets.
# ---------------------------------------------------------------------------
FROM ${NODE_IMAGE} AS build
# Prisma detects OpenSSL to choose its schema-engine build (used by the migrate target).
RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /app

# Every workspace manifest is copied so `npm ci` sees a lockfile in sync with the
# workspaces, but only the server and the Asset_Generator are installed.
COPY package.json package-lock.json tsconfig.base.json ./
COPY shared/package.json shared/
COPY client/package.json client/
COPY scripts/package.json scripts/
COPY server/package.json server/prisma.config.ts server/
COPY server/prisma server/prisma
# The server's postinstall runs `prisma generate` into server/src/generated/prisma.
RUN npm ci --no-audit --no-fund \
  --workspace @hollowmere/server --workspace @hollowmere/scripts

COPY shared/tsconfig.json shared/
COPY shared/src shared/src
COPY scripts/tsconfig.json scripts/
COPY scripts/src scripts/src
COPY server/tsconfig.json server/
COPY server/src server/src

# assets/ is generated output and is excluded from the build context; the
# Asset_Generator is deterministic, so this rebuilds the same files as `npm run assets`.
# The server reads the office Map_File and the part catalog from it at startup.
RUN npm run assets \
  && test -f assets/maps/hollowmere-office.json \
  && test -f assets/characters/part-catalog.json

# ---------------------------------------------------------------------------
# migrate: one-off schema migration job. Run it once per release, before the new
# World_Server tasks start. It runs the server's `db:migrate` script (prisma migrate deploy).
# ---------------------------------------------------------------------------
FROM build AS migrate
ENV NODE_ENV=production
USER node
WORKDIR /app/server
# `npm run` puts /app/node_modules/.bin (the hoisted Prisma CLI) on PATH.
CMD ["npm", "run", "db:migrate"]

# ---------------------------------------------------------------------------
# prod-deps: the server's production dependencies only.
# ---------------------------------------------------------------------------
FROM ${NODE_IMAGE} AS prod-deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY shared/package.json shared/
COPY client/package.json client/
COPY scripts/package.json scripts/
COPY server/package.json server/
# --ignore-scripts skips the server's `prisma generate` postinstall (the generated
# client is copied from the build stage) and engine downloads the runtime never uses:
# the server talks to PostgreSQL through @prisma/adapter-pg (node-postgres).
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund \
  --workspace @hollowmere/server \
  && npm cache clean --force

# ---------------------------------------------------------------------------
# runtime: the World_Server.
# ---------------------------------------------------------------------------
FROM ${NODE_IMAGE} AS runtime
ENV NODE_ENV=production \
  PORT=2567
WORKDIR /app

COPY --from=prod-deps /app ./
COPY tsconfig.base.json ./
COPY shared/tsconfig.json shared/
COPY shared/src shared/src
COPY server/tsconfig.json server/
# server/src from the build stage includes the generated Prisma client.
COPY --from=build /app/server/src server/src
# Only the two generated files the server reads; the client serves every other asset.
COPY --from=build /app/assets/maps/hollowmere-office.json assets/maps/
COPY --from=build /app/assets/characters/part-catalog.json assets/characters/

# Amazon RDS certificate authorities, so node-postgres can verify the database
# certificate (DATABASE_URL with sslmode=verify-full). NODE_EXTRA_CA_CERTS adds them
# to Node's built-in CA list.
ADD --chmod=644 https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem \
  /etc/ssl/certs/rds-global-bundle.pem
ENV NODE_EXTRA_CA_CERTS=/etc/ssl/certs/rds-global-bundle.pem

# Files stay owned by root, so the server process cannot modify its own code.
USER node
WORKDIR /app/server
EXPOSE 2567

HEALTHCHECK --interval=15s --timeout=5s --start-period=30s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:' + (process.env.PORT || 2567) + '/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]

# Node runs as PID 1 with no npm or tsx CLI wrapper, so SIGTERM reaches the server
# directly; Colyseus then disposes every room, closes the sockets, and runs the
# server's shutdown hook (Prisma disconnect) before exiting.
STOPSIGNAL SIGTERM
CMD ["node", "--import", "tsx", "src/index.ts"]
