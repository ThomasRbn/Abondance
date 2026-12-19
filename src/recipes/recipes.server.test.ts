import { eq } from "drizzle-orm"
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest"
import { createDb } from "@/db/client"
import {
  ingredientName,
  recipe,
  recipeIngredient,
  recipeStep,
} from "@/db/schema"
import { createTemporaryDatabase, testDatabaseUrl } from "@/test/database"
import { openStorage } from "@/test/storage"
import { migrateDatabase } from "../../scripts/migrate"
import { type RecipeInput, recipeInputSchema } from "./recipes.schema"
import {
  createRecipe,
  deleteRecipe,
  listAppliances,
  listRecipes,
  readRecipe,
  setFavorite,
  updateRecipe,
} from "./recipes.server"
import { units } from "./units"

// Never used: these recipes have no photo.
const storage = openStorage({ DATA_DIR: "/nonexistent" })

const step = {
  text: "Mélanger.",
  appliance: null,
  temperature: null,
  speed: null,
  duration: null,
  program: null,
}

/** What a new recipe starts with. */
const summaryExtras = {
  favorite: false,
  photoId: null,
  status: "approved" as const,
}
const extras = { ...summaryExtras, toCheck: [], pageIds: [] }

const soup: RecipeInput = {
  title: "Soupe de courge",
  servings: 4,
  duration: 45,
  appliance: "Robot cuiseur",
  source: "Carnet de la maison",
  notes: "Moins de sel.\nParfait !",
  ingredients: [
    { name: "Courge", quantity: 1.234, unit: "kg" },
    { name: "Œufs 🥚", quantity: 2, unit: null },
    { name: "Sel", quantity: null, unit: "pinch" },
  ],
  steps: [
    { ...step, text: "Cuire.", temperature: 100, speed: "2", duration: 300 },
    { ...step, text: "Dorer.", appliance: "Four", program: "Gril" },
  ],
}

const bare: RecipeInput = {
  title: "Tartines",
  servings: 1,
  duration: null,
  appliance: null,
  source: null,
  notes: null,
  ingredients: [],
  steps: [],
}

