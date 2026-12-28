import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest"
import { createDb, runMigrations } from "@/db/client"
import {
  extraHabit,
  extraItem,
  ingredient,
  purchase,
  restock,
  stockItem,
} from "@/db/schema"
import { createIngredient } from "@/ingredients/ingredients.server"
import {
  addExtra,
  readShoppingList,
  removeExtra,
} from "@/shopping/shopping.server"
import { createTemporaryDatabase, testDatabaseUrl } from "@/test/database"
import { type RestockInput, restockSchema } from "./pantry.schema"
import { addStock, changeStock, listStock } from "./pantry.server"
import {
  answerRestock,
  listRestock,
  readRestock,
  setRestock,
} from "./restock.server"

describe.skipIf(!testDatabaseUrl)("restock levels", () => {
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
    const { db } = connection
    for (const table of [
      stockItem,
      ingredient,
      restock,
      purchase,
      extraItem,
      extraHabit,
    ]) {
      await db.delete(table)
    }
  })

  const almostEmpty = { quantity: null, unit: null }
  const less = { quantity: 500, unit: "g" as const }
  const items = () => readShoppingList(connection.db, "2026-12-16", "fr")
  const low = async () => readRestock(connection.db, await items())
  const set = (name: string, rule: RestockInput["rule"]) =>
    setRestock(connection.db, { name, rule })
  const put = (name: string, quantity?: number) =>
    addStock(connection.db, {
      name,
      location: null,
      amount: quantity
        ? { tracking: "exact", quantity, unit: "g" }
        : { tracking: "approximate", level: "full" },
    })
  const finish = async () => {
    for (const { id } of await listStock(connection.db, "fr")) {
      await changeStock(connection.db, { id, change: { type: "finish" } })
    }
  }
  const settle = (name: string, buy: boolean) =>
    answerRestock(connection.db, { name, buy })

  it("suggests a product once, until it is put away again", async () => {
    await put("Café")
    await set("Café", almostEmpty)
    expect(await low()).toEqual([])
    await finish()
    expect(await low()).toEqual(["Café"])
    await settle("Café", false)
    expect(await low()).toEqual([])
    // Saved again as it was: no reason to ask again.
    await set("Café", almostEmpty)
    expect(await low()).toEqual([])
    await put("Café")
    expect(await low()).toEqual([])
    await finish()
    expect(await low()).toEqual(["Café"])
  })

  it("adds it to the list, which is not a habit", async () => {
    const { db } = connection
    await set("Café", less)
    await settle("Café", true)
    const [item] = await items()
    expect(item).toMatchObject({ name: "Café", vague: true })
    expect(await db.$count(extraHabit)).toBe(0)
    expect(await low()).toEqual([])
    // Not wanted after all: it is not suggested again.
    await removeExtra(db, item?.extras[0]?.id ?? "")
    expect(await low()).toEqual([])
  })

  it("does nothing for a level that was removed meanwhile", async () => {
    await settle("Café", true)
    expect(await items()).toEqual([])
  })

  it("does not suggest what is to buy, or bought and to put away", async () => {
    const { db } = connection
    await put("Riz", 300)
    await set("Riz", less)
    expect(await low()).toEqual(["Riz"])
    await addExtra(db, { name: "riz", quantity: null, unit: null })
    expect(await low()).toEqual([])
    await db.delete(extraItem)
    await db.insert(purchase).values({ name: "Riz", amounts: [], vague: true })
    expect(await low()).toEqual([])
  })

  it("suggests what is too little even when it is in doubt", async () => {
    await put("Riz", 100)
    await connection.db.update(stockItem).set({ isUncertain: true })
    await set("Riz", less)
    expect(await low()).toEqual(["Riz"])
  })

  it("has one level for all the names of an ingredient", async () => {
    const { db } = connection
    await createIngredient(db, {
      name: "Pois chiches",
      aisle: null,
      staple: false,
      synonyms: ["Garbanzos"],
      pieceGrams: null,
      gramsPer100Ml: null,
    })
    await put("Garbanzos", 300)
    await set("Garbanzos", almostEmpty)
    await set("Pois chiches", less)
    const [item] = await listStock(db, "fr")
    expect(await listRestock(db, "fr")).toEqual([
      { key: item?.key, name: "Pois chiches", ...less },
    ])
    expect(await low()).toEqual(["Pois chiches"])
    await put("pois chiche", 300)
    expect(await low()).toEqual([])
    await set("Garbanzos", null)
    expect(await listRestock(db, "fr")).toEqual([])
  })
})

it("refuses a level without a sense", () => {
  const isValid = (rule: unknown) =>
    restockSchema.safeParse({ name: "Riz", rule }).success
  expect(isValid(null)).toBe(true)
  expect(isValid({ quantity: null, unit: null })).toBe(true)
  expect(isValid({ quantity: 500, unit: "g" })).toBe(true)
  expect(isValid({ quantity: null, unit: "g" })).toBe(false)
  expect(isValid({ quantity: 0, unit: "g" })).toBe(false)
})
