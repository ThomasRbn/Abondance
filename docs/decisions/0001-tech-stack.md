# 0001: Tech stack

- Status: accepted
- Date: 2026-12-17
- Issue: #2

## Context

Abondance is a self-hosted web app, used mostly on phones. Besides the web interface, it runs long tasks that must not happen inside a web request: importing recipes with AI, filling an online grocery cart through a dedicated browser, and sending notifications.

Anyone should be able to install it with as few services as possible (see [specs](../specs.md)).

## Decision

One language, TypeScript, in a single repository, deployed as three containers:

| Service | Role |
|---|---|
| **web** | The TanStack Start app: interface and server functions |
| **worker** | Long tasks: imports, cart filling, notifications |
| **db** | PostgreSQL |

| Need | Choice |
|---|---|
| Full-stack framework | [TanStack Start](https://tanstack.com/start) 1.x (React) |
| Database | PostgreSQL |
| Database access | Drizzle ORM |
| Job queue | pg-boss |
| UI | Tailwind CSS and shadcn/ui |
| Authentication | Better Auth |
| Translations | Paraglide |
| Offline use and notifications | Service worker and Web Push |
| Validation | Zod |
| Browser automation | Playwright |
| Tests | Vitest, and Playwright for end-to-end tests |

### Rules that follow

- Long tasks always go through the queue and run in the worker.
- A job is created in the same transaction as the data it relates to.
- The rest of the app uses jobs through a small internal interface, so the queue can be replaced later.
- AI keys and grocery site sessions stay on the server side.
- AI responses, forms and connector data are validated with Zod.
- Follow the official TanStack Start 1.x docs: guides written for the release candidate may use removed APIs.

## Alternatives considered

- **SQLite instead of PostgreSQL**: one file and simpler backups, but less suited to the web app and the worker writing at the same time.
- **RabbitMQ instead of pg-boss**: built for much higher volumes. It would add a service to install, monitor and back up, and could not create a job in the same transaction as the data. Abondance expects only a few jobs a week.
- **Redis with BullMQ**: also adds a service, with no benefit at this scale.

## Consequences

- Self-hosters run three containers: web, worker and PostgreSQL. The worker image includes a browser for Playwright.
- A single backup of PostgreSQL covers both data and pending jobs. Photos are backed up separately (#6).
- Moving to RabbitMQ later would only require a new implementation of the internal job interface.
- Package manager, repository layout and tooling are chosen in #4.
