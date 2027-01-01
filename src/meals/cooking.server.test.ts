import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest"
import { createDb, runMigrations } from "@/db/client"
import { ingredient, recipe, stockItem, stockMovement } from "@/db/schema"
import type { StockAmount } from "@/pantry/pantry.schema"
import { addStock, changeStock, listStock } from "@/pantry/pantry.server"
import { createRecipe } from "@/recipes/recipes.server"
import { readShoppingList } from "@/shopping/shopping.server"
import { createTemporaryDatabase, testDatabaseUrl } from "@/test/database"
import {
  cookMeal,
  cookRecipe,
  findMealToCook,
  uncookMeal,
} from "./cooking.server"
import type { CookMeal } from "./meals.schema"
import { addMeal, readWeek, removeMeal } from "./meals.server"

const today = "2026-12-16"

describe.skipIf(!testDatabaseUrl)("cooking", () => {
  let database: Awaited<ReturnType<typeof createTemporaryDatabase>>
  let connection: ReturnType<typeof createDb>
  let cake: string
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
    await db.delete(recipe)
    await db.delete(ingredient)
    await db.delete(stockItem)
    cake = await createRecipe(db, {
      title: "Cake",
      servings: 2,
      duration: null,
      appliance: null,
      source: null,
      notes: null,
      ingredients: [
        { name: "Flour", quantity: 200, unit: "g" },
        { name: "Egg", quantity: 2, unit: null },
        { name: "Salt", quantity: null, unit: null },
      ],
      steps: [],
    })
  })

  const plan = async (date: string | null = today, servings = 2) => {
    const result = await addMeal(connection.db, {
      recipeId: cake,
      date,
      servings,
    })
    if (!result.ok) throw new Error(result.error)
    return result.id
  }
  const grams = (quantity: number, unit: "g" | "kg" = "g"): StockAmount => ({
    tracking: "exact",
    quantity,
    unit,
  })
  const full: StockAmount = { tracking: "approximate", level: "full" }
  const put = (name: string, amount: StockAmount) =>
    addStock(connection.db, { name, amount, location: null })
  const pantry = async () =>
    (await listStock(connection.db, "en"))
      .map(({ name, amount }) =>
        amount.tracking === "exact"
          ? `${name} ${amount.quantity}${amount.unit ?? ""}`
          : `${name} ${amount.level}`
      )
      .sort()
  const idOf = async (name: string) =>
    (await listStock(connection.db, "en")).find((item) => item.name === name)
      ?.id ?? ""
  const cook = (id: string, changes: Omit<CookMeal, "id"> = {}) =>
    cookMeal(connection.db, { id, ...changes }, today)
  const uncook = (id: string, date?: string | null) =>
    uncookMeal(connection.db, id, date)
  const meals = async () => (await readWeek(connection.db, today, "en")).meals
  const done = { ok: true, isComplete: true }

  it("takes what the servings need, and puts it back", async () => {
    await put("flours", grams(1, "kg"))
    await put("Egg", { tracking: "exact", quantity: 6, unit: null })
    await put("Salt", full)
    const id = await plan(today, 3)
    expect(await cook(id)).toEqual({ ok: true })
    expect(await pantry()).toEqual(["Egg 3", "Salt opened", "flours 0.7kg"])
    expect(await meals()).toMatchObject([
      {
        servings: 3,
        used: [
          { name: "Flour", quantity: 300, unit: "g" },
          { name: "Egg", quantity: 3, unit: null },
        ],
      },
    ])
    expect(await uncook(id)).toEqual(done)
    expect(await pantry()).toEqual(["Egg 6", "Salt full", "flours 1kg"])
    expect(await meals()).toMatchObject([{ used: null }])
    expect(await uncook(id)).toEqual(done)
    expect(await pantry()).toHaveLength(3)
  })

  it("never goes below zero, and uses the oldest package first", async () => {
    await put("Flour", grams(150))
    await put("Flour", grams(500))
    await put("Egg", { tracking: "exact", quantity: 1, unit: null })
    const id = await plan()
    await cook(id)
    expect(await pantry()).toEqual(["Flour 450g"])
    await uncook(id)
    expect(await pantry()).toEqual(["Egg 1", "Flour 150g", "Flour 500g"])
  })

  it("leaves a full package closed when the measured one was enough", async () => {
    // 200 out of 289 leaves a trace in floating point.
    await put("Flour", grams(289))
    await put("Flour", full)
    await cook(await plan())
    expect(await pantry()).toEqual(["Flour 89g", "Flour full"])
  })

  const doubtful = async () =>
    (await listStock(connection.db, "en"))
      .filter(({ isUncertain }) => isUncertain)
      .map(({ name }) => name)

  it("puts in doubt what it cannot follow, and undoes it", async () => {
    await put("Flour", { tracking: "exact", quantity: 1, unit: null })
    await put("Egg", { tracking: "approximate", level: "almost_empty" })
    // Nobody knows how much "some" is, but it was measured.
    await put("Salt", grams(500))
    const id = await plan()
    await cook(id)
    expect(await pantry()).toEqual(["Egg almost_empty", "Flour 1", "Salt 500g"])
    expect(await doubtful()).toEqual(["Egg", "Flour"])
    expect(await uncook(id)).toEqual(done)
    expect(await doubtful()).toEqual([])
  })

  it("takes nothing from what is in doubt", async () => {
    const { db } = connection
    await put("Flour", grams(500))
    await put("Egg", { tracking: "exact", quantity: 6, unit: null })
    await put("Salt", full)
    // Months ago.
    await db.update(stockItem).set({ updatedAt: new Date("2025-01-01") })
    await put("Flour", grams(150))
    await cook(await plan())
    expect(await pantry()).toEqual(["Egg 6", "Flour 500g", "Salt full"])
    expect(await doubtful()).toEqual(["Egg", "Flour", "Salt"])
  })

  it("does nothing without stock, or with one it cannot compare", async () => {
    await put("Flour", { tracking: "exact", quantity: 1, unit: null })
    const id = await plan()
    expect(await cook(id)).toEqual({ ok: true })
    expect(await pantry()).toEqual(["Flour 1"])
    expect(await uncook(id)).toEqual(done)
  })

  it("counts once when tapped twice, even at the same time", async () => {
    await put("Flour", grams(1000))
    const id = await plan()
    await Promise.all(Array.from({ length: 6 }, () => cook(id)))
    expect(await pantry()).toEqual(["Flour 800g"])
    await Promise.all(Array.from({ length: 6 }, () => uncook(id)))
    expect(await pantry()).toEqual(["Flour 1000g"])
  })

  it("follows what was really used", async () => {
    await put("Flour", grams(1000))
    const id = await plan()
    await cook(id)
    const used = [
      { name: "Flour", quantity: 250, unit: "g" as const },
      { name: "Egg", quantity: 0, unit: null },
    ]
    expect(await cook(id, { servings: 4, used })).toEqual({ ok: true })
    expect(await pantry()).toEqual(["Flour 750g"])
    expect(await meals()).toMatchObject([{ servings: 4, used }])
    await uncook(id)
    expect(await pantry()).toEqual(["Flour 1000g"])
  })

  it("gives back what a meal used, even if another used the rest", async () => {
    await put("Flour", grams(350))
    const [first, second] = [await plan(), await plan()]
    await cook(first)
    await cook(second)
    expect(await pantry()).toEqual([])
    expect(await uncook(first)).toEqual(done)
    // 350 g, less the 150 g that were left for the second one.
    expect(await pantry()).toEqual(["Flour 200g"])
    expect(await uncook(second)).toEqual(done)
    expect(await pantry()).toEqual(["Flour 350g"])
  })

  it("leaves alone what someone changed since then", async () => {
    const { db } = connection
    await put("Flour", grams(1000))
    await put("Salt", full)
    const id = await plan()
    await cook(id)
    await changeStock(db, {
      id: await idOf("Flour"),
      change: { type: "use", level: "opened" },
    })
    await changeStock(db, {
      id: await idOf("Salt"),
      change: { type: "use", level: "almost_empty" },
    })
    // Correcting it would count twice what was used.
    expect(await cook(id, { servings: 4 })).toEqual({
      ok: false,
      error: "STOCK_CHANGED",
    })
    expect(await meals()).toMatchObject([{ servings: 2 }])
    expect(await uncook(id)).toEqual({ ok: true, isComplete: false })
    expect(await pantry()).toEqual(["Flour opened", "Salt almost_empty"])
    // It starts afresh.
    expect(await cook(id)).toEqual({ ok: true })
    expect(await uncook(id)).toEqual(done)
  })

  it("does not bring back what someone said was finished", async () => {
    await put("Flour", grams(1000))
    const id = await plan()
    await cook(id)
    await changeStock(connection.db, {
      id: await idOf("Flour"),
      change: { type: "finish" },
    })
    expect(await uncook(id)).toEqual({ ok: true, isComplete: false })
    expect(await pantry()).toEqual([])
  })

  it("leaves the shopping list, and comes back to it", async () => {
    const { db } = connection
    const list = async () =>
      (await readShoppingList(db, today, "en")).map(({ name }) => name)
    const id = await plan(null)
    expect(await list()).toEqual(["Egg", "Flour", "Salt"])
    await cook(id)
    expect(await list()).toEqual([])
    // No longer among the meals to plan.
    expect(await meals()).toMatchObject([{ date: today }])
    await uncook(id, null)
    expect(await meals()).toMatchObject([{ date: null }])
    expect(await list()).toEqual(["Egg", "Flour", "Salt"])
  })

  it("keeps the pantry when a cooked meal is removed", async () => {
    const { db } = connection
    await put("Flour", grams(1000))
    const id = await plan()
    await cook(id)
    await removeMeal(db, id)
    expect(await pantry()).toEqual(["Flour 800g"])
    expect(await db.select().from(stockMovement)).toHaveLength(2)
    const gone = { ok: false, error: "MEAL_GONE" }
    expect(await cook(id)).toEqual(gone)
    expect(await uncook(id)).toEqual(gone)
  })

  it("finds the planned meal that is being cooked", async () => {
    const { db } = connection
    const find = () => findMealToCook(db, cake, today)
    expect(await find()).toBeNull()
    // Another day is another meal, even forgotten.
    await plan("2026-12-15")
    await plan("2026-12-17")
    expect(await find()).toBeNull()
    const undated = await plan(null, 3)
    expect(await find()).toEqual({ id: undated, date: null, servings: 3 })
    const planned = await plan(today, 4)
    expect(await find()).toEqual({ id: planned, date: today, servings: 4 })
    await cook(planned)
    expect(await find()).toMatchObject({ id: undated })
  })

  it("cooks what nobody planned once, even sent twice", async () => {
    const { db } = connection
    await put("Flour", grams(1000))
    const id = "00000000-0000-4000-8000-000000000001"
    const meal = { id, recipeId: cake, servings: 4 }
    const results = await Promise.all([
      cookRecipe(db, meal, today),
      cookRecipe(db, meal, today),
    ])
    expect(results).toEqual([{ ok: true }, { ok: true }])
    expect(await pantry()).toEqual(["Flour 600g"])
    expect(await meals()).toMatchObject([{ id, date: today, servings: 4 }])
    expect(await uncook(id)).toEqual(done)
    await removeMeal(db, id)
    expect(await pantry()).toEqual(["Flour 1000g"])
    await db.delete(recipe)
    expect(await cookRecipe(db, meal, today)).toMatchObject({ ok: false })
    expect(await pantry()).toEqual(["Flour 1000g"])
  })
})
