import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { createDb, runMigrations } from "./client"
import { settings } from "./schema"

const url = process.env.TEST_DATABASE_URL

describe.skipIf(!url)("settings table", () => {
  const { db, pool } = createDb(url ?? "")

  beforeAll(async () => {
    await runMigrations(db)
    await db.delete(settings)
  })

  afterAll(async () => {
    await pool.end()
  })

  it("stores the household defaults", async () => {
    await db.insert(settings).values({})
    const [row] = await db.select().from(settings)
    expect(row).toMatchObject({ id: 1, defaultServings: 2, currency: "EUR" })
  })

  it("only allows a single row", async () => {
    await expect(db.insert(settings).values({ id: 2 })).rejects.toThrow()
  })
})
