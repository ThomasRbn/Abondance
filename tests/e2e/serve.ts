// Starts the built app on a fresh database and folder for the browser tests:
// node tests/e2e/serve.ts
import { spawn } from "node:child_process"
import { rmSync } from "node:fs"
import { createServer } from "node:http"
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
// Stands in for Open Food Facts, which knows a single product here.
const products = createServer((request, response) => {
  const isKnown = request.url?.startsWith("/api/v3/product/3000000000014?")
  response.statusCode = isKnown ? 200 : 404
  response.setHeader("Content-Type", "application/json")
  response.end(
    JSON.stringify(
      isKnown
        ? {
            result: { id: "product_found" },
            product: { product_name: "Semoule fine", quantity: "500 g" },
          }
        : { result: { id: "product_not_found" } }
    )
  )
})
await new Promise<void>((resolve) => {
  products.listen(0, "127.0.0.1", resolve)
})
const address = products.address()
if (!address || typeof address === "string") throw new Error("No port")
const server = spawn(process.execPath, ["scripts/start.ts"], {
  env: {
    ...process.env,
    DATABASE_URL: url.toString(),
    DATA_DIR: folder,
    OPEN_FOOD_FACTS_URL: `http://127.0.0.1:${address.port}`,
    NODE_ENV: "production",
  },
  stdio: "inherit",
})
for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.on(signal, () => server.kill(signal))
}
server.on("exit", (code) => process.exit(code ?? 1))
