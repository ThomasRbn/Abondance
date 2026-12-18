import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest"
import { createTemporaryDatabase, testDatabaseUrl } from "@/test/database"
import { startChaosProxy } from "./chaos-proxy"
import { eventually, type RunningServer, startServer } from "./harness"

/** The database goes away and comes back while the app is running. */
describe.skipIf(!testDatabaseUrl)("database failures while running", () => {
  let server: RunningServer
  let proxy: Awaited<ReturnType<typeof startChaosProxy>>
  let database: Awaited<ReturnType<typeof createTemporaryDatabase>>

  beforeAll(async () => {
    database = await createTemporaryDatabase(testDatabaseUrl ?? "")
    const target = new URL(database.url)
    proxy = await startChaosProxy({
      host: target.hostname,
      port: Number(target.port || 5432),
    })
    target.hostname = "127.0.0.1"
    target.port = String(proxy.port)
    server = await startServer({ DATABASE_URL: target.toString() })
  })

  afterAll(async () => {
    await server?.stop("SIGKILL")
    await proxy?.close()
    await database?.drop()
  })

  beforeEach(async () => {
    proxy.set("pass")
    await eventually(async () => {
      expect((await health()).status).toBe(200)
    })
  })

  async function health() {
    const started = Date.now()
    const response = await fetch(`${server.url}/api/health`, {
      signal: AbortSignal.timeout(20_000),
    })
    return {
      status: response.status,
      body: await response.json(),
      ms: Date.now() - started,
    }
  }

  it("reports the database as unavailable when connections are refused", async () => {
    proxy.set("reset")
    const result = await eventually(async () => {
      const result = await health()
      expect(result.status).toBe(503)
      return result
    })
    expect(result.body).toMatchObject({
      status: "error",
      database: "unavailable",
    })
  })

  it("recovers on its own when the database comes back", async () => {
    proxy.set("reset")
    await eventually(async () => expect((await health()).status).toBe(503))
    proxy.set("pass")
    await eventually(async () => expect((await health()).status).toBe(200))
    const page = await fetch(`${server.url}/settings`)
    expect(page.status).toBe(200)
  })

  it("answers the health check quickly when the database hangs", async () => {
    proxy.set("blackhole")
    const result = await health()
    expect(result.status).toBe(503)
    // Docker's health check gives up after 5 seconds.
    expect(result.ms).toBeLessThan(5000)
  })

  it("recovers after the database hung", async () => {
    proxy.set("blackhole")
    await health()
    proxy.set("pass")
    await eventually(async () => expect((await health()).status).toBe(200))
  })

  it("shows an error page, not a hang, when the database is down", async () => {
    proxy.set("reset")
    const response = await fetch(`${server.url}/settings`, {
      signal: AbortSignal.timeout(10_000),
    })
    expect(response.status).toBeGreaterThanOrEqual(500)
    const body = await response.text()
    expect(body).not.toMatch(/password|postgres:\/\//i)
  })

  it("keeps serving static files while the database is down", async () => {
    proxy.set("reset")
    const response = await fetch(`${server.url}/robots.txt`)
    expect(response.status).toBe(200)
  })

  it("never crashes, whatever happens to the database", async () => {
    for (let round = 0; round < 6; round++) {
      proxy.set(
        round % 3 === 0 ? "reset" : round % 3 === 1 ? "blackhole" : "pass"
      )
      await Promise.all(
        Array.from({ length: 20 }, () =>
          fetch(`${server.url}/api/health`, {
            signal: AbortSignal.timeout(8000),
          }).catch(() => null)
        )
      )
    }
    expect(server.process.exitCode).toBeNull()
    proxy.set("pass")
    await eventually(async () => expect((await health()).status).toBe(200))
  })
})
