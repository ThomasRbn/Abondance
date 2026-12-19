import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest"
import { createDb } from "@/db/client"
import { ingredient, photo, recipe, recipeIngredient } from "@/db/schema"
import {
  linkUnlinkedLines,
  listIngredients,
} from "@/ingredients/ingredients.server"
import { type ProcessedImage, processImage } from "@/photos/image.server"
import { checkPhotos } from "@/photos/photos.server"
import type { Storage } from "@/photos/storage.server"
import { createTemporaryDatabase, testDatabaseUrl } from "@/test/database"
import { phonePhoto } from "@/test/photo"
import { localSettings, openStorage } from "@/test/storage"
import { migrateDatabase } from "../../scripts/migrate"
import { exportRecipes } from "./export.server"
import { setRecipePhoto } from "./recipe-photo.server"
import type { RecipeInput } from "./recipes.schema"
import {
  createRecipe,
  createRecipeToReview,
  deleteRecipe,
  listAppliances,
  listRecipes,
  readRecipe,
  updateRecipe,
} from "./recipes.server"

const soup: RecipeInput = {
  title: "Soupe",
  servings: 4,
  duration: null,
  appliance: "Robot",
  source: null,
  notes: null,
  ingredients: [
    { name: "Courge", quantity: 1, unit: "kg" },
    { name: "Seil", quantity: null, unit: "pinch" },
  ],
  steps: [],
}
const fixed: RecipeInput = {
  ...soup,
  ingredients: [
    { name: "courges", quantity: 1.5, unit: "kg" },
    { name: "Sel", quantity: null, unit: "pinch" },
  ],
}

describe.skipIf(!testDatabaseUrl)("a recipe to review", () => {
  let database: Awaited<ReturnType<typeof createTemporaryDatabase>>
  let connection: ReturnType<typeof createDb>
  let storage: Storage
  let cleanup = async () => {}
  let data: Buffer
  let pages: ProcessedImage[]
  const db = () => connection.db

  beforeAll(async () => {
    database = await createTemporaryDatabase(testDatabaseUrl ?? "")
    await migrateDatabase(database.url)
    connection = createDb(database.url)
    data = await phonePhoto()
    const result = await processImage(data)
    if (!result.ok) throw new Error(result.error)
    pages = [result.image, { ...result.image, width: 1 }]
  })
  beforeEach(async () => {
    await db().delete(recipe)
    await db().delete(photo)
    await db().delete(ingredient)
    const created = await localSettings()
    storage = openStorage(created.settings)
    cleanup = created.cleanup
  })
  afterEach(() => cleanup())
  afterAll(async () => {
    await connection?.pool.end()
    await database?.drop()
  })

  const create = () =>
    createRecipeToReview(db(), storage, soup, ["Étape 2"], pages)
  const catalog = async () =>
    (await listIngredients(db(), "fr")).map(({ name }) => name)
  const expectStored = async (count: number) =>
    expect(await checkPhotos(db(), storage)).toEqual({
      count,
      incomplete: [],
      unknown: [],
    })

  it("keeps the pages in order, and what to check", async () => {
    const id = await create()
    const saved = await readRecipe(db(), id)
    expect(saved).toMatchObject({
      ...soup,
      status: "to_review",
      toCheck: ["Étape 2"],
    })
    const rows = await db().select().from(photo)
    expect(rows.every(({ kind }) => kind === "source")).toBe(true)
    expect(
      saved?.pageIds.map((page) => rows.find((row) => row.id === page)?.width)
    ).toEqual([600, 1])
    await expectStored(2)
  })

  it("fills the catalog only once approved", async () => {
    const id = await create()
    await linkUnlinkedLines(db())
    expect(await catalog()).toEqual([])
    expect(await listAppliances(db(), "fr")).toEqual([])

    // Saved for later: still to review.
    const halfway = { ...soup, title: "Soupe de courge" }
    expect(await updateRecipe(db(), id, 1, halfway)).toEqual({ ok: true, id })
    expect(await readRecipe(db(), id)).toMatchObject({
      title: "Soupe de courge",
      status: "to_review",
      toCheck: ["Étape 2"],
    })
    expect(await catalog()).toEqual([])

    await createRecipe(db(), {
      ...soup,
      ingredients: [{ name: "Courge", quantity: null, unit: null }],
    })
    await updateRecipe(db(), id, 2, fixed, { approve: true })
    expect(await readRecipe(db(), id)).toMatchObject({
      ...fixed,
      status: "approved",
      toCheck: [],
      pageIds: [expect.any(String), expect.any(String)],
    })
    // Matched to the known one, and nothing of the misread name.
    expect(await catalog()).toEqual(["Courge", "Sel"])
    const lines = await db().select().from(recipeIngredient)
    expect(lines.every(({ ingredientId }) => ingredientId)).toBe(true)
  })

  it("stays approved when it is changed later", async () => {
    const id = await create()
    await updateRecipe(db(), id, 1, fixed, { approve: true })
    await updateRecipe(db(), id, 2, soup)
    expect(await readRecipe(db(), id)).toMatchObject({ status: "approved" })
  })

  it("is approved once when two people do it together", async () => {
    const id = await create()
    const results = await Promise.all(
      [soup, fixed].map((input) =>
        updateRecipe(db(), id, 1, input, { approve: true })
      )
    )
    expect(results.filter(({ ok }) => ok)).toHaveLength(1)
    expect(results).toContainEqual({ ok: false, error: "CHANGED" })
  })

  it("is listed with its status, and left out of an export", async () => {
    const id = await create()
    expect(await listRecipes(db(), "fr")).toMatchObject([
      { id, status: "to_review" },
    ])
    const exported = async () =>
      JSON.parse(await new Response(exportRecipes(db(), storage, [id])).text())
        .recipes
    expect(await exported()).toEqual([])
    await updateRecipe(db(), id, 1, fixed, { approve: true })
    const [only] = await exported()
    expect(only).toMatchObject({ title: "Soupe" })
    for (const key of ["status", "toCheck", "pageIds"]) {
      expect(only).not.toHaveProperty(key)
    }
  })

  it("is deleted with all its photos, and no other", async () => {
    const id = await create()
    const other = await create()
    await setRecipePhoto(db(), storage, id, data)
    await expectStored(5)
    await deleteRecipe(db(), storage, id)
    expect((await readRecipe(db(), other))?.pageIds).toHaveLength(2)
    await expectStored(2)
  })

  it("leaves nothing when it cannot be saved", async () => {
    const write = storage.write
    let left = 3
    const full = vi.spyOn(storage, "write").mockImplementation((...args) => {
      if (left-- > 0) return write.apply(storage, args)
      return Promise.reject(new Error("full"))
    })
    await expect(create()).rejects.toThrow("full")
    full.mockRestore()
    await expectStored(0)

    await expect(
      createRecipeToReview(db(), storage, { ...soup, servings: -1 }, [], pages)
    ).rejects.toThrow()
    expect(await db().select().from(recipe)).toEqual([])
    await expectStored(0)
  })
})
