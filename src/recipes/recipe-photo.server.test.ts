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
import { photo, recipe } from "@/db/schema"
import { checkPhotos, savePhoto } from "@/photos/photos.server"
import type { Storage } from "@/photos/storage.server"
import { createTemporaryDatabase, testDatabaseUrl } from "@/test/database"
import { phonePhoto } from "@/test/photo"
import { localSettings, openStorage } from "@/test/storage"
import { migrateDatabase } from "../../scripts/migrate"
import { removeRecipePhoto, setRecipePhoto } from "./recipe-photo.server"
import {
  createRecipe,
  deleteRecipe,
  readRecipe,
  updateRecipe,
} from "./recipes.server"

const missing = "00000000-0000-4000-8000-000000000000"
const flan = {
  title: "Flan",
  servings: 4,
  duration: null,
  appliance: null,
  source: null,
  notes: null,
  ingredients: [],
  steps: [],
}

describe.skipIf(!testDatabaseUrl)("a recipe's photo", () => {
  let database: Awaited<ReturnType<typeof createTemporaryDatabase>>
  let connection: ReturnType<typeof createDb>
  let storage: Storage
  let cleanup = async () => {}
  let data: Buffer
  let id = ""
  const db = () => connection.db

  beforeAll(async () => {
    database = await createTemporaryDatabase(testDatabaseUrl ?? "")
    await migrateDatabase(database.url)
    connection = createDb(database.url)
    data = await phonePhoto()
  })
  beforeEach(async () => {
    await db().delete(recipe)
    await db().delete(photo)
    const created = await localSettings()
    storage = openStorage(created.settings)
    cleanup = created.cleanup
    id = await createRecipe(db(), flan)
  })
  afterEach(async () => {
    vi.restoreAllMocks()
    await cleanup()
  })
  afterAll(async () => {
    await connection?.pool.end()
    await database?.drop()
  })

  const photoOf = async () => (await readRecipe(db(), id))?.photoId
  /** Nothing is missing, and nothing is left behind. */
  const expectStored = async (count: number) =>
    expect(await checkPhotos(db(), storage)).toEqual({
      count,
      incomplete: [],
      unknown: [],
    })

  it("replaces the former photo, files included", async () => {
    const first = await setRecipePhoto(db(), storage, id, data)
    expect(first).toEqual({ ok: true, id: await photoOf() })
    const second = await setRecipePhoto(db(), storage, id, data)
    expect(second).toEqual({ ok: true, id: await photoOf() })
    expect(second).not.toEqual(first)
    await expectStored(1)
  })

  it("does not get in the way of someone editing the recipe", async () => {
    await setRecipePhoto(db(), storage, id, data)
    const before = await photoOf()
    expect(await updateRecipe(db(), id, 1, flan)).toEqual({ ok: true, id })
    expect(await photoOf()).toBe(before)
  })

  it("keeps the former photo when the new one is refused", async () => {
    await setRecipePhoto(db(), storage, id, data)
    const before = await photoOf()
    expect(
      await setRecipePhoto(db(), storage, id, Buffer.from("nonsense"))
    ).toEqual({ ok: false, error: "UNREADABLE" })
    expect(await photoOf()).toBe(before)
    await expectStored(1)
  })

  it("keeps the former photo when the storage fails", async () => {
    await setRecipePhoto(db(), storage, id, data)
    const before = await photoOf()
    const full = vi.spyOn(storage, "write").mockRejectedValue(new Error("full"))
    await expect(setRecipePhoto(db(), storage, id, data)).rejects.toThrow(
      "full"
    )
    full.mockRestore()
    expect(await photoOf()).toBe(before)
    await expectStored(1)
  })

  it("stores nothing for a recipe that is gone", async () => {
    expect(await setRecipePhoto(db(), storage, missing, data)).toEqual({
      ok: false,
      error: "DELETED",
    })
    await expectStored(0)
  })

  it("keeps exactly one of several photos sent at once", async () => {
    const results = await Promise.all(
      [1, 2, 3, 4].map(() => setRecipePhoto(db(), storage, id, data))
    )
    expect(results.every((result) => result.ok)).toBe(true)
    expect(results).toContainEqual({ ok: true, id: await photoOf() })
    await expectStored(1)
  })

  it("leaves nothing behind when the recipe is deleted meanwhile", async () => {
    await setRecipePhoto(db(), storage, id, data)
    await Promise.all([
      setRecipePhoto(db(), storage, id, data),
      deleteRecipe(db(), storage, id),
      setRecipePhoto(db(), storage, id, data),
    ])
    expect(await readRecipe(db(), id)).toBeNull()
    await expectStored(0)
  })

  it("removes the photo, or does nothing without one", async () => {
    await setRecipePhoto(db(), storage, id, data)
    await removeRecipePhoto(db(), storage, id)
    expect(await photoOf()).toBeNull()
    await removeRecipePhoto(db(), storage, id)
    await removeRecipePhoto(db(), storage, missing)
    await expectStored(0)
  })

  it("deletes the photo with the recipe, and no other", async () => {
    const other = await createRecipe(db(), flan)
    await setRecipePhoto(db(), storage, other, data)
    await setRecipePhoto(db(), storage, id, data)
    await deleteRecipe(db(), storage, id)
    expect((await readRecipe(db(), other))?.photoId).toBeTruthy()
    await expectStored(1)
  })

  it("refuses to give one photo to two recipes", async () => {
    const saved = await savePhoto(db(), storage, { kind: "dish", data })
    if (!saved.ok) throw new Error(saved.error)
    await createRecipe(db(), flan)
    await expect(
      db().update(recipe).set({ photoId: saved.id })
    ).rejects.toThrow()
  })
})
