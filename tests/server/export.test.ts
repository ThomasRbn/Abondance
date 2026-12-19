import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { createAuth } from "@/auth/auth.server"
import { setupFirstAccount } from "@/auth/auth.service"
import { createDb } from "@/db/client"
import { setRecipePhoto } from "@/recipes/recipe-photo.server"
import { createRecipe } from "@/recipes/recipes.server"
import { readExport } from "@/recipes/transfer"
import { createTemporaryDatabase, testDatabaseUrl } from "@/test/database"
import { phonePhoto } from "@/test/photo"
import { localSettings, openStorage } from "@/test/storage"
import { migrateDatabase } from "../../scripts/migrate"
import { type RunningServer, startServer } from "./harness"

const AUTH_SECRET = "e".repeat(40)

describe.skipIf(!testDatabaseUrl)("exporting recipes", () => {
  let database: Awaited<ReturnType<typeof createTemporaryDatabase>>
  let connection: ReturnType<typeof createDb>
  let server: RunningServer
  let cleanup = async () => {}
  let cookie = ""
  const ids: string[] = []

  beforeAll(async () => {
    database = await createTemporaryDatabase(testDatabaseUrl ?? "")
    await migrateDatabase(database.url)
    connection = createDb(database.url)
    const { db } = connection
    const created = await localSettings()
    cleanup = created.cleanup
    const account = await setupFirstAccount(db, createAuth(db, AUTH_SECRET), {
      username: "thomas",
      password: "test-password-123",
      language: "fr",
    })
    cookie = account.headers
      .getSetCookie()
      .map((header) => header.split(";")[0])
      .join("; ")
    for (const title of ["Crêpes", "Flan"]) {
      const id = await createRecipe(db, {
        title,
        servings: 2,
        duration: null,
        appliance: null,
        source: null,
        notes: null,
        ingredients: [],
        steps: [],
      })
      ids.push(id)
      const storage = openStorage(created.settings)
      await setRecipePhoto(db, storage, id, await phonePhoto())
    }
    server = await startServer({
      DATABASE_URL: database.url,
      AUTH_SECRET,
      ...created.settings,
    })
  })
  afterAll(async () => {
    await server?.stop()
    await connection?.pool.end()
    await database?.drop()
    await cleanup()
  })

  const post = (chosen: string[], headers: Record<string, string> = {}) =>
    fetch(new URL("/api/recipes/export", server.url), {
      method: "POST",
      redirect: "manual",
      headers: { cookie, ...headers },
      body: new URLSearchParams(chosen.map((id) => ["id", id])),
    })

  it("downloads the chosen recipes, each once, with their photos", async () => {
    const response = await post([...ids, ...ids])
    expect(response.status).toBe(200)
    expect(response.headers.get("content-type")).toMatch(/^application\/json/)
    expect(response.headers.get("cache-control")).toBe("no-store")
    expect(response.headers.get("content-disposition")).toMatch(
      /^attachment; filename="abondance-\d{4}-\d\d-\d\d\.json"$/
    )
    const result = readExport(await response.text())
    if (!result.ok) throw new Error(result.error)
    expect(result.recipes.map((recipe) => recipe.id)).toEqual(ids)
    for (const { photo } of result.recipes) {
      const data = Buffer.from(photo?.data ?? "", "base64")
      expect(data.subarray(8, 12).toString()).toBe("WEBP")
    }
  })

  it("names the file after a single recipe", async () => {
    const response = await post(ids.slice(0, 1))
    expect(response.headers.get("content-disposition")).toBe(
      'attachment; filename="abondance-crepes.json"'
    )
    await response.text()
  })

  it("sends a signed-out visitor to the sign-in page, with nothing", async () => {
    const response = await post(ids, { cookie: "" })
    expect(response.status).toBe(303)
    expect(response.headers.get("location")).toBe("/sign-in")
    expect(await response.text()).toBe("")
  })

  it.each([[[]], [["nonsense"]], [["' or 1=1 --"]]])(
    "refuses %j",
    async (chosen) => {
      expect((await post(chosen)).status).toBe(400)
    }
  )
})
