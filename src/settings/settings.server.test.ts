import { eq, sql } from "drizzle-orm"
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest"
import { createDb, runMigrations } from "@/db/client"
import { settings } from "@/db/schema"
import { testDatabaseUrl } from "@/test/database"
import { readSettings, writeRegionalSettings } from "./settings.server"

describe.skipIf(!testDatabaseUrl)("household settings", () => {
  const { db, pool } = createDb(testDatabaseUrl ?? "")

  beforeAll(async () => {
    await runMigrations(db)
  })

  beforeEach(async () => {
    await db.delete(settings)
  })

  afterAll(async () => {
    await pool.end()
  })

  const timestamps = async () => {
    const [row] = await db
      .select({ createdAt: settings.createdAt, updatedAt: settings.updatedAt })
      .from(settings)
    if (!row) throw new Error("no row")
    return row
  }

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
    await expect(db.insert(settings).values({})).rejects.toThrow()
  })

  it("refuses to move the row to another id", async () => {
    await db.insert(settings).values({})
    await expect(
      db.update(settings).set({ id: 2 }).where(eq(settings.id, 1))
    ).rejects.toThrow()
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

  it("returns what it saved", async () => {
    expect(
      await writeRegionalSettings(db, { region: "JP", currency: "JPY" })
    ).toEqual({ defaultServings: 2, region: "JP", currency: "JPY" })
  })

  it("leaves the other settings alone", async () => {
    await db.insert(settings).values({ defaultServings: 6 })
    await writeRegionalSettings(db, { region: "CA", currency: "CAD" })
    expect(await readSettings(db)).toEqual({
      defaultServings: 6,
      region: "CA",
      currency: "CAD",
    })
  })

  it("saves the same values twice without trouble", async () => {
    await writeRegionalSettings(db, { region: "FR", currency: "EUR" })
    await writeRegionalSettings(db, { region: "FR", currency: "EUR" })
    expect(await db.select().from(settings)).toHaveLength(1)
  })

  it("records when the settings change, not when they are read", async () => {
    await readSettings(db)
    const created = await timestamps()
    await readSettings(db)
    expect(await timestamps()).toEqual(created)

    await writeRegionalSettings(db, { region: "DE", currency: "EUR" })
    const updated = await timestamps()
    expect(updated.createdAt).toEqual(created.createdAt)
    expect(updated.updatedAt.getTime()).toBeGreaterThan(
      created.updatedAt.getTime()
    )
  })

  it("rejects malformed codes", async () => {
    for (const values of [
      { region: "France" },
      { region: "fr" },
      { region: "F" },
      { region: "FRA" },
      { region: "" },
      { region: "F1" },
      { currency: "eur" },
      { currency: "EU" },
      { currency: "EURO" },
      { currency: "" },
      { currency: "€" },
    ]) {
      await expect(db.insert(settings).values(values)).rejects.toThrow()
    }
    expect(await db.select().from(settings)).toEqual([])
  })

  it("rejects malformed codes on update too", async () => {
    await readSettings(db)
    await expect(
      db.update(settings).set({ region: "fr" }).where(eq(settings.id, 1))
    ).rejects.toThrow()
    await expect(
      db
        .update(settings)
        .set({ currency: sql`'eu' || 'r'` })
        .where(eq(settings.id, 1))
    ).rejects.toThrow()
    expect(await readSettings(db)).toMatchObject({
      region: "FR",
      currency: "EUR",
    })
  })

  it("keeps the number of servings between 1 and 50", async () => {
    for (const defaultServings of [1, 50]) {
      await db.delete(settings)
      await db.insert(settings).values({ defaultServings })
    }
    for (const defaultServings of [0, -1, 51, 2 ** 31 - 1]) {
      await db.delete(settings)
      await expect(
        db.insert(settings).values({ defaultServings })
      ).rejects.toThrow()
    }
  })

  it("creates a single row when many people open the app at once", async () => {
    const results = await Promise.all(
      Array.from({ length: 25 }, () => readSettings(db))
    )
    for (const result of results) expect(result.region).toBe("FR")
    expect(await db.select().from(settings)).toHaveLength(1)
  })

  it("keeps one of the values when saves race", async () => {
    const choices = [
      { region: "FR", currency: "EUR" },
      { region: "CH", currency: "CHF" },
      { region: "US", currency: "USD" },
      { region: "JP", currency: "JPY" },
      { region: "GB", currency: "GBP" },
    ]
    await Promise.all(
      Array.from({ length: 30 }, (_, index) =>
        writeRegionalSettings(db, choices[index % choices.length] ?? choices[0])
      )
    )
    const rows = await db.select().from(settings)
    expect(rows).toHaveLength(1)
    const { region, currency } = await readSettings(db)
    // Never a mix of two saves: the region and currency go together.
    expect(choices).toContainEqual({ region, currency })
  })

  it("reads while saves are running", async () => {
    await readSettings(db)
    const reads: Promise<unknown>[] = []
    const writes: Promise<unknown>[] = []
    for (let index = 0; index < 20; index++) {
      writes.push(
        writeRegionalSettings(db, {
          region: index % 2 ? "BE" : "LU",
          currency: "EUR",
        })
      )
      reads.push(readSettings(db))
    }
    await Promise.all([...reads, ...writes])
    expect(["BE", "LU"]).toContain((await readSettings(db)).region)
  })
})
