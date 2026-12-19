# syntax=docker/dockerfile:1

ARG NODE_VERSION=24
ARG BUN_VERSION=1.3.14

# Install and build stages run on the build machine's own architecture: their
# output is JavaScript, the same for every platform, plus sharp's native code,
# downloaded ready-made for the architecture of the image. The final stages only
# copy files, with no RUN, so building them for another architecture needs no
# emulation.

# All dependencies, to build.
FROM --platform=$BUILDPLATFORM oven/bun:${BUN_VERSION} AS install
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile --ignore-scripts

# Runtime dependencies only. Native ones must come ready-made, like sharp: a
# module compiled here would only work on the build machine's architecture.
FROM --platform=$BUILDPLATFORM oven/bun:${BUN_VERSION} AS deps
ARG TARGETARCH
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile --production --ignore-scripts \
  --os linux --cpu "$(echo "$TARGETARCH" | sed s/amd64/x64/)"

# Build the app with Node, as in development.
FROM --platform=$BUILDPLATFORM node:${NODE_VERSION}-slim AS build
WORKDIR /app
COPY --from=install /app/node_modules ./node_modules
COPY . .
RUN npm run build && mkdir /empty

# The web app: interface and server functions.
FROM node:${NODE_VERSION}-slim AS web
ARG APP_VERSION=dev
ARG APP_COMMIT=
ARG APP_BUILT_AT=
ENV NODE_ENV=production \
    PORT=3000 \
    APP_VERSION=${APP_VERSION} \
    APP_COMMIT=${APP_COMMIT} \
    APP_BUILT_AT=${APP_BUILT_AT}
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY package.json ./
COPY drizzle ./drizzle
COPY scripts/migrate.ts scripts/start.ts ./scripts/
COPY src/env.ts ./src/
COPY src/db/pool.ts ./src/db/
# App data, such as photos, lives in a volume owned by the app's user.
COPY --from=build --chown=node:node /empty /data
VOLUME /data
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:' + process.env.PORT + '/api/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", "scripts/start.ts"]

# Long tasks, such as reading recipes: the same app, in another role.
FROM web AS worker
ENV APP_ROLE=worker

# Scheduled backups and restore, run next to the database.
FROM postgres:18-alpine AS backup
COPY docker/backup/entrypoint.sh /usr/local/bin/backup-entrypoint
COPY docker/backup/backup.sh /usr/local/bin/backup
COPY docker/backup/restore.sh /usr/local/bin/restore
VOLUME /backups
ENTRYPOINT ["backup-entrypoint"]
