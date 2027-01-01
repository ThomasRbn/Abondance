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
import { aiProvider } from "@/db/schema"
import { fakeAiKey, sampleRecipe, startFakeAi } from "@/test/ai"
import { createTemporaryDatabase, testDatabaseUrl } from "@/test/database"
import { migrateDatabase } from "../../scripts/migrate"
import {
  chooseProduct,
  deleteProvider,
  readAiSettings,
  readDateFromPhoto,
  readingModels,
  readRecipeFromPhotos,
  saveProvider,
  saveTask,
  testTask,
} from "./ai.server"
import { convertRecipe } from "./convert"
import type { AiTask } from "./names"
import { samplePage, sampleProducts } from "./sample"

describe.skipIf(!testDatabaseUrl)("the AI configuration", () => {
  let database: Awaited<ReturnType<typeof createTemporaryDatabase>>
  let connection: ReturnType<typeof createDb>
  let ai: Awaited<ReturnType<typeof startFakeAi>>
  const warn = vi.spyOn(console, "warn")

  beforeAll(async () => {
    database = await createTemporaryDatabase(testDatabaseUrl ?? "")
    await migrateDatabase(database.url)
    connection = createDb(database.url)
    ai = await startFakeAi()
  })
  afterAll(async () => {
    await ai.stop()
    await connection.pool.end()
    await database.drop()
  })
  beforeEach(async () => {
    vi.stubEnv("AUTH_SECRET", "a".repeat(40))
    warn.mockReset()
    ai.requests.length = 0
    await connection.db.delete(aiProvider)
  })
  afterEach(() => vi.unstubAllEnvs())

  const add = async (key: string | null = fakeAiKey, url = ai.url) => {
    const input = { id: null, name: "Fake", url, key }
    const result = await saveProvider(connection.db, input)
    if (!result.ok) throw new Error(result.error)
    return result.id
  }
  const use = async (
    task: AiTask,
    model: string,
    fallbackModel: string | null = null
  ) => {
    const providerId = await add()
    const choice = { providerId, model, fallbackModel }
    expect(await saveTask(connection.db, { task, choice })).toBe(true)
  }
  const models = () => ai.requests.map(({ body }) => body.model)

  it("starts without AI", async () => {
    expect(await readAiSettings(connection.db)).toEqual({
      providers: [],
      tasks: [
        { task: "read_recipe", choice: null },
        { task: "choose_product", choice: null },
      ],
    })
    const result = await readRecipeFromPhotos(connection.db, [samplePage])
    expect(result).toMatchObject({ ok: false, error: "NOT_CONFIGURED" })
    expect(await testTask(connection.db, "read_recipe")).toEqual(result)
  })

  it("keeps the key encrypted, and only says that there is one", async () => {
    const id = await add()
    const other = await add(null)
    const { providers } = await readAiSettings(connection.db)
    expect(providers).toEqual([
      { id, name: "Fake", url: ai.url, hasKey: true },
      { id: other, name: "Fake", url: ai.url, hasKey: false },
    ])
    const rows = await connection.db.select().from(aiProvider)
    expect(JSON.stringify(rows)).not.toContain(fakeAiKey)
  })

  it("never sends a stored key to another address", async () => {
    const id = await add()
    const { db } = connection
    const moved = { id, name: "Fake", url: "https://evil.example", key: null }
    expect(await saveProvider(db, moved)).toEqual({
      ok: false,
      error: "KEY_NEEDED",
    })
    const { providers } = await readAiSettings(db)
    expect(providers[0]?.url).toBe(ai.url)
    expect(await saveProvider(db, { ...moved, key: "other" })).toEqual({
      ok: true,
      id,
    })
  })

  it("keeps the key when only the name changes", async () => {
    await use("read_recipe", "good")
    const { providers } = await readAiSettings(connection.db)
    const id = providers[0]?.id ?? ""
    const renamed = { id, name: "Renamed", url: ai.url, key: null }
    expect(await saveProvider(connection.db, renamed)).toMatchObject({
      ok: true,
    })
    expect(
      await readRecipeFromPhotos(connection.db, [samplePage])
    ).toMatchObject({ ok: true })
  })

  it("stops the tasks of a deleted service", async () => {
    await use("read_recipe", "good")
    const { db } = connection
    const id = (await readAiSettings(db)).providers[0]?.id ?? ""
    await deleteProvider(db, id)
    const { providers, tasks } = await readAiSettings(db)
    expect(providers).toEqual([])
    expect(tasks[0]?.choice).toBeNull()
    const choice = { providerId: id, model: "good", fallbackModel: null }
    expect(await saveTask(db, { task: "read_recipe", choice })).toBe(false)
    const gone = { id, name: "Fake", url: ai.url, key: null }
    expect(await saveProvider(db, gone)).toEqual({
      ok: false,
      error: "DELETED",
    })
  })

  it("changes the model of a task, or stops using an AI", async () => {
    await use("read_recipe", "good", "fenced")
    await use("read_recipe", "fenced")
    const { db } = connection
    expect((await readAiSettings(db)).tasks[0]?.choice).toMatchObject({
      model: "fenced",
      fallbackModel: null,
    })
    await saveTask(db, { task: "read_recipe", choice: null })
    expect((await readAiSettings(db)).tasks[0]?.choice).toBeNull()
  })

  it("reads a recipe, page after page", async () => {
    await use("read_recipe", "good")
    const pages = [samplePage, { type: "image/jpeg", data: new Uint8Array(1) }]
    expect(await readRecipeFromPhotos(connection.db, pages)).toEqual({
      ok: true,
      data: convertRecipe(sampleRecipe),
      model: "good",
    })
    expect(JSON.stringify(ai.requests[0]?.body.messages)).toMatch(
      /image\/webp.*image\/jpeg/
    )
  })

  it("tries the fallback model when the first one fails", async () => {
    await use("read_recipe", "limited", "good")
    expect(
      await readRecipeFromPhotos(connection.db, [samplePage])
    ).toMatchObject({ ok: true, model: "good" })
    expect(models()).toEqual(["limited", "good"])
    expect(warn).toHaveBeenCalledExactlyOnceWith(
      "AI task read_recipe failed with limited: RATE_LIMITED"
    )
  })

  it("asks one model only, as long as the household uses it", async () => {
    const { db } = connection
    expect(await readingModels(db)).toEqual([])
    await use("read_recipe", "good", "limited")
    expect(await readingModels(db)).toEqual(["limited", "good"])
    const read = (model: string) =>
      readRecipeFromPhotos(db, [samplePage], model)
    expect(await read("limited")).toMatchObject({ error: "RATE_LIMITED" })
    expect(models()).toEqual(["limited"])
    expect(await read("fenced")).toMatchObject({ model: "good" })
    expect(models()).toEqual(["limited", "good"])
    await use("read_recipe", "good", "good")
    expect(await readingModels(db)).toEqual(["good"])
  })

  it("does not insist with a key that is refused", async () => {
    await use("read_recipe", "gemini-bad-key", "good")
    expect(
      await readRecipeFromPhotos(connection.db, [samplePage])
    ).toMatchObject({ ok: false, error: "INVALID_KEY" })
    expect(models()).toEqual(["gemini-bad-key"])
  })

  it("only accepts a product that was offered", async () => {
    await use("choose_product", "good")
    expect(await chooseProduct(connection.db, sampleProducts)).toMatchObject({
      ok: true,
      data: { choice: "b" },
    })
    await use("choose_product", "invented-product")
    expect(await chooseProduct(connection.db, sampleProducts)).toMatchObject({
      ok: false,
      error: "BAD_RESPONSE",
    })
  })

  it("says that the key must be typed again when the secret changed", async () => {
    await use("read_recipe", "good")
    vi.stubEnv("AUTH_SECRET", "b".repeat(40))
    expect(
      await readRecipeFromPhotos(connection.db, [samplePage])
    ).toMatchObject({ ok: false, error: "UNREADABLE_KEY" })
    expect(ai.requests).toEqual([])
  })

  it("fails the test of a model that reads a wrong unit", async () => {
    await use("read_recipe", "wrong-unit")
    expect(await testTask(connection.db, "read_recipe")).toMatchObject({
      results: [{ error: "WRONG_ANSWER" }],
    })
  })

  it.each<AiTask>(["read_recipe", "choose_product"])(
    "tests both models of %s, and checks what they answer",
    async (task) => {
      await use(task, "good", "wrong-answer")
      expect(await testTask(connection.db, task)).toEqual({
        ok: true,
        results: [
          { model: "good", error: null, detail: null },
          { model: "wrong-answer", error: "WRONG_ANSWER", detail: null },
        ],
      })
      await use(task, "does-not-exist", "does-not-exist")
      expect(await testTask(connection.db, task)).toEqual({
        ok: true,
        results: [
          {
            model: "does-not-exist",
            error: "UNKNOWN_MODEL",
            detail: "No model does-not-exist",
          },
        ],
      })
    }
  )

  it("asks for formats without limits, which strict services refuse", async () => {
    await use("read_recipe", "good")
    await use("choose_product", "good")
    const { db } = connection
    await readRecipeFromPhotos(db, [samplePage])
    await readDateFromPhoto(db, samplePage, "FR")
    await chooseProduct(db, sampleProducts)
    expect(ai.requests).toHaveLength(3)
    for (const { body } of ai.requests) {
      const { schema } = body.response_format.json_schema
      expect(JSON.stringify(schema)).not.toMatch(/"(min|max|pattern|format)/)
    }
  })
})
