import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest"
import { createDb, runMigrations } from "@/db/client"
import { settings } from "@/db/schema"
import { readSettings, writeRegionalSettings } from "./settings.server"

const url = process.env.TEST_DATABASE_URL

describe.skipIf(!url)("household settings", () => {
  const { db, pool } = createDb(url ?? "")

  beforeAll(async () => {
    await runMigrations(db)
  })

  beforeEach(async () => {
    await db.delete(settings)
  })

  afterAll(async () => {
    await pool.end()
  })

  it("starts with the defaults", async () => {
    expect(await readSettings(db)).toEqual({
      defaultServings: 2,
      currency: "EUR",
      region: "FR",
    })
  })

  it("only allows a single row", async () => {
    await db.insert(settings).values({})
    await expect(db.insert(settings).values({ id: 2 })).rejects.toThrow()
  })

  it("saves the region and currency", async () => {
    await readSettings(db)
    await writeRegionalSettings(db, { region: "CH", currency: "CHF" })
    expect(await readSettings(db)).toMatchObject({
      region: "CH",
      currency: "CHF",
    })
  })

  it("creates the row when saving first", async () => {
    await writeRegionalSettings(db, { region: "BE", currency: "EUR" })
    expect(await readSettings(db)).toMatchObject({ region: "BE" })
  })

  it("rejects malformed codes", async () => {
    await expect(
      db.insert(settings).values({ region: "France" })
    ).rejects.toThrow()
    await expect(
      db.insert(settings).values({ currency: "eur" })
    ).rejects.toThrow()
  })
})
