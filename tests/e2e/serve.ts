// Starts the built app on a fresh database and folder for the browser tests:
// node tests/e2e/serve.ts
import { spawn } from "node:child_process"
import { rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import pg from "pg"

const base = process.env.TEST_DATABASE_URL
if (!base) throw new Error("Set TEST_DATABASE_URL")

const name = "abondance_e2e"
const admin = new URL(base)
admin.pathname = "/postgres"
const client = new pg.Client({ connectionString: admin.toString() })
await client.connect()
await client.query(`drop database if exists "${name}" with (force)`)
await client.query(`create database "${name}"`)
await client.end()

const url = new URL(base)
url.pathname = `/${name}`
// Emptied at the start, like the database: Playwright kills this process.
const folder = join(tmpdir(), "abondance-e2e")
rmSync(folder, { recursive: true, force: true })
const server = spawn(process.execPath, ["scripts/start.ts"], {
  env: {
    ...process.env,
    DATABASE_URL: url.toString(),
    DATA_DIR: folder,
    NODE_ENV: "production",
  },
  stdio: "inherit",
})
for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.on(signal, () => server.kill(signal))
}
server.on("exit", (code) => process.exit(code ?? 1))
