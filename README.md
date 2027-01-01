# Abondance

A self-hostable kitchen management web app: recipes, pantry, meal planning and shopping list.

The project is in early development and not ready for daily use yet.

- [Installation](docs/install.md)
- [Automatic deployment](docs/deploy.md)
- [Online cart](docs/online-cart.md)
- [Recipe file format](docs/recipe-format.md)
- [Contributing](CONTRIBUTING.md)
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

See [CONTRIBUTING.md](CONTRIBUTING.md) for environment setup, test suites, linting, translations, database migrations, secret scanning and pull request checks.

## License

[AGPL-3.0](LICENSE)
