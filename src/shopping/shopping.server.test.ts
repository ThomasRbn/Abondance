import { eq } from "drizzle-orm"
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest"
import { createDb } from "@/db/client"
import { ingredient, recipe, recipeIngredient } from "@/db/schema"
import { mergeIngredients, setStaple } from "@/ingredients/ingredients.server"
import { addMeal, removeMeal, updateMeal } from "@/meals/meals.server"
import type { RecipeInput } from "@/recipes/recipes.schema"
import { createRecipe, updateRecipe } from "@/recipes/recipes.server"
import { createTemporaryDatabase, testDatabaseUrl } from "@/test/database"
import { migrateDatabase } from "../../scripts/migrate"
import { readShoppingList, setToBuy } from "./shopping.server"

const input = (
  title: string,
  ingredients: RecipeInput["ingredients"]
): RecipeInput => ({
  title,
  servings: 2,
  duration: null,
  appliance: null,
  source: null,
  notes: null,
  ingredients,
  steps: [],
})
const today = "2026-12-16"

describe.skipIf(!testDatabaseUrl)("readShoppingList", () => {
  let database: Awaited<ReturnType<typeof createTemporaryDatabase>>
  let connection: ReturnType<typeof createDb>
  let soup: string
  let pie: string
  const pieInput = input("Tarte", [
    { name: "oignon", quantity: 1, unit: null },
    { name: "Farine", quantity: 200, unit: "g" },
  ])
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
    const { db } = connection
    await db.delete(recipe)
    await db.delete(ingredient)
    soup = await createRecipe(
      db,
      input("Soupe", [{ name: "Oignons", quantity: 2, unit: null }])
    )
    pie = await createRecipe(db, pieInput)
  })

  const plan = async (recipeId: string, date: string | null, servings = 2) => {
    const result = await addMeal(connection.db, { recipeId, date, servings })
    if (!result.ok) throw new Error(result.error)
    return result.id
  }
  const list = async () =>
    (await readShoppingList(connection.db, today, "fr")).map(
      ({ name, amounts, uses }) => [
        name,
        amounts.map(({ quantity, unit }) => `${quantity} ${unit}`).join(),
        uses.map(({ title }) => title).join(),
      ]
    )

  it("adds up the same ingredient, whatever the recipes call it", async () => {
    await plan(pie, null)
    await plan(soup, "2026-12-17", 4)
    expect(await list()).toEqual([
      ["Farine", "200 g", "Tarte"],
      // The dated meal comes first.
      ["Oignons", "5 null", "Soupe,Tarte"],
    ])
  })

  it("counts the meals from today on, and those without a date", async () => {
    await plan(soup, "2026-12-15")
    expect(await list()).toEqual([])
    await plan(soup, today)
    await plan(soup, "2027-03-01")
    await plan(soup, null)
    expect(await list()).toEqual([["Oignons", "6 null", "Soupe,Soupe,Soupe"]])
  })

  it("follows the plan, the recipes and the catalog", async () => {
    const { db } = connection
    const id = await plan(pie, null)
    await updateMeal(db, { id, servings: 6 })
    expect(await list()).toEqual([
      ["Farine", "600 g", "Tarte"],
      ["Oignons", "3 null", "Tarte"],
    ])
    await updateRecipe(db, pie, 1, {
      ...pieInput,
      ingredients: [{ name: "Farine", quantity: 100, unit: "g" }],
    })
    expect(await list()).toEqual([["Farine", "300 g", "Tarte"]])
    await updateMeal(db, { id, recipeId: soup })
    await plan(soup, null)
    await db
      .update(recipeIngredient)
      .set({ quantity: 500, unit: "g" })
      .where(eq(recipeIngredient.recipeId, soup))
    await db.update(ingredient).set({ name: "Oignon jaune" })
    expect(await list()).toEqual([["Oignon jaune", "2 kg", "Soupe,Soupe"]])
    await removeMeal(db, id)
    expect(await list()).toEqual([["Oignon jaune", "500 g", "Soupe"]])
  })

  it("buys a staple only for the meals it was confirmed for", async () => {
    const { db } = connection
    const [onion] = await db
      .select({ id: ingredient.id })
      .from(ingredient)
      .where(eq(ingredient.name, "Oignons"))
    const id = onion?.id ?? ""
    const toCheck = async (from = today) =>
      (await readShoppingList(db, from, "fr")).find(
        ({ ingredientId }) => ingredientId === id
      )?.toCheck
    await plan(soup, today)
    expect(await toCheck()).toBe(false)
    await setStaple(db, id, true)
    expect(await toCheck()).toBe(true)
    await setToBuy(db, id, true, today)
    await setToBuy(db, id, true, today)
    expect(await toCheck()).toBe(false)
    // Another meal changes nothing: some will be bought anyway.
    await plan(pie, "2026-12-20")
    expect(await toCheck()).toBe(false)
    // Once the first is past, the question comes back.
    expect(await toCheck("2026-12-17")).toBe(true)
    await setToBuy(db, id, false, today)
    expect(await toCheck()).toBe(true)
  })

  it("keeps a staple when its duplicate is merged", async () => {
    const { db } = connection
    await plan(pie, null)
    const rows = await db.select().from(ingredient)
    const idOf = (name: string) =>
      rows.find((row) => row.name === name)?.id ?? ""
    await setStaple(db, idOf("Farine"), true)
    await setToBuy(db, idOf("Farine"), true, today)
    await mergeIngredients(db, idOf("Oignons"), idOf("Farine"))
    const items = await readShoppingList(db, today, "fr")
    // Asked again rather than bought by mistake.
    expect(items).toMatchObject([{ staple: true, toCheck: true }])
  })

  it("still lists a line that the catalog does not know", async () => {
    const { db } = connection
    await plan(soup, null)
    await plan(soup, null)
    await db.update(recipeIngredient).set({ ingredientId: null })
    expect(await list()).toEqual([["Oignons", "4 null", "Soupe,Soupe"]])
  })
})
