import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest"
import { createDb, runMigrations } from "@/db/client"
import { barcode, ingredient, stockItem } from "@/db/schema"
import { createIngredient } from "@/ingredients/ingredients.server"
import { createTemporaryDatabase, testDatabaseUrl } from "@/test/database"
import { linkBarcode, scanBarcode } from "./barcodes.server"
import type { findProduct, Lookup } from "./open-food-facts.server"
import { type LinkInput, linkSchema, type ScanResult } from "./pantry.schema"
import { changeStock, listStock, undoMovement } from "./pantry.server"

const code = "3017620422003"
const storeCode = "2000000000008"

describe.skipIf(!testDatabaseUrl)("scanned products", () => {
  let database: Awaited<ReturnType<typeof createTemporaryDatabase>>
  let connection: ReturnType<typeof createDb>
  beforeAll(async () => {
    database = await createTemporaryDatabase(testDatabaseUrl ?? "")
    connection = createDb(database.url)
    await runMigrations(connection.db)
  })
  afterAll(async () => {
    await connection?.pool.end()
    await database?.drop()
  })
  beforeEach(async () => {
    for (const table of [stockItem, barcode, ingredient]) {
      await connection.db.delete(table)
    }
  })

  const finder = (lookup: Lookup) =>
    vi.fn<typeof findProduct>(async () => lookup)
  const rice: Lookup = {
    status: "found",
    product: {
      name: "Riz de l’Exemple",
      brand: "Exemple",
      amount: { quantity: 500, unit: "g" },
      kinds: ["Riz de l’Exemple", "Riz basmati", "Riz"],
    },
  }
  const down = finder({ status: "unavailable" })
  const scan = (find: typeof findProduct, scanned = code) =>
    scanBarcode(connection.db, scanned, "fr", find)
  const link = (input: Partial<LinkInput>) =>
    linkBarcode(connection.db, {
      code,
      name: "Riz",
      quantity: null,
      unit: null,
      movement: null,
      ...input,
    })
  const movementOf = (result: ScanResult | null) => {
    if (result?.status !== "added") throw new Error("not added")
    return result.movement
  }
  const pantry = async () =>
    (await listStock(connection.db, "fr")).map(({ name, amount }) => [
      name,
      amount.tracking === "exact" ? amount.quantity : amount.level,
    ])

  it("asks once, then knows the product by itself", async () => {
    const find = finder(rice)
    expect(await scan(find)).toMatchObject({
      status: "added",
      name: "Riz de l’Exemple",
      amount: { quantity: 500, unit: "g" },
    })
    expect(await scan(down)).toMatchObject({ status: "added" })
    expect(find).toHaveBeenCalledTimes(1)
    expect(down).not.toHaveBeenCalled()
    expect(await pantry()).toEqual([
      ["Riz de l’Exemple", 500],
      ["Riz de l’Exemple", 500],
    ])
  })

  it("finds the ingredient, the most precise one first", async () => {
    const { db } = connection
    const known = {
      staple: false,
      pieceGrams: null,
      gramsPer100Ml: null,
      aisle: null,
    }
    await createIngredient(db, { ...known, name: "Riz", synonyms: [] })
    await createIngredient(db, {
      ...known,
      name: "Basmati",
      synonyms: ["Riz basmati"],
    })
    expect(await scan(finder(rice))).toMatchObject({ name: "Basmati" })
    expect(await db.select().from(barcode)).toMatchObject([
      {
        name: "Basmati",
        product: "Riz de l’Exemple",
        brand: "Exemple",
        source: "open_food_facts",
      },
    ])
  })

  it("undoes a scan, and only that one", async () => {
    await scan(finder(rice))
    const last = movementOf(await scan(down))
    expect(await undoMovement(connection.db, last)).toBe(true)
    expect(await pantry()).toHaveLength(1)
  })

  it("adds nothing for an unknown code, until someone says what it is", async () => {
    expect(await scan(finder({ status: "not_found" }))).toEqual({
      status: "unknown",
      reason: "not_found",
    })
    expect(await scan(down)).toEqual({
      status: "unknown",
      reason: "unavailable",
    })
    expect(await pantry()).toEqual([])
    await link({ quantity: 1, unit: "kg" })
    expect(await scan(down)).toMatchObject({ name: "Riz" })
    expect(await pantry()).toEqual([
      ["Riz", 1],
      ["Riz", 1],
    ])
  })

  it("corrects what a scan put away, and the next ones", async () => {
    const movement = movementOf(await scan(finder(rice)))
    const again = movementOf(await link({ name: "Riz rond", movement }))
    expect(await pantry()).toEqual([["Riz rond", "full"]])
    expect(await scan(down)).toMatchObject({ name: "Riz rond" })
    const [known] = await connection.db.select().from(barcode)
    // The license still applies to what they said.
    expect(known).toMatchObject({
      product: "Riz de l’Exemple",
      source: "open_food_facts",
    })
    expect(await undoMovement(connection.db, again)).toBe(true)
    expect(await pantry()).toHaveLength(1)
  })

  it("leaves alone what has changed since the scan", async () => {
    const { db } = connection
    const movement = movementOf(await scan(finder(rice)))
    const [item] = await listStock(db, "fr")
    await changeStock(db, {
      id: item?.id ?? "",
      change: { type: "use", level: "opened" },
    })
    expect(await link({ name: "Riz rond", movement })).toBeNull()
    expect(await pantry()).toEqual([["Riz de l’Exemple", "opened"]])
    expect(await scan(down)).toMatchObject({ name: "Riz rond" })
  })

  it("never remembers a store’s own code, nor asks about it", async () => {
    const find = finder(rice)
    expect(await scan(find, storeCode)).toEqual({
      status: "unknown",
      reason: "store",
    })
    expect(await link({ code: storeCode })).toMatchObject({ status: "added" })
    expect(await scan(find, storeCode)).toMatchObject({ status: "unknown" })
    expect(find).not.toHaveBeenCalled()
    expect(await pantry()).toHaveLength(1)
  })

  it("adds two when a new product is scanned twice at once", async () => {
    const find = finder(rice)
    const results = await Promise.all([scan(find), scan(find)])
    expect(results.map(({ status }) => status)).toEqual(["added", "added"])
    expect(await connection.db.$count(barcode)).toBe(1)
    expect(await pantry()).toHaveLength(2)
  })
})

it("accepts only a real code, and an amount with its number", () => {
  const input = { code, name: "Riz", quantity: 1, unit: "kg", movement: null }
  const isValid = (change: object) =>
    linkSchema.safeParse({ ...input, ...change }).success
  expect(isValid({})).toBe(true)
  expect(isValid({ quantity: null, unit: null })).toBe(true)
  for (const change of [
    { code: "123" },
    { code: "3017620422004" },
    { name: " " },
    { quantity: 0 },
    { quantity: null },
    { movement: 0 },
  ]) {
    expect(isValid(change), JSON.stringify(change)).toBe(false)
  }
})