describe.skipIf(!testDatabaseUrl)("recipes", () => {
  let database: Awaited<ReturnType<typeof createTemporaryDatabase>>
  let connection: ReturnType<typeof createDb>
  const db = () => connection.db

  beforeAll(async () => {
    database = await createTemporaryDatabase(testDatabaseUrl ?? "")
    await migrateDatabase(database.url)
    connection = createDb(database.url)
  })
  beforeEach(async () => {
    await db().delete(recipe)
  })
  afterAll(async () => {
    await connection?.pool.end()
    await database?.drop()
  })

  it("stores every unit", async () => {
    const ingredients = units.map((unit) => ({ name: unit, quantity: 2, unit }))
    const id = await createRecipe(db(), { ...bare, ingredients })
    expect((await readRecipe(db(), id))?.ingredients).toEqual(ingredients)
  })

  it("keeps everything as entered, in order", async () => {
    const id = await createRecipe(db(), soup)
    expect(await readRecipe(db(), id)).toEqual({
      ...soup,
      id,
      ...extras,
      version: 1,
    })
  })

  it("accepts a recipe with only a title", async () => {
    const id = await createRecipe(db(), bare)
    expect(await readRecipe(db(), id)).toEqual({
      ...bare,
      ...extras,
      id,
      version: 1,
    })
  })

  it("stores the largest recipe allowed", async () => {
    const largest = {
      ...soup,
      ingredients: Array.from({ length: 200 }, (_, i) => ({
        name: `Ingrédient ${i}`,
        quantity: 100_000,
        unit: "g" as const,
      })),
      steps: Array.from({ length: 200 }, (_, i) => ({
        ...step,
        text: `${i} ${"é".repeat(4900)}`,
      })),
    }
    expect(recipeInputSchema.safeParse(largest).success).toBe(true)
    const id = await createRecipe(db(), largest)
    expect(await readRecipe(db(), id)).toMatchObject(largest)
  })

  it("creates nothing when part of it is refused", async () => {
    await expect(
      createRecipe(db(), { ...soup, steps: [step, { ...step, text: " " }] })
    ).rejects.toThrow()
    expect(await db().select().from(recipe)).toEqual([])
    expect(await db().select().from(recipeIngredient)).toEqual([])
  })

  it("replaces the content and raises the version", async () => {
    const id = await createRecipe(db(), soup)
    const other = await createRecipe(db(), soup)
    const changed = {
      ...soup,
      title: "Velouté",
      duration: null,
      ingredients: soup.ingredients.toReversed(),
      steps: [step],
    }
    expect(await updateRecipe(db(), id, 1, changed)).toEqual({ ok: true, id })
    expect(await readRecipe(db(), id)).toEqual({
      ...changed,
      ...extras,
      id,
      version: 2,
    })
    expect(await readRecipe(db(), other)).toMatchObject(soup)
  })

  it("keeps the old version when a change is refused half way", async () => {
    const id = await createRecipe(db(), soup)
    await expect(
      updateRecipe(db(), id, 1, {
        ...bare,
        steps: [{ ...step, text: " " }],
      })
    ).rejects.toThrow()
    expect(await readRecipe(db(), id)).toEqual({
      ...soup,
      ...extras,
      id,
      version: 1,
    })
  })

  it("lets only one of several simultaneous changes through", async () => {
    const id = await createRecipe(db(), soup)
    const results = await Promise.all(
      Array.from({ length: 5 }, (_, i) =>
        updateRecipe(db(), id, 1, { ...bare, title: `Version ${i}` })
      )
    )
    const winner = results.findIndex((result) => result.ok)
    expect(results.filter((result) => result.ok)).toHaveLength(1)
    expect(results.filter((result) => !result.ok)).toEqual(
      Array.from({ length: 4 }, () => ({ ok: false, error: "CHANGED" }))
    )
    expect(await readRecipe(db(), id)).toMatchObject({
      title: `Version ${winner}`,
      version: 2,
    })
  })

  it("deletes a recipe with its content, and only that one", async () => {
    const id = await createRecipe(db(), soup)
    const other = await createRecipe(db(), soup)
    await deleteRecipe(db(), storage, id)
    await deleteRecipe(db(), storage, id)
    expect(await readRecipe(db(), id)).toBeNull()
    expect(await readRecipe(db(), other)).toMatchObject(soup)
    const ingredients = await db().select().from(recipeIngredient)
    const steps = await db().select().from(recipeStep)
    expect(new Set([...ingredients, ...steps].map((r) => r.recipeId))).toEqual(
      new Set([other])
    )
  })

  it("reports a change to a deleted recipe", async () => {
    const id = await createRecipe(db(), soup)
    await deleteRecipe(db(), storage, id)
    expect(await updateRecipe(db(), id, 1, bare)).toEqual({
      ok: false,
      error: "DELETED",
    })
  })

  it("lists recipes in alphabetical order, accents and case aside", async () => {
    for (const title of ["Zeste", "éclair", "Dal", "Flan 10", "flan 2"]) {
      await createRecipe(db(), { ...bare, title })
    }
    const titles = (await listRecipes(db(), "fr")).map((r) => r.title)
    expect(titles).toEqual(["Dal", "éclair", "flan 2", "Flan 10", "Zeste"])
  })

  it("marks a favorite without getting in the way of an edit", async () => {
    const id = await createRecipe(db(), soup)
    expect(await setFavorite(db(), id, true)).toBe(true)
    expect(await setFavorite(db(), id, true)).toBe(true)
    expect((await listRecipes(db(), "fr"))[0]?.favorite).toBe(true)
    // Someone who was already editing can still save, and the favorite stays.
    expect(await updateRecipe(db(), id, 1, bare)).toEqual({ ok: true, id })
    expect(await readRecipe(db(), id)).toMatchObject({
      title: bare.title,
      notes: null,
      favorite: true,
    })
    expect(await setFavorite(db(), id, false)).toBe(true)
    expect((await readRecipe(db(), id))?.favorite).toBe(false)
  })

  it("does not mark a recipe that is gone", async () => {
    const id = await createRecipe(db(), bare)
    await deleteRecipe(db(), storage, id)
    expect(await setFavorite(db(), id, true)).toBe(false)
  })

  it("lists what the search and the filters need, each name once", async () => {
    await createRecipe(db(), {
      ...soup,
      ingredients: [
        { name: "Courge", quantity: 1, unit: "kg" },
        { name: "courges", quantity: 2, unit: null },
        { name: "Sel", quantity: null, unit: null },
        { name: "Courge", quantity: 3, unit: null },
      ],
    })
    await createRecipe(db(), bare)
    const [courge] = await db()
      .select({ id: recipeIngredient.ingredientId })
      .from(recipeIngredient)
      .where(eq(recipeIngredient.name, "Courge"))
    await db()
      .insert(ingredientName)
      .values({
        key: "potimarron",
        name: "Potimarron",
        ingredientId: courge?.id ?? "",
      })

    const [first, second] = await listRecipes(db(), "fr")
    expect(first).toMatchObject({
      title: "Soupe de courge",
      source: "Carnet de la maison",
      appliances: ["Robot cuiseur", "Four"],
    })
    expect(first?.ingredientNames).toEqual([
      "Courge",
      "courges",
      "Sel",
      "Potimarron",
    ])
    expect(second).toMatchObject({
      title: "Tartines",
      source: null,
      ingredientNames: [],
      appliances: [],
    })
  })

  it("suggests each appliance once, from recipes and steps", async () => {
    await createRecipe(db(), soup)
    await createRecipe(db(), { ...bare, appliance: "Four" })
    expect(await listAppliances(db(), "fr")).toEqual(["Four", "Robot cuiseur"])
  })
})

describe("recipeInputSchema", () => {
  const accepts = (changes: object) =>
    recipeInputSchema.safeParse({ ...soup, ...changes }).success
  const ingredient = { name: "Lait", quantity: 1, unit: "l" }

  it("accepts a normal recipe", () => {
    expect(accepts({})).toBe(true)
  })

  it.each([
    { title: " " },
    { title: "x".repeat(201) },
    { title: "nul\0" },
    { servings: 0 },
    { servings: 2.5 },
    { servings: "4" },
    { duration: -1 },
    { duration: 10_081 },
    { source: "" },
    { ingredients: [{ ...ingredient, quantity: 0 }] },
    { ingredients: [{ ...ingredient, quantity: Number.NaN }] },
    { ingredients: [{ ...ingredient, unit: "cup" }] },
    { ingredients: [{ ...ingredient, quantity: null }] },
    { ingredients: Array.from({ length: 201 }, () => ingredient) },
    { steps: [{ ...step, temperature: 501 }] },
    { steps: [{ ...step, duration: 86_401 }] },
    { steps: Array.from({ length: 201 }, () => step) },
  ])("refuses %j", (changes) => {
    expect(accepts(changes)).toBe(false)
  })
})
