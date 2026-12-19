import { eq } from "drizzle-orm"
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest"
import { createDb } from "@/db/client"
import { ingredient, recipe, recipeIngredient } from "@/db/schema"
import { addMeal, removeMeal, updateMeal } from "@/meals/meals.server"
import type { RecipeInput } from "@/recipes/recipes.schema"
import { createRecipe, updateRecipe } from "@/recipes/recipes.server"
import { createTemporaryDatabase, testDatabaseUrl } from "@/test/database"
import { migrateDatabase } from "../../scripts/migrate"
import { readShoppingList } from "./shopping.server"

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

  it("still lists a line that the catalog does not know", async () => {
    const { db } = connection
    await plan(soup, null)
    await plan(soup, null)
    await db.update(recipeIngredient).set({ ingredientId: null })
    expect(await list()).toEqual([["Oignons", "4 null", "Soupe,Soupe"]])
  })
})
