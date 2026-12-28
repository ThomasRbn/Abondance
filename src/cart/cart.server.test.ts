import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest"
import { createDb, runMigrations } from "@/db/client"
import { cartRun, extraItem, settings, shoppingEdit, store } from "@/db/schema"
import { amountKey } from "@/shopping/list"
import {
  addExtra,
  editItem,
  finishShopping,
  readShoppingList,
} from "@/shopping/shopping.server"
import { writeStoreSettings } from "@/store/store.server"
import { createTemporaryDatabase, testDatabaseUrl } from "@/test/database"
import type { CartRun, LineInput } from "./cart.schema"
import { readCartRun, saveReport, startCartRun } from "./cart.server"

const today = "2026-12-16"

describe.skipIf(!testDatabaseUrl)("the online cart", () => {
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
    await writeStoreSettings(db, {
      store: { retailer: "Example", url: "https://example.com/" },
      priorities: ["price", "brand", "organic"],
      tolerance: 20,
      allowLarger: true,
    })
    await add("Leek", 2)
    await add("Oil", 1)
  })

  const add = (name: string, quantity: number) =>
    addExtra(connection.db, { name, quantity, unit: "kg" })
  const start = () => startCartRun(connection.db, today, "en")
  const current = async (): Promise<CartRun> => {
    const run = await readCartRun(connection.db)
    if (!run) throw new Error("no run")
    return run
  }
  const checked = async () =>
    (await readShoppingList(connection.db, today, "en"))
      .filter((item) => item.isChecked)
      .map((item) => item.name)
  const line = (position: number, status: LineInput["status"]): LineInput => ({
    position,
    status,
    product: status === "added" ? "Leeks" : null,
    brand: null,
    size: null,
    count: status === "added" ? 2 : null,
    price: status === "added" ? 1.99 : null,
    url: null,
    reason: null,
  })
  const save = (runId: string, ...statuses: LineInput["status"][]) =>
    saveReport(
      connection.db,
      { runId, lines: statuses.map((status, i) => line(i + 1, status)) },
      today,
      "en"
    )

  it("keeps what there is to buy, as it is now", async () => {
    const { db } = connection
    await add("Salt", 1)
    await editItem(db, { name: "Salt", change: { type: "remove" } })
    expect(await start()).toBe(true)
    await add("Leek", 5)
    const run = await current()
    expect(run).toMatchObject({ isDone: false, store: { retailer: "Example" } })
    expect(
      run.lines.map(({ position, name, amounts }) => [position, name, amounts])
    ).toEqual([
      [1, "Leek", [{ quantity: 2, unit: "kg" }]],
      [2, "Oil", [{ quantity: 1, unit: "kg" }]],
    ])
  })

  it("does not start without a store or anything to buy", async () => {
    const { db } = connection
    await db.delete(extraItem)
    expect(await start()).toBe(false)
    await add("Leek", 2)
    await db.update(settings).set({ storeId: null })
    expect(await start()).toBe(false)
    expect(await readCartRun(db)).toBeNull()
  })

  it("saves a report and checks off what was found", async () => {
    await start()
    const { id } = await current()
    expect(await save(id, "added", "missing")).toBe(true)
    const run = await current()
    expect(run.isDone).toBe(true)
    expect(run.lines[0]).toMatchObject({ product: "Leeks", price: 1.99 })
    expect(await checked()).toEqual(["Leek"])
  })

  it("follows a correction, but not what someone checked off", async () => {
    await start()
    const { id, lines } = await current()
    const oil = lines[1]
    if (!oil) throw new Error("no line")
    await save(id, "added", "missing")
    await editItem(connection.db, {
      name: "Oil",
      change: { type: "check", checkedFor: amountKey(oil) },
    })
    await save(id, "to_decide", "missing")
    expect(await checked()).toEqual(["Oil"])
  })

  it("does not check off more than what was looked for", async () => {
    await start()
    const { id } = await current()
    await add("Leek", 3)
    await save(id, "added", "added")
    expect(await checked()).toEqual(["Oil"])
  })

  it("replaces a cart without a report, and keeps the others", async () => {
    const { db } = connection
    await start()
    const { id: givenUp } = await current()
    await start()
    const { id } = await current()
    expect(id).not.toBe(givenUp)
    expect(await save(givenUp, "added", "added")).toBe(false)
    await save(id, "added", "missing")
    await start()
    expect((await current()).lines.map(({ name }) => name)).toEqual(["Oil"])
    expect(await db.select().from(cartRun)).toHaveLength(2)
    // From a page that still shows the first one.
    expect(await save(id, "missing", "added")).toBe(false)
    expect(await checked()).toEqual(["Leek"])
  })

  it("closes with the shopping, so that the next one starts afresh", async () => {
    const { db } = connection
    await start()
    const { id } = await current()
    await save(id, "added", "missing")
    await finishShopping(db, today, "en")
    expect(await readCartRun(db)).toBeNull()
    await add("Leek", 2)
    expect(await save(id, "added", "added")).toBe(false)
    expect(await checked()).toEqual([])
  })

  it("refuses a report about other items, and changes nothing", async () => {
    await start()
    const { id } = await current()
    await expect(save(id, "added")).rejects.toThrow()
    await expect(save(id, "added", "added", "added")).rejects.toThrow()
    await expect(
      saveReport(
        connection.db,
        { runId: id, lines: [line(1, "added"), line(1, "added")] },
        today,
        "en"
      )
    ).rejects.toThrow()
    expect((await current()).isDone).toBe(false)
    expect(await checked()).toEqual([])
  })

  it("holds when people start and save at once", async () => {
    await start()
    const { id } = await current()
    const { db } = connection
    const [saves] = await Promise.all([
      Promise.all(
        Array.from({ length: 8 }, () => save(id, "added", "missing"))
      ),
      finishShopping(db, today, "en"),
      Promise.all(Array.from({ length: 4 }, () => start())),
    ])
    // Whatever the order: a saved cart was bought, and any other changed nothing.
    const isSaved = saves.includes(true)
    const left = isSaved ? ["Oil"] : ["Leek", "Oil"]
    const items = await db.select({ name: extraItem.name }).from(extraItem)
    expect(items.map(({ name }) => name).sort()).toEqual(left)
    expect(await checked()).toEqual([])
    const runs = await db.select().from(cartRun)
    const first = runs.find((run) => run.id === id)
    expect(first?.doneAt instanceof Date).toBe(isSaved)
    if (first) expect(first.closedAt).not.toBeNull()
    // One cart at most is left open, for what is still to buy.
    const open = runs.filter(({ closedAt }) => closedAt === null)
    expect(open.length).toBeLessThanOrEqual(1)
    const run = await readCartRun(db)
    if (run) expect(run.lines.map(({ name }) => name)).toEqual(left)
  })
})
