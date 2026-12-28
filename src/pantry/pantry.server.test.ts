import { eq } from "drizzle-orm"
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest"
import { createDb, runMigrations } from "@/db/client"
import { ingredient, stockItem, stockMovement } from "@/db/schema"
import {
  createIngredient,
  listIngredients,
  setAisle,
} from "@/ingredients/ingredients.server"
import { createTemporaryDatabase, testDatabaseUrl } from "@/test/database"
import {
  type ChangeInput,
  changeSchema,
  type EntryInput,
  entrySchema,
} from "./pantry.schema"
import {
  addStock,
  changeStock,
  knownNames,
  listStock,
  undoMovement,
} from "./pantry.server"

const full = { tracking: "approximate", level: "full" } as const
const grams = (quantity: number) =>
  ({ tracking: "exact", quantity, unit: "g" }) as const

describe.skipIf(!testDatabaseUrl)("the pantry", () => {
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
    await connection.db.delete(stockItem)
    await connection.db.delete(ingredient)
  })

  const add = (name: string, input: Partial<EntryInput> = {}) =>
    addStock(connection.db, { name, amount: full, location: null, ...input })
  const list = () => listStock(connection.db, "fr")
  const only = async () => {
    const [item, ...others] = await list()
    if (!item || others.length > 0) throw new Error("not a single item")
    return item
  }
  const change = async (next: ChangeInput["change"]) =>
    changeStock(connection.db, { id: (await only()).id, change: next })
  const undo = (id: number | null) => undoMovement(connection.db, id ?? 0)

  it("lists what is at home by name, measured or not", async () => {
    await add("Riz", { amount: grams(500) })
    await add("Épices")
    await add("Œufs", {
      amount: { tracking: "exact", quantity: 6, unit: null },
    })
    expect((await list()).map(({ name, amount }) => [name, amount])).toEqual([
      ["Épices", full],
      ["Œufs", { tracking: "exact", quantity: 6, unit: null }],
      ["Riz", grams(500)],
    ])
  })

  it("keeps an old product in doubt until someone looks at it", async () => {
    const { db } = connection
    await add("Riz", { amount: grams(500) })
    expect((await only()).isUncertain).toBe(false)
    await db.update(stockItem).set({ updatedAt: new Date("2025-01-01") })
    expect((await only()).isUncertain).toBe(true)
    const confirmed = await change({ type: "confirm" })
    expect(await only()).toMatchObject({
      isUncertain: false,
      amount: grams(500),
    })
    // Undoing it writes the item now, but nobody has looked.
    expect(await undo(confirmed)).toBe(true)
    expect((await only()).isUncertain).toBe(true)
    await change({ type: "use", level: "opened" })
    expect((await only()).isUncertain).toBe(false)
  })

  it("puts things where they usually go", async () => {
    const { db } = connection
    await createIngredient(db, {
      name: "Petits pois",
      aisle: "frozen",
      staple: false,
      synonyms: [],
      pieceGrams: null,
      gramsPer100Ml: null,
    })
    await add("petit pois")
    expect((await only()).location).toBe("freezer")
    // Where someone chose to put it wins the next time.
    await change({
      type: "correct",
      name: "Petits pois",
      location: "cupboard",
      amount: full,
    })
    await change({ type: "finish" })
    await add("Petits pois")
    expect(await only()).toMatchObject({
      location: "cupboard",
      aisle: "frozen",
    })
    await db.delete(stockItem)
    await add("Inconnu")
    expect((await only()).location).toBe("cupboard")
  })

  it("goes from full to finished, and back", async () => {
    await add("Riz", { amount: grams(500) })
    const opened = await change({ type: "use", level: "opened" })
    expect((await only()).amount).toEqual({
      tracking: "approximate",
      level: "opened",
    })
    const { id } = await only()
    const finished = await change({ type: "finish" })
    expect(await list()).toEqual([])
    // It is gone: nothing else can happen to it.
    expect(
      await changeStock(connection.db, { id, change: { type: "finish" } })
    ).toBeNull()

    expect(await undo(opened)).toBe(false)
    expect(await undo(finished)).toBe(true)
    expect(await undo(finished)).toBe(false)
    expect(await undo(opened)).toBe(true)
    expect((await only()).amount).toEqual(grams(500))
  })

  it("undoes an entry as if it had never been there", async () => {
    const entry = await add("Riz")
    expect(await undo(entry)).toBe(true)
    expect(await list()).toEqual([])
    expect(await connection.db.select().from(stockMovement)).toEqual([])
    expect(await undo(entry)).toBe(false)
  })

  it("corrects everything, and undoes it whole", async () => {
    await add("Ris", { location: "fridge" })
    const before = await only()
    const corrected = await change({
      type: "correct",
      name: "Riz",
      location: "cupboard",
      amount: grams(250),
    })
    expect(await only()).toMatchObject({
      name: "Riz",
      location: "cupboard",
      amount: grams(250),
    })
    const [row] = await connection.db.select().from(stockItem)
    expect(row?.key).toBe("riz")
    await undo(corrected)
    expect(await only()).toEqual(before)
  })

  it("records one movement per change when people act at once", async () => {
    const { db } = connection
    await add("Riz")
    const { id } = await only()
    const results = await Promise.all(
      Array.from({ length: 10 }, () =>
        changeStock(db, { id, change: { type: "finish" } })
      )
    )
    const [finished, ...others] = results.filter((result) => result !== null)
    expect(others).toEqual([])
    const undone = await Promise.all(
      Array.from({ length: 10 }, () => undo(finished ?? null))
    )
    expect(undone.filter(Boolean)).toHaveLength(1)
    expect(await list()).toHaveLength(1)
  })

  it("never holds an impossible amount", async () => {
    const { db } = connection
    await add("Riz")
    for (const values of [
      { quantity: 0, level: null },
      { quantity: -1, level: null },
      { quantity: null, level: null },
      { quantity: 1 },
      { unit: "g" as const },
    ]) {
      await expect(
        db.update(stockItem).set(values).where(eq(stockItem.name, "Riz"))
      ).rejects.toThrow()
    }
  })

  it("suggests the names of the ingredients, and adds none", async () => {
    const { db } = connection
    const made = await createIngredient(db, {
      name: "Zeste",
      aisle: null,
      staple: false,
      synonyms: [],
      pieceGrams: null,
      gramsPer100Ml: null,
    })
    expect(made.ok).toBe(true)
    await add("Riz")
    expect(await knownNames(db, "fr")).toEqual(["Zeste"])
    const [zest] = await listIngredients(db, "fr")
    if (zest) await setAisle(db, zest.id, "produce")
    await add("Zeste")
    expect((await list()).find(({ name }) => name === "Zeste")?.location).toBe(
      "fridge"
    )
  })
})

it("refuses what cannot be in a pantry", () => {
  const accepts = (input: object) =>
    entrySchema.safeParse({
      name: "Riz",
      amount: full,
      location: null,
      ...input,
    }).success
  expect(accepts({})).toBe(true)
  for (const input of [
    { name: " " },
    { name: "a".repeat(201) },
    { location: "garage" },
    { amount: { tracking: "approximate", level: "empty" } },
    { amount: { tracking: "exact", quantity: 0, unit: "g" } },
    { amount: { tracking: "exact", quantity: null, unit: "g" } },
    { amount: { tracking: "exact", quantity: 1, unit: "box" } },
  ]) {
    expect(accepts(input), JSON.stringify(input)).toBe(false)
  }
  const id = "5b0f3c1e-8f0a-4f59-9a51-0d6a3f1f7a11"
  expect(
    changeSchema.safeParse({ id, change: { type: "use", level: "full" } })
      .success
  ).toBe(false)
})
