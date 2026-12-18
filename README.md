# Abondance

A self-hostable kitchen management web app: recipes, pantry, meal planning and shopping list.

The project is in early development and not ready for daily use yet.

- [Installation](docs/install.md)
- [Specifications](docs/specs.md)
- [Design guide](docs/design.md)
- [Roadmap](https://github.com/ThomasRbn/Abondance/milestones)

## Development

Requires [Bun](https://bun.sh), [Node.js](https://nodejs.org) 24 and [Docker](https://www.docker.com).

```bash
cp .env.example .env
bun install
bun run db:up      # start PostgreSQL in Docker
bun run db:migrate # apply migrations
bun run dev        # http://localhost:3000
```

| Command                 | Purpose                                              |
| ----------------------- | ---------------------------------------------------- |
| `bun run test`          | Run the tests (database tests need `bun run db:up`)  |
| `bun run check`         | Lint and format with Biome                           |
| `bun run fix`           | Apply safe Biome fixes                               |
| `bun run typecheck`     | Check types                                          |
| `bun run i18n:check`    | Check that every message is translated               |
| `bun run secrets:check` | Scan the whole history for secrets (needs Docker)    |
| `bun run build`         | Build for production                                 |
| `bun run start`         | Run the production build (migrations, then the app)  |
| `bun run db:generate`   | Create a migration after changing `src/db/schema.ts` |
| `bun run db:studio`     | Browse the database                                  |
| `bun run db:down`       | Stop PostgreSQL                                      |

## Translations and formats

All interface text lives in `messages/`, one JSON file per language. French (`fr.json`) is the reference: add every new message there first, then translate it in the other files. In the code, call the generated function with `m.message_id()` from `@/paraglide/messages`. The Vite plugin, `bun run typecheck` and the tests regenerate `src/paraglide/`, which is not committed.

Name messages in `snake_case`, starting with the screen or component they belong to, such as `recipe_edit_title`.

To add a language, add its code to `locales` in `project.inlang/settings.json` and create its file in `messages/`. No code change is needed.

Never write a date, number or price format by hand: use `useFormatter()` from `@/lib/use-formatter`. It combines the person's language with the household's region and currency, set in Settings.

## Secrets and personal data

The repository is public. Never commit:

- keys, passwords and tokens: they go in `.env`, which is ignored. `.env.example` lists the variables with development values only.
- photos, receipts, shopping lists, store sessions, database dumps or anything else from a real household.
- recipes copied from books or websites. Tests and examples use recipes written for the project, with made-up names and quantities.

Three checks catch secrets:

- A pre-commit hook scans staged changes with [gitleaks](https://github.com/gitleaks/gitleaks), installed or through Docker. `bun install` turns it on.
- GitHub push protection rejects a push that contains a known token format.
- CI scans the whole history on pull requests and on pushes to `master`.

If a secret is ever pushed, revoke it first: removing it from the history is not enough.

## License

[AGPL-3.0](LICENSE)
