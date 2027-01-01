# Contributing to Abondance

Abondance is a self-hosted kitchen management app in TypeScript ([TanStack Start](https://tanstack.com/start), React, PostgreSQL, Drizzle ORM). See [ADR 0001](docs/decisions/0001-tech-stack.md) for the stack, [docs/specs.md](docs/specs.md) for product behavior and [docs/design.md](docs/design.md) for UI guidelines.

## Prerequisites

- [Bun](https://bun.sh) — exact version pinned in [`package.json`](package.json) (`packageManager`: `bun@1.3.14`)
- [Node.js](https://nodejs.org) 24 — pinned in [`.node-version`](.node-version) (used by the production start, migration and E2E server scripts)
- [Docker](https://www.docker.com) with the Compose plugin — for PostgreSQL, optional local S3 storage, Docker tests and secret scanning
- Optional: [gitleaks](https://github.com/gitleaks/gitleaks) for faster pre-commit secret scans (otherwise the hook uses Docker)
- Optional: Playwright's Chromium browser for end-to-end tests (`bunx playwright install chromium`, or `bunx playwright install --with-deps chromium` on Linux)

## Running locally

```bash
cp .env.example .env
bun install
bun run db:up      # start PostgreSQL in Docker
bun run db:migrate # apply migrations
bun run dev        # http://localhost:3000
```

`bun run db:up` starts `postgres:18-alpine` from [`compose.yaml`](compose.yaml) on `127.0.0.1:5432` (override with `POSTGRES_PORT`) and initializes both `abondance` (development) and `abondance_test` (tests) via [`docker/postgres/init/01-test-database.sql`](docker/postgres/init/01-test-database.sql).

### Environment variables

Defaults in [`.env.example`](.env.example) match [`compose.yaml`](compose.yaml) for local development. All runtime variables are validated by [`src/env.ts`](src/env.ts):

| Variable              | Purpose                                                                                                                                                                                                                |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`        | PostgreSQL URL for the app (`postgres://…`). Required.                                                                                                                                                                 |
| `TEST_DATABASE_URL`   | PostgreSQL URL for automated tests. Tests needing a database skip without it.                                                                                                                                          |
| `DATA_DIR`            | Folder for local photo storage and `.auth-secret` (`./data` in `.env.example`, ignored by git; defaults to `/data` when unset).                                                                                        |
| `AUTH_SECRET`         | Optional session signing and AI key encryption secret (32+ chars). Auto-generated in `<DATA_DIR>/.auth-secret` or memory when unset.                                                                                   |
| `APP_URL`             | Optional public `http://` or `https://` URL.                                                                                                                                                                           |
| `APP_ROLE`            | Optional `web` or `worker`. Leave unset in development so one process serves HTTP and runs background jobs.                                                                                                            |
| `TEST_S3_ENDPOINT`    | Enables S3 storage tests (`http://localhost:7070` after `bun run s3:up`).                                                                                                                                              |
| `S3_*`                | Optional S3-compatible photo storage (`S3_ENDPOINT`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`; `S3_REGION` defaults to `us-east-1`). If any `S3_*` variable is set, all four required ones must be set. |
| `OPEN_FOOD_FACTS_URL` | Optional alternate Open Food Facts base URL (`http://` or `https://`), such as a mirror. Defaults to `https://world.openfoodfacts.org`.                                                                                |

### Photo storage locally

By default, photos are stored on disk under `DATA_DIR` (`./data/photos/<id>/<size>.webp`), which is gitignored.

To run tests against S3-compatible storage too, start the local test gateway (`versity/versitygw` in `tmpfs`) and set `TEST_S3_ENDPOINT=http://localhost:7070` in `.env`:

```bash
bun run s3:up
```

### Common commands

| Command                 | Purpose                                               |
| ----------------------- | ----------------------------------------------------- |
| `bun run dev`           | Start the dev server on `http://localhost:3000`       |
| `bun run build`         | Build the production bundle                           |
| `bun run start`         | Run the production build (applies migrations first)   |
| `bun run check`         | Lint and format check with Biome                      |
| `bun run fix`           | Apply safe Biome lint and format fixes                |
| `bun run typecheck`     | Compile i18n messages and check TypeScript types      |
| `bun run i18n:check`    | Check translation files with Inlang                   |
| `bun run secrets:check` | Scan the whole git history for secrets (needs Docker) |
| `bun run db:up`         | Start local PostgreSQL                                |
| `bun run s3:up`         | Start local S3 gateway for storage tests              |
| `bun run db:down`       | Stop local Docker Compose services                    |
| `bun run db:generate`   | Generate a migration after editing `src/db/schema.ts` |
| `bun run db:migrate`    | Apply pending migrations to `DATABASE_URL`            |
| `bun run db:studio`     | Browse the local database with Drizzle Studio         |

## Test suites

Tests live next to the code they cover (`src/**/*.test.{ts,tsx}`), except built-app and Docker suites, which live in [`tests/`](tests/).

| Command               | Needs                                                                                                                                        | What it covers                                                                                                                                                                                                                      |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `bun run test`        | Nothing for pure unit/component tests; `TEST_DATABASE_URL` (`bun run db:up`) for DB tests; `TEST_S3_ENDPOINT` (`bun run s3:up`) for S3 tests | `src/**/*.test.{ts,tsx}`: domain logic, validation, migrations, translations, storage and components. Use `bun run test:watch` while developing.                                                                                    |
| `bun run test:server` | `bun run build` first, `TEST_DATABASE_URL` (`bun run db:up`); `TEST_S3_ENDPOINT` for S3 cases                                                | `tests/server/`: the built app run as in production (`node scripts/start.ts`), including `/api/health`, static assets, auth, photos, exports, AI, startup/shutdown, deploy script tests and a proxy that cuts or stalls PostgreSQL. |
| `bun run test:e2e`    | `bun run build` first, `TEST_DATABASE_URL` (`bun run db:up`), Playwright Chromium                                                            | `tests/e2e/`: the built app in Chromium on desktop and phone viewports (uses a fresh `abondance_e2e` database, temp `DATA_DIR` and a local fake Open Food Facts server).                                                            |
| `bun run test:docker` | Docker                                                                                                                                       | `tests/docker/`: builds the `web`, `worker` and `backup` images and runs `deploy/compose.yaml` (install, backups, restores, damaged archives, full disk, interruptions, updates, crashes).                                          |
| `bun run test:all`    | All of the above                                                                                                                             | Runs `test`, `build`, `test:server`, `test:e2e` and `test:docker` in order.                                                                                                                                                         |

Each database test that modifies the schema creates and drops its own temporary database.

AI tests use a fake service. To test against a real AI service (which may cost money), set `TEST_DATABASE_URL`, `TEST_AI_URL`, `TEST_AI_MODEL` and, if needed, `TEST_AI_KEY`, then run:

```bash
bunx vitest run --project unit src/ai/live.test.ts
```

## Code style, types and translations

### Lint and typecheck

- Run `bun run check` (or `bun run fix`) for [Biome](https://biomejs.dev) linting, formatting and import sorting (rules are in [`biome.json`](biome.json); CI runs `bunx biome ci`).
- Run `bun run typecheck` to compile Paraglide messages and run `tsc --noEmit`.

### Translations and formatting (i18n)

All interface text lives in [`messages/`](messages/), one JSON file per locale (`fr.json`, `en.json`).

- **French (`messages/fr.json`) is the reference** (`baseLocale: "fr"` in [`project.inlang/settings.json`](project.inlang/settings.json)). Add every new message in `messages/fr.json` first, then translate it in all other locale files.
- Use `m.message_id()` from `@/paraglide/messages` in code. `src/paraglide/` is generated by Vite, `bun run i18n:compile`, `bun run typecheck` and Vitest, and is not committed.
- Run `bun run i18n:check` and `bun run test`. [`src/messages.test.ts`](src/messages.test.ts) enforces:
  - exact key parity and identical `{parameter}` names across all locales;
  - `snake_case` keys (`^[a-z][a-z0-9_]*$`), starting with the screen or component name (such as `recipe_edit_title`);
  - no empty values or leading/trailing whitespace;
  - typographic apostrophes (`’`) and ellipses (`…`) instead of `'` and `...`;
  - in `messages/fr.json`, no-break spaces (never regular spaces) before `:`, `;`, `!`, `?`, `»` and after `«`.
- To add a language, add its code to `locales` in [`project.inlang/settings.json`](project.inlang/settings.json) and add `messages/<locale>.json`. No code change is needed.
- Never format dates, numbers or prices by hand: use `useFormatter()` from `@/lib/use-formatter`.

## Database migrations

The schema is defined in [`src/db/schema.ts`](src/db/schema.ts) and Drizzle is configured in [`drizzle.config.ts`](drizzle.config.ts) (`casing: "snake_case"`, output `./drizzle`).

After changing `src/db/schema.ts`:

```bash
bun run db:generate
bun run db:migrate
```

Commit the generated files under [`drizzle/`](drizzle/). CI runs `bun run db:generate` and fails if `drizzle/` has uncommitted or untracked changes.

## Commit hooks

Running `bun install` enables the repository's hooks via the `prepare` script (`git config core.hooksPath .githooks`).

[`.githooks/pre-commit`](.githooks/pre-commit) scans staged changes with `gitleaks` (locally if installed, otherwise via `ghcr.io/gitleaks/gitleaks:v8.30.1` in Docker). If neither is available, it prints a warning and lets CI scan the commit.

## Secrets and personal data

This repository is public. Never commit:

- keys, passwords, tokens or certificates — keep them in `.env` (which is gitignored); `.env.example` holds development defaults only;
- photos, receipts, shopping lists, store browser sessions, database dumps or any other data from a real household;
- recipes copied from books or websites — tests and examples must use recipes written for the project, with invented names and quantities.

Three layers check for secrets:

1. The pre-commit hook scans staged changes with `gitleaks`.
2. GitHub push protection blocks pushes matching known secret formats.
3. CI scans the entire git history on pull requests and pushes to `master` (also runnable locally with `bun run secrets:check`).

If a secret is ever pushed, revoke it first: removing it from git history is not enough.

## Retailer connectors

Online carts currently use universal mode only (a prompt for an external browser-capable AI agent and a report import). There is no retailer connector yet and its contract is not defined (issues #42 and #43 are open). See [docs/online-cart.md](docs/online-cart.md) before working on cart or retailer integration.

## Pull requests and CI

Fill in [`.github/pull_request_template.md`](.github/pull_request_template.md): explain what changes and why, link the issue (`Closes #…`), and verify the checklist (tests covering edge cases, failures, concurrency and interruptions; no secrets or real household data; original test recipes; new UI text added to `messages/fr.json` and translated).

On every pull request, [`.github/workflows/ci.yml`](.github/workflows/ci.yml) runs:

1. **`secrets`** — full-history `gitleaks` scan.
2. **`check-code`** — `bun install --frozen-lockfile`, `bunx biome ci`, `bun run i18n:check`, `bun run typecheck`, `bun run db:generate` drift check on `drizzle/`, `bun run test` (with PostgreSQL 18 and S3), `bun run build`, and `bun run test:server`.
3. **`check-e2e`** — `bun run build` and `bun run test:e2e` (Chromium desktop and phone with PostgreSQL 18).
4. **`docker-test`** — builds the `web`, `worker` and `backup` images and runs the `backup`, `compose` and `lifecycle` suites under `tests/docker/`.
5. **`image`** — verifies multi-architecture (`linux/amd64`, `linux/arm64`) builds of `web`, `worker` and `backup` (publishing to GHCR with attestations happens on `master` only).
