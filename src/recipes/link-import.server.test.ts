import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest"
import { createDb } from "@/db/client"
import { recipe } from "@/db/schema"
import { listIngredients } from "@/ingredients/ingredients.server"
import type { PageResult } from "@/links/fetch-page.server"
import { createTemporaryDatabase, testDatabaseUrl } from "@/test/database"
import { migrateDatabase } from "../../scripts/migrate"
import { importLink } from "./link-import.server"
import { readRecipe } from "./recipes.server"

const html = `<script type="application/ld+json">${JSON.stringify({
  "@type": "Recipe",
  name: "Tarte test",
  recipeYield: "6 personnes",
  recipeIngredient: ["200 g de farine", "1 sachet de levure"],
  recipeInstructions: [{ text: "Mélanger." }],
})}</script>`

describe.skipIf(!testDatabaseUrl)("importLink", () => {
  let database: Awaited<ReturnType<typeof createTemporaryDatabase>>
  let connection: ReturnType<typeof createDb>
  beforeAll(async () => {
    database = await createTemporaryDatabase(testDatabaseUrl ?? "")
    await migrateDatabase(database.url)
    connection = createDb(database.url)
  })
  afterAll(async () => {
    await connection?.pool.end()
    await database?.drop()
  })
  beforeEach(() => connection.db.delete(recipe))

  const load = (pasted: string, page: PageResult) =>
    importLink(connection.db, pasted, "fr", async () => page)

  it("creates a recipe to review, with its page as the source", async () => {
    const url = "https://site.test/tarte"
    const result = await load("site.test/t", { ok: true, html, url })
    if (!result.ok) throw new Error(result.error)
    expect(await readRecipe(connection.db, result.recipeId)).toMatchObject({
      title: "Tarte test",
      servings: 6,
      status: "to_review",
      source: url,
      pageIds: [],
      toCheck: ["levure\u00a0: 1 sachet"],
      ingredients: [
        { name: "farine", quantity: 200, unit: "g" },
        { name: "levure", quantity: 1, unit: null },
      ],
      steps: [{ text: "Mélanger." }],
    })
    // A misread name must not enter the catalog.
    expect(await listIngredients(connection.db, "fr")).toEqual([])
  })

  it("keeps the link that was given when the final one is too long", async () => {
    const url = `https://site.test/${"a".repeat(1000)}`
    const result = await load("https://s.test/t", { ok: true, html, url })
    if (!result.ok) throw new Error(result.error)
    expect(await readRecipe(connection.db, result.recipeId)).toMatchObject({
      source: "https://s.test/t",
    })
  })

  it("saves nothing when there is no recipe", async () => {
    const url = "https://site.test/"
    const titleOnly =
      '<script type="application/ld+json">{"@type":"Recipe","name":"A"}</script>'
    for (const other of ["<p>Bonjour</p>", titleOnly]) {
      expect(await load(url, { ok: true, html: other, url })).toEqual({
        ok: false,
        error: "NO_RECIPE",
      })
    }
    expect(await load(url, { ok: false, error: "REFUSED" })).toEqual({
      ok: false,
      error: "REFUSED",
    })
    expect(await load("bonjour", { ok: true, html, url })).toEqual({
      ok: false,
      error: "INVALID",
    })
    expect(await connection.db.select().from(recipe)).toEqual([])
  })
})
