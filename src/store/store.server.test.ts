import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest"
import { createDb, runMigrations } from "@/db/client"
import { settings, store } from "@/db/schema"
import { readSettings, writeRegionalSettings } from "@/settings/settings.server"
import { createTemporaryDatabase, testDatabaseUrl } from "@/test/database"
import type { StoreSettings } from "./store.schema"
import { readStoreSettings, writeStoreSettings } from "./store.server"

const defaults: StoreSettings = {
  store: null,
  priorities: ["price", "brand", "organic"],
  tolerance: 20,
  allowLarger: true,
}
const chosen: StoreSettings = {
  store: { retailer: "Example Drive", url: "https://drive.example.com/town" },
  priorities: ["organic", "price", "brand"],
  tolerance: 0,
  allowLarger: false,
}

describe.skipIf(!testDatabaseUrl)("the store settings", () => {
  // Its own database: other tests empty the settings.
  let database: Awaited<ReturnType<typeof createTemporaryDatabase>>
  let connection: ReturnType<typeof createDb>

  beforeAll(async () => {
    database = await createTemporaryDatabase(testDatabaseUrl ?? "")
    connection = createDb(database.url)
    await runMigrations(connection.db)
  })
  beforeEach(async () => {
    await connection.db.delete(settings)
    await connection.db.delete(store)
  })
  afterAll(async () => {
    await connection.pool.end()
    await database.drop()
  })

  it("starts without a store, then keeps what is chosen", async () => {
    const { db } = connection
    expect(await readStoreSettings(db)).toEqual(defaults)
    await writeStoreSettings(db, chosen)
    expect(await readStoreSettings(db)).toEqual(chosen)
  })

  it("saves first, and leaves the other settings alone", async () => {
    const { db } = connection
    await writeStoreSettings(db, chosen)
    await writeRegionalSettings(db, { region: "CH", currency: "CHF" })
    await writeStoreSettings(db, { ...chosen, tolerance: 50 })
    expect(await readSettings(db)).toMatchObject({
      region: "CH",
      currency: "CHF",
    })
    expect(await readStoreSettings(db)).toEqual({ ...chosen, tolerance: 50 })
  })

  it("finds a store again after another one, or none", async () => {
    const { db } = connection
    await writeStoreSettings(db, chosen)
    const [first] = await db.select().from(store)
    await writeStoreSettings(db, {
      ...chosen,
      store: { retailer: "Other", url: "https://other.example.com/" },
    })
    await writeStoreSettings(db, defaults)
    expect(await readStoreSettings(db)).toEqual(defaults)

    const renamed = { retailer: "Example", url: chosen.store?.url ?? "" }
    await writeStoreSettings(db, { ...chosen, store: renamed })
    expect((await readStoreSettings(db)).store).toEqual(renamed)
    const stores = await db.select().from(store)
    expect(stores).toHaveLength(2)
    expect(stores.map(({ id }) => id)).toContain(first?.id)
  })

  it("keeps one whole choice when saves race", async () => {
    const { db } = connection
    await Promise.all(
      Array.from({ length: 20 }, (_, index) =>
        writeStoreSettings(db, index % 2 ? chosen : defaults)
      )
    )
    expect([chosen, defaults]).toContainEqual(await readStoreSettings(db))
  })

  it("refuses preferences that make no sense", async () => {
    const { db } = connection
    for (const values of [
      { priorities: [] },
      { priorities: ["price" as const, "price" as const, "brand" as const] },
      { tolerance: -1 },
      { tolerance: 51 },
    ]) {
      await expect(db.insert(settings).values(values)).rejects.toThrow()
    }
  })
})
