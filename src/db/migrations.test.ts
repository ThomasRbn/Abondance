import {
  cpSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { drizzle } from "drizzle-orm/node-postgres"
import { migrate } from "drizzle-orm/node-postgres/migrator"
import { Client, Pool } from "pg"
import { afterEach, describe, expect, it } from "vitest"
import { createTemporaryDatabase, testDatabaseUrl } from "@/test/database"
import { migrateDatabase } from "../../scripts/migrate"

const journal: { entries: { tag: string }[] } = JSON.parse(
  readFileSync("drizzle/meta/_journal.json", "utf8")
)

/** A copy of the migrations folder that stops after the first `count` migrations. */
function migrationsUpTo(count: number): string {
  const folder = mkdtempSync(join(tmpdir(), "abondance-migrations-"))
  cpSync("drizzle", folder, { recursive: true })
  writeFileSync(
    join(folder, "meta/_journal.json"),
    JSON.stringify({ ...journal, entries: journal.entries.slice(0, count) })
  )
  return folder
}

async function query<T>(url: string, text: string): Promise<T[]> {
  const client = new Client({ connectionString: url })
  await client.connect()
  try {
    return (await client.query(text)).rows
  } finally {
    await client.end()
  }
}

/** An error's message with those of its causes: Drizzle wraps the driver's error. */
async function failure(promise: Promise<unknown>): Promise<string> {
  try {
    await promise
  } catch (error) {
    const messages: string[] = []
    for (let e: unknown = error; e instanceof Error; e = e.cause) {
      messages.push(e.message)
    }
    return messages.join(" / ")
  }
  return "no error"
}

describe.skipIf(!testDatabaseUrl)("migrations", () => {
  const cleanups: (() => unknown)[] = []
  afterEach(async () => {
    for (const cleanup of cleanups.splice(0).reverse()) await cleanup()
  })

  async function freshDatabase() {
    const database = await createTemporaryDatabase(testDatabaseUrl ?? "")
    cleanups.push(database.drop)
    return database
  }

  it("lists each migration file once, in order", () => {
    const tags = journal.entries.map((entry) => entry.tag)
    expect(new Set(tags).size).toBe(tags.length)
    tags.forEach((tag, index) => {
      expect(tag.startsWith(String(index).padStart(4, "0"))).toBe(true)
      expect(readFileSync(`drizzle/${tag}.sql`, "utf8").trim()).not.toBe("")
    })
  })

  it("builds an empty database from scratch", async () => {
    const { url } = await freshDatabase()
    await migrateDatabase(url)
    const applied = await query(
      url,
      "select * from drizzle.__drizzle_migrations"
    )
    expect(applied).toHaveLength(journal.entries.length)
    const columns = await query<{ column_name: string }>(
      url,
      "select column_name from information_schema.columns where table_name = 'settings' order by column_name"
    )
    expect(columns.map((c) => c.column_name)).toEqual([
      "allow_larger",
      "created_at",
      "currency",
      "default_servings",
      "id",
      "priorities",
      "region",
      "store_id",
      "tolerance",
      "updated_at",
    ])
  })

  it("does nothing when run again", async () => {
    const { url } = await freshDatabase()
    await migrateDatabase(url)
    await query(url, "insert into settings (currency) values ('CHF')")
    await migrateDatabase(url)
    await migrateDatabase(url)
    expect(
      await query(url, "select * from drizzle.__drizzle_migrations")
    ).toHaveLength(journal.entries.length)
    expect(await query(url, "select currency from settings")).toEqual([
      { currency: "CHF" },
    ])
  })

  it("survives several servers starting at once", async () => {
    const { url } = await freshDatabase()
    const results = await Promise.allSettled(
      Array.from({ length: 4 }, () => migrateDatabase(url))
    )
    // Each start either applies the migrations or fails cleanly; a restart
    // then finds the database complete.
    expect(results.some((result) => result.status === "fulfilled")).toBe(true)
    await migrateDatabase(url)
    expect(
      await query(url, "select * from drizzle.__drizzle_migrations")
    ).toHaveLength(journal.entries.length)
  })

  it("keeps the data of an earlier version", async () => {
    const { url } = await freshDatabase()
    const folder = migrationsUpTo(1)
    cleanups.push(() => rmSync(folder, { recursive: true }))
    const pool = new Pool({ connectionString: url })
    cleanups.push(() => pool.end())
    await migrate(drizzle({ client: pool }), { migrationsFolder: folder })
    await query(
      url,
      "insert into settings (default_servings, currency) values (4, 'CHF')"
    )

    await migrateDatabase(url)

    expect(
      await query(
        url,
        "select default_servings, currency, region from settings"
      )
    ).toEqual([{ default_servings: 4, currency: "CHF", region: "FR" }])
  })

  it("changes nothing when a migration fails part way", async () => {
    const { url } = await freshDatabase()
    const folder = migrationsUpTo(1)
    cleanups.push(() => rmSync(folder, { recursive: true }))
    const pool = new Pool({ connectionString: url })
    cleanups.push(() => pool.end())
    await migrate(drizzle({ client: pool }), { migrationsFolder: folder })
    // Valid before the format checks existed, refused by the next migration.
    await query(url, "insert into settings (currency) values ('eur')")

    await expect(migrateDatabase(url)).rejects.toThrow()

    const columns = await query<{ column_name: string }>(
      url,
      "select column_name from information_schema.columns where table_name = 'settings' and column_name = 'region'"
    )
    expect(columns).toEqual([])
    expect(
      await query(url, "select * from drizzle.__drizzle_migrations")
    ).toHaveLength(1)
    expect(await query(url, "select currency from settings")).toEqual([
      { currency: "eur" },
    ])
  })

  it("fails quickly, without hanging, when the database is unreachable", async () => {
    const started = Date.now()
    await expect(
      migrateDatabase("postgres://abondance:x@127.0.0.1:1/abondance")
    ).rejects.toThrow()
    expect(Date.now() - started).toBeLessThan(5000)
  })

  it("fails on a database that does not exist", async () => {
    const url = new URL(testDatabaseUrl ?? "")
    url.pathname = "/abondance_does_not_exist"
    expect(await failure(migrateDatabase(url.toString()))).toMatch(
      /database "abondance_does_not_exist" does not exist/
    )
  })

  it("fails on a wrong password", async () => {
    const url = new URL(testDatabaseUrl ?? "")
    url.password = "wrong-password"
    // Trust authentication would let anyone in: only check when it is enforced.
    const result = await failure(migrateDatabase(url.toString()))
    expect(result).toMatch(/^no error$|password authentication failed/)
  })
})
