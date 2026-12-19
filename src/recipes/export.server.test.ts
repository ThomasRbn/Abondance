import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"
import { createDb } from "@/db/client"
import { readPhoto } from "@/photos/photos.server"
import type { Storage } from "@/photos/storage.server"
import { createTemporaryDatabase, testDatabaseUrl } from "@/test/database"
import { phonePhoto } from "@/test/photo"
import { localSettings, openStorage } from "@/test/storage"
import { migrateDatabase } from "../../scripts/migrate"
import { exportFileName, exportRecipes } from "./export.server"
import { removeRecipePhoto, setRecipePhoto } from "./recipe-photo.server"
import type { RecipeInput } from "./recipes.schema"
import {
  createRecipe,
  deleteRecipe,
  importRecipe,
  listRecipes,
  readRecipe,
  setFavorite,
  updateRecipe,
} from "./recipes.server"
import {
  type DuplicateChoice,
  findDuplicates,
  importRecipes,
  readExport,
} from "./transfer"

const missing = "00000000-0000-4000-8000-000000000000"

const soup: RecipeInput = {
  title: "Soupe « de courge » 🥣",
  servings: 4,
  duration: 45,
  appliance: "Robot cuiseur",
  source: "Carnet, page 3",
  notes: "Moins de sel.\n\\ et \u2028 aussi.",
  ingredients: [
    { name: "Courge", quantity: 1.234, unit: "kg" },
    { name: "Œufs", quantity: 2, unit: null },
    { name: "Sel", quantity: null, unit: "pinch" },
  ],
  steps: [
    {
      text: "Cuire.",
      appliance: "Four",
      temperature: 100,
      speed: "2",
      duration: 300,
      program: "Gril",
    },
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

/** An installation: its database and its photos. */
async function install() {
  const database = await createTemporaryDatabase(testDatabaseUrl ?? "")
  await migrateDatabase(database.url)
  const { db, pool } = createDb(database.url)
  const { settings, cleanup } = await localSettings()
  return {
    db,
    storage: openStorage(settings),
    async remove() {
      await pool.end()
      await database.drop()
      await cleanup()
    },
  }
}
type Installation = Awaited<ReturnType<typeof install>>

const exported = ({ db, storage }: Installation, ids: string[]) =>
  new Response(exportRecipes(db, storage, ids)).text()

/** Imports a file as the page does, without the network in between. */
async function importInto(
  { db, storage }: Installation,
  text: string,
  choice: DuplicateChoice = "skip"
) {
  const file = readExport(text)
  if (!file.ok) throw new Error(file.error)
  const items = findDuplicates(file.recipes, await listRecipes(db, "fr"))
  return importRecipes(
    items.map((item) => ({ ...item, choice })),
    {
      save: (request) => importRecipe(db, request),
      sendPhoto: async (id, photo) => {
        const data = new Uint8Array(await photo.arrayBuffer())
        const result = await setRecipePhoto(db, storage, id, data)
        return result.ok ? 204 : 422
      },
      removePhoto: (id) => removeRecipePhoto(db, storage, id),
    },
    () => {}
  )
}

describe.skipIf(!testDatabaseUrl)("exporting and importing recipes", () => {
  let home: Installation
  let ids: string[]

  beforeAll(async () => {
    home = await install()
    ids = [await createRecipe(home.db, soup), await createRecipe(home.db, bare)]
    const photo = await phonePhoto()
    await setRecipePhoto(home.db, home.storage, ids[0] ?? "", photo)
    await setFavorite(home.db, ids[0] ?? "", true)
  })
  afterAll(() => home?.remove())

  it("gives the same recipes in an empty installation", async () => {
    const other = await install()
    try {
      const report = await importInto(other, await exported(home, ids))
      expect(report).toEqual({
        imported: 2,
        skipped: 0,
        failed: [],
        withoutPhoto: [],
      })
      for (const id of ids) {
        const before = await readRecipe(home.db, id)
        const after = await readRecipe(other.db, id)
        expect(after).toEqual({ ...before, photoId: after?.photoId })
        expect(Boolean(after?.photoId)).toBe(Boolean(before?.photoId))
      }
      const photoId = (await readRecipe(other.db, ids[0] ?? ""))?.photoId
      expect(
        await readPhoto(other.db, other.storage, photoId ?? "", "large")
      ).not.toBeNull()

      // A second time: nothing is added, nothing changes.
      const again = await importInto(other, await exported(home, ids))
      expect(again).toMatchObject({ imported: 0, skipped: 2 })
      expect(await listRecipes(other.db, "fr")).toHaveLength(2)
    } finally {
      await other.remove()
    }
  })

  it("replaces or copies a recipe only when asked", async () => {
    const other = await install()
    try {
      const [id = ""] = ids
      const text = await exported(home, [id])
      await importInto(other, text)
      await updateRecipe(other.db, id, 1, { ...bare, title: "Changée" })
      await importInto(other, text, "skip")
      expect((await readRecipe(other.db, id))?.title).toBe("Changée")
      await importInto(other, text, "copy")
      expect((await readRecipe(other.db, id))?.title).toBe("Changée")
      expect(await listRecipes(other.db, "fr")).toHaveLength(2)
      await importInto(other, text, "replace")
      expect(await readRecipe(other.db, id)).toMatchObject({
        ...soup,
        favorite: true,
        version: 3,
      })
      expect(await listRecipes(other.db, "fr")).toHaveLength(2)
    } finally {
      await other.remove()
    }
  })

  it("does not overwrite what changed since it was shown", async () => {
    const id = await createRecipe(home.db, bare)
    await updateRecipe(home.db, id, 1, { ...bare, notes: "Nouvelle" })
    const request = { favorite: true, recipe: soup }
    expect(
      await importRecipe(home.db, {
        ...request,
        id: null,
        replace: { id, version: 1 },
      })
    ).toEqual({ ok: false, error: "CHANGED" })
    // New when the file was read, but imported elsewhere since.
    expect(
      await importRecipe(home.db, { ...request, id, replace: null })
    ).toEqual({ ok: false, error: "CHANGED" })
    expect(await readRecipe(home.db, id)).toMatchObject({
      ...bare,
      notes: "Nouvelle",
      favorite: false,
    })
    await deleteRecipe(home.db, home.storage, id)
  })

  it("leaves out recipes that are gone", async () => {
    const result = readExport(
      await exported(home, [missing, ids[1] ?? "", missing])
    )
    if (!result.ok) throw new Error(result.error)
    expect(result.recipes.map((recipe) => recipe.title)).toEqual(["Tartines"])
    expect(readExport(await exported(home, [missing]))).toEqual({
      ok: true,
      recipes: [],
      unreadable: [],
    })
  })

  it("fails rather than leaving out a photo it cannot read", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {})
    const storage: Storage = {
      ...home.storage,
      read: () => Promise.reject(new Error("storage down")),
    }
    await expect(exported({ ...home, storage }, ids)).rejects.toThrow()
    vi.restoreAllMocks()
  })

  it("reads no further than what is downloaded", async () => {
    const read = vi.spyOn(home.storage, "read")
    const reader = exportRecipes(
      home.db,
      home.storage,
      Array(50).fill(ids[0])
    ).getReader()
    await reader.read()
    await reader.read()
    await reader.cancel()
    expect(read.mock.calls.length).toBeLessThan(5)
    read.mockRestore()
  })
})

describe("exportFileName", () => {
  const date = new Date("2026-12-19T10:00:00Z")
  it.each([
    [["Tarte à l’oignon"], "abondance-tarte-a-l-oignon.json"],
    [['"; x="\r\n../a'], "abondance-x-a.json"],
    [["🥣"], "abondance-2026-12-19.json"],
    [["a".repeat(200)], `abondance-${"a".repeat(60)}.json`],
    [[], "abondance-2026-12-19.json"],
    [["Un", "Deux"], "abondance-2026-12-19.json"],
  ])("names %j", (titles, expected) => {
    expect(exportFileName(titles, date)).toBe(expected)
  })
})
