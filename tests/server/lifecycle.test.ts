import { Agent, request } from "node:http"
import { Client } from "pg"
import { afterEach, describe, expect, it } from "vitest"
import { createTemporaryDatabase, testDatabaseUrl } from "@/test/database"
import { migrateDatabase } from "../../scripts/migrate"
import { startChaosProxy } from "./chaos-proxy"
import { type RunningServer, startServer } from "./harness"

describe.skipIf(!testDatabaseUrl)("server lifecycle", () => {
  const cleanups: (() => unknown)[] = []
  afterEach(async () => {
    for (const cleanup of cleanups.splice(0).reverse()) await cleanup()
  })

  async function freshDatabase() {
    const database = await createTemporaryDatabase(testDatabaseUrl ?? "")
    cleanups.push(database.drop)
    return database
  }

  async function run(env: Record<string, string>, waitForReady = true) {
    const server = await startServer(env, { waitForReady })
    cleanups.push(() => server.stop("SIGKILL"))
    return server
  }

  async function exitWithin(server: RunningServer, ms: number) {
    const timer = new Promise<"timeout">((resolve) =>
      setTimeout(() => resolve("timeout"), ms)
    )
    return Promise.race([server.exited, timer])
  }

  describe("configuration", () => {
    it("refuses to start without a database URL, naming the setting", async () => {
      const server = await run({}, false)
      expect(await exitWithin(server, 5000)).toBe(1)
      expect(server.output()).toMatch(/Invalid configuration/)
      expect(server.output()).toMatch(/DATABASE_URL/)
    })

    it("refuses a URL that is not PostgreSQL, without printing it", async () => {
      const server = await run(
        { DATABASE_URL: "mysql://abondance:hunter2-secret@db/abondance" },
        false
      )
      expect(await exitWithin(server, 5000)).toBe(1)
      expect(server.output()).toMatch(/DATABASE_URL/)
      expect(server.output()).not.toContain("hunter2-secret")
    })

    it("stops when the database cannot be reached, so Docker restarts it", async () => {
      const server = await run(
        { DATABASE_URL: "postgres://abondance:x@127.0.0.1:1/abondance" },
        false
      )
      expect(await exitWithin(server, 10_000)).not.toBe("timeout")
      expect(server.process.exitCode).not.toBe(0)
      expect(server.output()).toMatch(/ECONNREFUSED/)
    })

    it("stops when the database never answers at startup", async () => {
      const target = new URL(testDatabaseUrl ?? "")
      const proxy = await startChaosProxy({
        host: target.hostname,
        port: Number(target.port || 5432),
      })
      cleanups.push(() => proxy.close())
      proxy.set("blackhole")
      target.hostname = "127.0.0.1"
      target.port = String(proxy.port)

      const server = await run({ DATABASE_URL: target.toString() }, false)
      expect(await exitWithin(server, 30_000)).not.toBe("timeout")
      expect(server.process.exitCode).not.toBe(0)
    })

    it("does not print the database password when it fails", async () => {
      const url = new URL(testDatabaseUrl ?? "")
      url.pathname = "/abondance_missing_database"
      url.password = "visible-if-leaked"
      const server = await run({ DATABASE_URL: url.toString() }, false)
      await exitWithin(server, 10_000)
      expect(server.output()).not.toContain("visible-if-leaked")
    })

    it("refuses a short AUTH_SECRET without printing it", async () => {
      const shortSecret = "short-leaked-secret"
      const server = await run(
        {
          DATABASE_URL: testDatabaseUrl ?? "",
          AUTH_SECRET: shortSecret,
        },
        false
      )
      expect(await exitWithin(server, 5000)).toBe(1)
      expect(server.output()).toMatch(/AUTH_SECRET/)
      expect(server.output()).not.toContain(shortSecret)
    })

    it("listens on the port it is given", async () => {
      const { url } = await freshDatabase()
      const server = await run({ DATABASE_URL: url })
      expect(server.output()).toContain(`:${new URL(server.url).port}/`)
    })
  })

  it("links recipes from before the catalog when it starts", async () => {
    const { url } = await freshDatabase()
    await migrateDatabase(url)
    const client = new Client({ connectionString: url })
    await client.connect()
    cleanups.push(() => client.end())
    await client.query(`
      with created as (
        insert into recipe (title, servings) values ('Soupe', 2) returning id
      )
      insert into recipe_ingredient (recipe_id, position, name)
      select id, position, name from created,
        (values (0, 'Oignons'), (1, 'Sel'), (2, 'oignon')) line (position, name)
    `)
    await run({ DATABASE_URL: url })
    const { rows } = await client.query(`
      select line.name, ingredient.name as ingredient
      from recipe_ingredient line
      left join ingredient on ingredient.id = line.ingredient_id
      order by position
    `)
    expect(rows).toEqual([
      { name: "Oignons", ingredient: "Oignons" },
      { name: "Sel", ingredient: "Sel" },
      { name: "oignon", ingredient: "Oignons" },
    ])
  })

  describe("shutdown", () => {
    it.each(["SIGTERM", "SIGINT"] as const)(
      "stops at once and cleanly on %s",
      async (signal) => {
        const { url } = await freshDatabase()
        const server = await run({ DATABASE_URL: url })
        await fetch(`${server.url}/api/health`)
        const started = Date.now()
        server.process.kill(signal)
        expect(await exitWithin(server, 5000)).toBe(0)
        expect(Date.now() - started).toBeLessThan(3000)
      }
    )

    it("does not wait for idle keep-alive connections", async () => {
      const { url } = await freshDatabase()
      const server = await run({ DATABASE_URL: url })
      const agent = new Agent({ keepAlive: true })
      cleanups.push(() => agent.destroy())
      await new Promise<void>((resolve, reject) => {
        request(`${server.url}/api/health`, { agent }, (res) => {
          res.resume()
          res.on("end", resolve)
        })
          .on("error", reject)
          .end()
      })
      server.process.kill("SIGTERM")
      expect(await exitWithin(server, 5000)).toBe(0)
    })

    it("stops even while a request waits on a stalled database", async () => {
      const { url } = await freshDatabase()
      const target = new URL(url)
      const proxy = await startChaosProxy({
        host: target.hostname,
        port: Number(target.port || 5432),
      })
      cleanups.push(() => proxy.close())
      target.hostname = "127.0.0.1"
      target.port = String(proxy.port)
      const server = await run({ DATABASE_URL: target.toString() })

      proxy.set("blackhole")
      const pending = fetch(`${server.url}/api/health`).catch(() => null)
      await new Promise((resolve) => setTimeout(resolve, 300))
      server.process.kill("SIGTERM")
      // Docker gives 10 seconds before killing.
      expect(await exitWithin(server, 10_000)).not.toBe("timeout")
      await pending
    })

    it("keeps the data when restarted", async () => {
      const { url } = await freshDatabase()
      const first = await run({ DATABASE_URL: url })
      expect((await fetch(`${first.url}/settings`)).status).toBe(200)
      await first.stop()
      const second = await run({ DATABASE_URL: url })
      const response = await fetch(`${second.url}/api/health`)
      expect(response.status).toBe(200)
    })
  })
})
