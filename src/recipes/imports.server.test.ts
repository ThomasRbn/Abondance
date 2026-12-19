import { eq } from "drizzle-orm"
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
import { saveProvider, saveTask } from "@/ai/ai.server"
import { createDb } from "@/db/client"
import { aiProvider, photo, recipe, recipeImport } from "@/db/schema"
import { type ProcessedImage, processImage } from "@/photos/image.server"
import { checkPhotos } from "@/photos/photos.server"
import type { Storage } from "@/photos/storage.server"
import { fakeAiKey, startFakeAi } from "@/test/ai"
import { createTemporaryDatabase, testDatabaseUrl } from "@/test/database"
import { phonePhoto } from "@/test/photo"
import { localSettings, openStorage } from "@/test/storage"
import { migrateDatabase } from "../../scripts/migrate"
import {
  createImport,
  deleteImport,
  listImports,
  readAgain,
  readImport,
  readNextImport,
  readSecondReading,
  retryImport,
} from "./imports.server"
import { recipeInputSchema } from "./recipes.schema"
import {
  createRecipe,
  deleteRecipe,
  listRecipes,
  readRecipe,
  updateRecipe,
} from "./recipes.server"

const missing = "00000000-0000-4000-8000-000000000000"

describe.skipIf(!testDatabaseUrl)("imports", () => {
  let database: Awaited<ReturnType<typeof createTemporaryDatabase>>
  let connection: ReturnType<typeof createDb>
  let ai: Awaited<ReturnType<typeof startFakeAi>>
  let storage: Storage
  let cleanup = async () => {}
  let pages: ProcessedImage[]
  const db = () => connection.db
  const wake = vi.fn(async () => {})

  beforeAll(async () => {
    vi.stubEnv("AUTH_SECRET", "a".repeat(40))
    vi.spyOn(console, "warn").mockImplementation(() => {})
    database = await createTemporaryDatabase(testDatabaseUrl ?? "")
    await migrateDatabase(database.url)
    connection = createDb(database.url)
    ai = await startFakeAi()
    const result = await processImage(await phonePhoto())
    if (!result.ok) throw new Error(result.error)
    pages = [result.image, { ...result.image, width: 1 }]
  })
  beforeEach(async () => {
    await db().delete(recipeImport)
    await db().delete(recipe)
    await db().delete(photo)
    await db().delete(aiProvider)
    const created = await localSettings()
    storage = openStorage(created.settings)
    cleanup = created.cleanup
    wake.mockClear()
    ai.requests.length = 0
  })
  afterEach(() => cleanup())
  afterAll(async () => {
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
    await ai?.stop()
    await connection?.pool.end()
    await database?.drop()
  })

  async function choose(model: string) {
    await db().delete(aiProvider)
    const provider = await saveProvider(db(), {
      id: null,
      name: "Fake",
      url: ai.url,
      key: fakeAiKey,
    })
    if (!provider.ok) throw new Error(provider.error)
    const choice = { providerId: provider.id, model, fallbackModel: null }
    await saveTask(db(), { task: "read_recipe", choice })
  }
  const create = (language: "fr" | "en" = "fr") =>
    createImport(db(), storage, pages, language, wake)
  const readNext = (pause = 5) => readNextImport(db(), storage, pause)
  const expectStored = async (count: number) =>
    expect(await checkPhotos(db(), storage)).toEqual({
      count,
      incomplete: [],
      unknown: [],
    })

  it("keeps the pages, then gives them to the recipe", async () => {
    await choose("good")
    const id = await create()
    expect(wake).toHaveBeenCalledOnce()
    await expectStored(2)
    expect(await listImports(db())).toEqual([
      {
        id,
        status: "waiting",
        error: null,
        retryInMinutes: null,
        firstPageId: expect.any(String),
      },
    ])
    expect(await readNext()).toBe("read")
    const state = await readImport(db(), id)
    expect(state).toMatchObject({ status: "done", error: null })
    const saved = await readRecipe(db(), state?.recipeId ?? "")
    expect(saved).toMatchObject({ status: "to_review" })
    expect(saved?.pageIds).toHaveLength(2)
    expect(await listImports(db())).toEqual([])
    expect(await readNext()).toBeNull()

    // Nothing stays behind the recipe, and the import does not take it away.
    await deleteImport(db(), storage, id)
    await expectStored(2)
    await deleteRecipe(db(), storage, saved?.id ?? "")
    await expectStored(0)
    expect(await readImport(db(), id)).toBeNull()
  })

  it("leaves nothing when the pages cannot be stored", async () => {
    const write = storage.write
    let left = 3
    const full = vi.spyOn(storage, "write").mockImplementation((...args) => {
      if (left-- > 0) return write.apply(storage, args)
      return Promise.reject(new Error("full"))
    })
    await expect(create()).rejects.toThrow("full")
    full.mockRestore()
    wake.mockRejectedValueOnce(new Error("no queue"))
    await expect(create()).rejects.toThrow("no queue")
    expect(await listImports(db())).toEqual([])
    await expectStored(0)
  })

  it.each([
    ["limited", "RATE_LIMITED"],
    ["broken", "UNAVAILABLE"],
  ])("never gives up on a service that is %s", async (model, error) => {
    await choose(model)
    const id = await create()
    for (let attempt = 0; attempt < 8; attempt++) {
      expect(await readNext(5)).toBe("paused")
    }
    expect(await readImport(db(), id)).toEqual({
      status: "waiting",
      error,
      retryInMinutes: 5,
      recipeId: null,
    })
    await choose("good")
    expect(await readNext()).toBe("read")
    expect(await readImport(db(), id)).toMatchObject({
      status: "done",
      retryInMinutes: null,
    })
  })

  it("says why it failed, keeps the pages, and tries again", async () => {
    const id = await create()
    expect(await readNext()).toBe("read")
    expect(await readImport(db(), id)).toMatchObject({
      status: "failed",
      error: "NOT_CONFIGURED",
    })
    await expectStored(2)
    expect(await readNext()).toBeNull()

    await choose("good")
    wake.mockClear()
    expect(await retryImport(db(), id, wake)).toBe(true)
    expect(wake).toHaveBeenCalledOnce()
    expect(await readNext()).toBe("read")
    expect(await readImport(db(), id)).toMatchObject({ status: "done" })
    // Nothing left to try.
    expect(await retryImport(db(), id, wake)).toBe(false)
    expect(await retryImport(db(), missing, wake)).toBe(false)
    expect(wake).toHaveBeenCalledOnce()
  })

  it("takes over an import that was cut off, but not forever", async () => {
    await choose("good")
    const id = await create()
    const cut = (id: string, attempts: number) =>
      db()
        .update(recipeImport)
        .set({ status: "reading", attempts })
        .where(eq(recipeImport.id, id))
    await cut(id, 4)
    expect(await readNext()).toBe("read")
    expect(await readImport(db(), id)).toMatchObject({ status: "done" })

    const other = await create()
    await cut(other, 5)
    expect(await readNext()).toBeNull()
    expect(await readImport(db(), other)).toMatchObject({
      status: "failed",
      error: "FAILED",
    })
    expect(await readImport(db(), id)).toMatchObject({ status: "done" })
    await expectStored(4)
  })

  it("reads in order, after which come those that got no answer", async () => {
    await choose("good")
    const ids = [await create(), await create(), await create()]
    await db()
      .update(recipeImport)
      .set({ attempts: 1, error: "TIMEOUT" })
      .where(eq(recipeImport.id, ids[0] ?? ""))
    const order: (string | undefined)[] = []
    while (await readNext()) {
      const left = (await listImports(db())).map(({ id }) => id)
      order.push(ids.find((id) => !left.includes(id) && !order.includes(id)))
    }
    expect(order).toEqual([ids[1], ids[2], ids[0]])
  })

  it("saves nothing for an import deleted while it is read", async () => {
    await choose("slow")
    const id = await create()
    const reading = readNext()
    await vi.waitFor(() => expect(ai.requests).toHaveLength(1), 5000)
    await deleteImport(db(), storage, id)
    await expectStored(0)
    expect(await reading).toBe("read")
    expect(await listRecipes(db(), "fr")).toEqual([])
    await expectStored(0)
  })

  it("saves one recipe when another process took over", async () => {
    await choose("slow")
    await create()
    const first = readNext()
    await vi.waitFor(() => expect(ai.requests).toHaveLength(1), 5000)
    await Promise.all([first, readNext()])
    expect(await listRecipes(db(), "fr")).toHaveLength(1)
    await expectStored(2)
  })

  it("fails when a page is gone", async () => {
    await choose("good")
    const id = await create()
    const gone = vi.spyOn(storage, "read").mockResolvedValue(null)
    expect(await readNext()).toBe("read")
    gone.mockRestore()
    expect(await readImport(db(), id)).toMatchObject({ error: "FAILED" })
    expect(ai.requests).toEqual([])
  })

  it("writes in the language of the person who sent the pages", async () => {
    await choose("untitled")
    for (const language of ["fr", "en"] as const) {
      await create(language)
      await readNext()
    }
    const titles = (await listRecipes(db(), "fr")).map(({ title }) => title)
    expect(titles.sort()).toEqual(["Recette sans titre", "Untitled recipe"])
  })

  it("says when there is no recipe", async () => {
    await choose("no-recipe")
    const id = await create()
    expect(await readNext()).toBe("read")
    expect(await readImport(db(), id)).toMatchObject({ error: "NO_RECIPE" })
    await deleteImport(db(), storage, id)
    await deleteImport(db(), storage, id)
    await expectStored(0)
  })

  describe("reading again", () => {
    /** A recipe to check, that someone has already corrected. */
    async function corrected() {
      await choose("good")
      const id = await create()
      await readNext()
      const recipeId = (await readImport(db(), id))?.recipeId ?? ""
      const found = await readRecipe(db(), recipeId)
      if (!found) throw new Error("no recipe")
      await updateRecipe(db(), recipeId, found.version, {
        ...recipeInputSchema.parse(found),
        title: "Corrigée",
      })
      wake.mockClear()
      return recipeId
    }
    const again = (recipeId: string, model = "wrong-unit") =>
      readAgain(db(), recipeId, model, "fr", wake)
    const second = (recipeId: string) => readSecondReading(db(), recipeId)

    it("keeps what it finds apart from the recipe", async () => {
      const recipeId = await corrected()
      const before = await readRecipe(db(), recipeId)
      expect(await second(recipeId)).toBeNull()
      await choose("wrong-unit")
      ai.requests.length = 0
      expect(await again(recipeId)).toBe(true)
      expect(wake).toHaveBeenCalledOnce()
      expect(await second(recipeId)).toMatchObject({
        status: "waiting",
        model: "wrong-unit",
        reading: null,
      })
      // It is not a new recipe.
      expect(await listImports(db())).toEqual([])

      expect(await readNext()).toBe("read")
      const found = await second(recipeId)
      expect(found).toMatchObject({ status: "done", error: null })
      expect(found?.reading?.recipe.title).toBe("Salade de lentilles")
      expect(found?.reading?.recipe.ingredients[2]).toMatchObject({
        name: "huile",
        unit: "cl",
      })
      expect(JSON.stringify(ai.requests)).toMatch(/webp.*webp/)
      expect(await readRecipe(db(), recipeId)).toEqual(before)
      expect(await listRecipes(db(), "fr")).toHaveLength(1)

      // Closing the comparison leaves the recipe and its pages.
      await deleteImport(db(), storage, found?.id ?? "")
      expect(await second(recipeId)).toBeNull()
      expect(await readRecipe(db(), recipeId)).toEqual(before)
      await expectStored(2)
    })

    it("only reads once when asked twice, and again once done", async () => {
      const recipeId = await corrected()
      expect(
        await Promise.all([again(recipeId, "good"), again(recipeId, "good")])
      ).toEqual([true, true])
      const first = await second(recipeId)
      expect(await readNext()).toBe("read")
      expect(await readNext()).toBeNull()
      expect(await again(recipeId, "good")).toBe(true)
      const next = await second(recipeId)
      expect(next).toMatchObject({ status: "waiting", reading: null })
      expect(next?.id).not.toBe(first?.id)
    })

    it("says why it failed, and tries again", async () => {
      const recipeId = await corrected()
      await choose("limited")
      await again(recipeId, "limited")
      expect(await readNext(5)).toBe("paused")
      expect(await second(recipeId)).toMatchObject({
        status: "waiting",
        error: "RATE_LIMITED",
        retryInMinutes: 5,
      })
      await choose("no-recipe")
      const id = (await second(recipeId))?.id ?? ""
      expect(await retryImport(db(), id, wake)).toBe(true)
      expect(await readNext()).toBe("read")
      expect(await second(recipeId)).toMatchObject({
        status: "failed",
        error: "NO_RECIPE",
      })
      await expectStored(2)
    })

    it("is only for a recipe to check that has pages", async () => {
      const recipeId = await corrected()
      const found = await readRecipe(db(), recipeId)
      if (!found) throw new Error("no recipe")
      const input = recipeInputSchema.parse(found)
      const typed = await createRecipe(db(), input)
      expect(await again(typed)).toBe(false)
      expect(await again(missing)).toBe(false)

      // Approving drops it, even while it is read.
      await choose("slow")
      await again(recipeId, "slow")
      ai.requests.length = 0
      const reading = readNext()
      await vi.waitFor(() => expect(ai.requests).toHaveLength(1), 5000)
      const { version } = found
      await updateRecipe(db(), recipeId, version, input, { approve: true })
      expect(await reading).toBe("read")
      expect(await second(recipeId)).toBeNull()
      expect(await again(recipeId)).toBe(false)
      expect(wake).toHaveBeenCalledOnce()
    })

    it("goes away with the recipe", async () => {
      const recipeId = await corrected()
      await again(recipeId)
      await deleteRecipe(db(), storage, recipeId)
      expect(await second(recipeId)).toBeNull()
      expect(await readNext()).toBeNull()
      await expectStored(0)
    })
  })
})
