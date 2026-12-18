# syntax=docker/dockerfile:1

ARG NODE_VERSION=24
ARG BUN_VERSION=1.3.14

# All dependencies, to build.
FROM oven/bun:${BUN_VERSION} AS install
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile --ignore-scripts

# Runtime dependencies only.
FROM oven/bun:${BUN_VERSION} AS deps
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile --production --ignore-scripts

# Build the app with Node, as in development.
FROM node:${NODE_VERSION}-slim AS build
WORKDIR /app
COPY --from=install /app/node_modules ./node_modules
COPY . .
RUN npm run build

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
# App data, such as photos, lives in a volume.
RUN mkdir /data && chown node:node /data
VOLUME /data
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:' + process.env.PORT + '/api/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", "scripts/start.ts"]

# Scheduled backups and restore, run next to the database.
FROM postgres:18-alpine AS backup
COPY docker/backup/entrypoint.sh /usr/local/bin/backup-entrypoint
COPY docker/backup/backup.sh /usr/local/bin/backup
COPY docker/backup/restore.sh /usr/local/bin/restore
VOLUME /backups
ENTRYPOINT ["backup-entrypoint"]
