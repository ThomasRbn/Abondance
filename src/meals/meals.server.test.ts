import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest"
import { createDb } from "@/db/client"
import { plannedMeal, recipe, settings } from "@/db/schema"
import type { RecipeInput } from "@/recipes/recipes.schema"
import {
  createRecipe,
  createRecipeToReview,
  deleteRecipe,
} from "@/recipes/recipes.server"
import { createTemporaryDatabase, testDatabaseUrl } from "@/test/database"
import { localSettings, openStorage } from "@/test/storage"
import { migrateDatabase } from "../../scripts/migrate"
import { addMeal, readWeek, removeMeal, updateMeal } from "./meals.server"

const input = (title: string): RecipeInput => ({
  title,
  servings: 4,
  duration: null,
  appliance: null,
  source: null,
  notes: null,
  ingredients: [],
  steps: [],
})
const unknown = "00000000-0000-4000-8000-000000000000"

describe.skipIf(!testDatabaseUrl)("planned meals", () => {
  let database: Awaited<ReturnType<typeof createTemporaryDatabase>>
  let connection: ReturnType<typeof createDb>
  let soup: string
  let cake: string
  beforeAll(async () => {
    database = await createTemporaryDatabase(testDatabaseUrl ?? "")
    await migrateDatabase(database.url)
    connection = createDb(database.url)
  })
  afterAll(async () => {
    await connection?.pool.end()
    await database?.drop()
  })
  beforeEach(async () => {
    await connection.db.delete(recipe)
    await connection.db.delete(settings)
    soup = await createRecipe(connection.db, input("Soupe"))
    cake = await createRecipe(connection.db, input("Gâteau"))
  })

  const week = (day = "2026-12-16") => readWeek(connection.db, day, "fr")
  const plan = async (
    recipeId: string,
    date: string | null,
    servings?: number
  ) => {
    const result = await addMeal(connection.db, { recipeId, date, servings })
    if (!result.ok) throw new Error(result.error)
    return result.id
  }
  const shown = async (day?: string) =>
    (await week(day)).meals.map(({ title, date }) => [title, date])

  it("shows a week, in the language and the habits of the household", async () => {
    const french = await week()
    expect(french.days).toHaveLength(14)
    expect(french.days[0]).toEqual({
      date: "2026-12-14",
      name: "Lundi 14 décembre",
    })
    expect(french.days[13]?.date).toBe("2026-12-27")
    expect(french.name).toMatch(/14.*20 déc/)

    await connection.db
      .insert(settings)
      .values({ region: "US" })
      .onConflictDoUpdate({
        target: settings.id,
        set: { region: "US" },
      })
    const american = await readWeek(connection.db, "2026-12-16", "en")
    expect(american.days[0]).toEqual({
      date: "2026-12-13",
      name: "Sunday, December 13",
    })
  })

  it("adds a meal without a date, for the usual number of people", async () => {
    await plan(soup, null)
    expect((await week()).meals).toEqual([
      {
        id: expect.any(String),
        recipeId: soup,
        date: null,
        servings: 2,
        used: null,
        isShopped: false,
        title: "Soupe",
        photoId: null,
      },
    ])
  })

  it("shows the meals of the week, its two ends included", async () => {
    await plan(soup, "2026-12-13")
    await plan(soup, "2026-12-14")
    await plan(cake, "2026-12-20")
    await plan(cake, "2026-12-21")
    await plan(cake, null)
    expect(await shown()).toEqual([
      ["Soupe", "2026-12-14"],
      ["Gâteau", "2026-12-20"],
      ["Gâteau", null],
    ])
    expect(await shown("2026-12-21")).toEqual([
      ["Gâteau", "2026-12-21"],
      ["Gâteau", null],
    ])
  })

  it("changes only what it is asked to", async () => {
    const id = await plan(soup, "2026-12-14", 6)
    const change = async (changes: object) => {
      expect(await updateMeal(connection.db, { id, ...changes })).toEqual({
        ok: true,
        id,
      })
      return (await week()).meals[0]
    }
    expect(await change({ date: "2026-12-15" })).toMatchObject({
      date: "2026-12-15",
      servings: 6,
      title: "Soupe",
    })
    expect(await change({ recipeId: cake })).toMatchObject({
      date: "2026-12-15",
      servings: 6,
      title: "Gâteau",
    })
    expect(await change({ servings: 3 })).toMatchObject({ servings: 3 })
    expect(await change({ date: null })).toMatchObject({ date: null })
    expect(await change({})).toMatchObject({ date: null, servings: 3 })
  })

  it("never plans a recipe that nobody has approved", async () => {
    const draft = await connection.db.transaction((tx) =>
      createRecipeToReview(tx, input("Lue"), [], [])
    )
    const id = await plan(soup, null)
    const gone = { ok: false, error: "RECIPE_GONE" }
    for (const recipeId of [draft, unknown]) {
      expect(await addMeal(connection.db, { recipeId, date: null })).toEqual(
        gone
      )
      expect(await updateMeal(connection.db, { id, recipeId })).toEqual(gone)
    }
    expect(await shown()).toEqual([["Soupe", null]])
  })

  it("says when the meal was removed by someone else", async () => {
    const id = await plan(soup, null)
    await removeMeal(connection.db, id)
    await removeMeal(connection.db, id)
    expect(await updateMeal(connection.db, { id, servings: 3 })).toEqual({
      ok: false,
      error: "MEAL_GONE",
    })
    expect(await shown()).toEqual([])
  })

  it("removes the meals of a recipe with it", async () => {
    await plan(soup, "2026-12-14")
    await plan(cake, null)
    const { settings: folder, cleanup } = await localSettings()
    const storage = openStorage(folder)
    await deleteRecipe(connection.db, storage, soup)
    await cleanup()
    expect(await connection.db.select().from(plannedMeal)).toHaveLength(1)
    expect(await shown()).toEqual([["Gâteau", null]])
  })

  it("never leaves a meal without its recipe", async () => {
    const { settings: folder, cleanup } = await localSettings()
    const storage = openStorage(folder)
    const results = await Promise.allSettled([
      ...Array.from({ length: 10 }, () =>
        addMeal(connection.db, { recipeId: soup, date: null, servings: 2 })
      ),
      deleteRecipe(connection.db, storage, soup),
    ])
    await cleanup()
    expect(results.filter(({ status }) => status === "rejected")).toEqual([])
    expect(await connection.db.select().from(plannedMeal)).toEqual([])
  })
})
