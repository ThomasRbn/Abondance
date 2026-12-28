import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest"
import type { LineInput } from "@/cart/cart.schema"
import { readCartRun, saveReport, startCartRun } from "@/cart/cart.server"
import { createDb, runMigrations } from "@/db/client"
import {
  cartRun,
  extraItem,
  purchase,
  settings,
  shoppingEdit,
  stockItem,
  store,
} from "@/db/schema"
import { amountKey } from "@/shopping/list"
import {
  addExtra,
  finishShopping,
  readShoppingList,
  saveChecks,
} from "@/shopping/shopping.server"
import { writeStoreSettings } from "@/store/store.server"
import { createTemporaryDatabase, testDatabaseUrl } from "@/test/database"
import type { PutAwayInput } from "./pantry.schema"
import { listStock } from "./pantry.server"
import { countPurchases, listPurchases, putAway } from "./purchases.server"

const today = "2026-12-16"

describe.skipIf(!testDatabaseUrl)("purchases", () => {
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
    await db.delete(cartRun)
    await db.delete(settings)
    await db.delete(store)
    await db.delete(extraItem)
    await db.delete(shoppingEdit)
    await db.delete(purchase)
    await db.delete(stockItem)
  })

  const list = () => readShoppingList(connection.db, today, "en")
  const add = (
    name: string,
    quantity: number | null = null,
    unit: "g" | null = null
  ) => addExtra(connection.db, { name, quantity, unit })
  const check = async (...names: string[]) =>
    saveChecks(
      connection.db,
      (await list())
        .filter(({ name }) => names.includes(name))
        .map((item) => ({ name: item.name, checkedFor: amountKey(item) })),
      today,
      "en"
    )
  const finish = () => finishShopping(connection.db, today, "en")
  const waiting = () => listPurchases(connection.db)
  const keepAll = async (): Promise<PutAwayInput> =>
    (await waiting()).map(({ id, amount, location }) => ({
      id,
      outcome: "keep",
      amount,
      location,
    }))
  const stock = async () =>
    (await listStock(connection.db, "en")).map(({ name, amount }) => [
      name,
      amount,
    ])
  const full = { tracking: "approximate", level: "full" }

  it("keeps what was checked off, with what is known of it", async () => {
    await add("Flour", 400, "g")
    await add("Sponge")
    await add("Left", 1)
    await add("Leek", 200, "g")
    await add("Leek", 2)
    await check("Flour", "Sponge", "Leek")
    await finish()
    expect(await countPurchases(connection.db)).toBe(3)
    expect(await waiting()).toMatchObject([
      {
        name: "Flour",
        product: null,
        amount: { tracking: "exact", quantity: 400, unit: "g" },
        location: "cupboard",
      },
      // Grams and pieces: nobody knows what was bought.
      { name: "Leek", amount: full },
      { name: "Sponge", amount: full },
    ])
    expect((await list()).map(({ name }) => name)).toEqual(["Left"])
  })

  it("takes the product and its size from the online cart", async () => {
    const { db } = connection
    await writeStoreSettings(db, {
      store: { retailer: "Example", url: "https://example.com/" },
      priorities: ["price", "brand", "organic"],
      tolerance: 20,
      allowLarger: true,
    })
    await add("Flour", 700, "g")
    await add("Milk", 1)
    await startCartRun(db, today, "en")
    const run = await readCartRun(db)
    const line = (position: number, change: Partial<LineInput>) => ({
      position,
      status: "added" as const,
      product: "Product",
      brand: null,
      size: null,
      count: 2,
      price: null,
      url: null,
      reason: null,
      ...change,
    })
    await saveReport(
      db,
      {
        runId: run?.id ?? "",
        lines: [
          line(1, { product: "White flour", size: "500 g" }),
          line(2, {
            status: "missing",
            product: null,
            count: null,
          }),
        ],
      },
      today,
      "en"
    )
    // Found in a store in the end: the cart does not say what it is.
    await check("Milk")
    await finish()
    expect(await waiting()).toMatchObject([
      {
        name: "Flour",
        product: "White flour",
        amount: { quantity: 1000, unit: "g" },
      },
      { name: "Milk", product: null, amount: { quantity: 1, unit: null } },
    ])
  })

  it("puts everything away once, however many times it is confirmed", async () => {
    const { db } = connection
    await add("Flour", 400, "g")
    await add("Rice")
    await check("Flour", "Rice")
    await finish()
    const inputs = await keepAll()
    const counts = await Promise.all(
      Array.from({ length: 6 }, (_, index) =>
        putAway(db, index % 2 ? inputs : inputs.toReversed())
      )
    )
    expect(counts.toSorted()).toEqual([0, 0, 0, 0, 0, 2])
    expect(await stock()).toEqual([
      ["Flour", { tracking: "exact", quantity: 400, unit: "g" }],
      ["Rice", full],
    ])
    expect(await countPurchases(db)).toBe(0)
  })

  it("buys again what never came, and forgets what nobody tracks", async () => {
    const { db } = connection
    await add("Flour", 400, "g")
    await add("Rice")
    await add("Soap")
    await check("Flour", "Rice", "Soap")
    await finish()
    const [flour, rice, soap] = await waiting()
    if (!flour || !rice || !soap) throw new Error("Nothing was kept")
    await putAway(db, [
      { id: flour.id, outcome: "missing" },
      { id: rice.id, outcome: "missing" },
      { id: soap.id, outcome: "ignore" },
    ])
    expect(await stock()).toEqual([])
    expect(await waiting()).toEqual([])
    expect(await list()).toMatchObject([
      {
        name: "Flour",
        amounts: [{ quantity: 400, unit: "g" }],
        extras: [{ isLeftover: true }],
      },
      { name: "Rice", amounts: [], vague: true },
    ])
  })

  it("adds up several shoppings that wait", async () => {
    await add("Flour", 400, "g")
    await check("Flour")
    await finish()
    await add("Rice")
    await check("Rice")
    await finish()
    expect((await waiting()).map(({ name }) => name)).toEqual(["Flour", "Rice"])
    await finish()
    expect(await waiting()).toHaveLength(2)
  })
})
