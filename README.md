# Abondance

A self-hostable kitchen management web app: recipes, pantry, meal planning and shopping list.

The project is in the design phase.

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

| Command               | Purpose                                              |
| --------------------- | ---------------------------------------------------- |
| `bun run test`        | Run the tests (database tests need `bun run db:up`)  |
| `bun run check`       | Lint and format with Biome                           |
| `bun run fix`         | Apply safe Biome fixes                               |
| `bun run typecheck`   | Check types                                          |
| `bun run build`       | Build for production                                 |
| `bun run db:generate` | Create a migration after changing `src/db/schema.ts` |
| `bun run db:studio`   | Browse the database                                  |
| `bun run db:down`     | Stop PostgreSQL                                      |

## License

[AGPL-3.0](LICENSE)
