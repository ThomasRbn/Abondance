import { eq } from "drizzle-orm"
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest"
import { createDb } from "@/db/client"
import {
  ingredient,
  ingredientName,
  recipe,
  recipeIngredient,
} from "@/db/schema"
import type { RecipeInput } from "@/recipes/recipes.schema"
import {
  createRecipe,
  deleteRecipe,
  readRecipe,
  updateRecipe,
} from "@/recipes/recipes.server"
import { createTemporaryDatabase, testDatabaseUrl } from "@/test/database"
import { openStorage } from "@/test/storage"
import { migrateDatabase } from "../../scripts/migrate"
import {
  type IngredientInput,
  ingredientInputSchema,
} from "./ingredients.schema"
import {
  createIngredient,
  deleteIngredient,
  linkUnlinkedLines,
  listIngredients,
  mergeIngredients,
  readIngredient,
  setAisle,
  updateIngredient,
} from "./ingredients.server"
import { ingredientKey } from "./key"

// Never used: these recipes have no photo.
const storage = openStorage({ DATA_DIR: "/nonexistent" })
const missing = "00000000-0000-4000-8000-000000000000"

const input = (
  name: string,
  changes: Partial<IngredientInput> = {}
): IngredientInput => ({
  name,
  aisle: null,
  staple: false,
  synonyms: [],
  pieceGrams: null,
  gramsPer100Ml: null,
  ...changes,
})

const using = (title: string, ...names: string[]): RecipeInput => ({
  title,
  servings: 2,
  duration: null,
  appliance: null,
  source: null,
  notes: null,
  ingredients: names.map((name) => ({ name, quantity: 1, unit: null })),
  steps: [],
})

describe.skipIf(!testDatabaseUrl)("ingredient catalog", () => {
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
    await db().delete(ingredient)
  })
  afterAll(async () => {
    await connection?.pool.end()
    await database?.drop()
  })

  const catalog = async () =>
    (await listIngredients(db(), "fr")).map(({ name, synonyms }) =>
      [name, ...synonyms].join(" = ")
    )

  async function idOf(name: string): Promise<string> {
    const [row] = await db()
      .select({ id: ingredientName.ingredientId })
      .from(ingredientName)
      .where(eq(ingredientName.key, ingredientKey(name)))
    if (!row) throw new Error(`${name} is not in the catalog`)
    return row.id
  }

  async function read(name: string) {
    const found = await readIngredient(db(), await idOf(name), "fr")
    if (!found) throw new Error(`${name} is gone`)
    return found
  }

  /** The rule behind everything: a line belongs to the owner of its name. */
  async function expectConsistent() {
    const names = await db().select().from(ingredientName)
    const owner = new Map(names.map((row) => [row.key, row.ingredientId]))
    for (const row of names) expect(row.key).toBe(ingredientKey(row.name))
    for (const line of await db().select().from(recipeIngredient)) {
      expect(line.ingredientId, line.name).toBe(
        owner.get(ingredientKey(line.name))
      )
    }
    for (const row of await db().select().from(ingredient)) {
      expect(owner.get(ingredientKey(row.name)), row.name).toBe(row.id)
    }
  }

  async function created(value: IngredientInput): Promise<string> {
    const result = await createIngredient(db(), value)
    if (!result.ok) throw new Error(result.error)
    return result.id
  }

  describe("from recipes", () => {
    it("adds each ingredient once, whatever its spelling", async () => {
      await createRecipe(db(), using("Soupe", "Oignons", "Sel", "oignon"))
      await createRecipe(db(), using("Tarte", "OIGNON", "Œufs"))
      expect(await catalog()).toEqual(["Œufs", "Oignons", "Sel"])
      expect((await read("oignon")).recipes.map((r) => r.title)).toEqual([
        "Soupe",
        "Tarte",
      ])
      await expectConsistent()
    })

    it("keeps the words of each recipe", async () => {
      await createRecipe(db(), using("Soupe", "Oignon"))
      const id = await createRecipe(db(), using("Tarte", "OIGNONS"))
      expect((await readRecipe(db(), id))?.ingredients[0]?.name).toBe("OIGNONS")
    })

    it("forgets a typo once corrected, but not what someone filled in", async () => {
      const id = await createRecipe(db(), using("Soupe", "Ognon", "Sel", "Ail"))
      await setAisle(db(), await idOf("Sel"), "spices")
      await updateRecipe(db(), id, 1, using("Soupe", "Oignon", "Ail"))
      expect(await catalog()).toEqual(["Ail", "Oignon", "Sel"])
      await deleteRecipe(db(), storage, id)
      expect(await catalog()).toEqual(["Sel"])
    })

    it("keeps an ingredient that another recipe still uses", async () => {
      const id = await createRecipe(db(), using("Soupe", "Ail"))
      await createRecipe(db(), using("Aïoli", "Ail"))
      await deleteRecipe(db(), storage, id)
      expect(await catalog()).toEqual(["Ail"])
    })

    it("keeps unused ingredients with a synonym or a weight", async () => {
      const id = await createRecipe(db(), using("Soupe", "Ail", "Riz", "Lait"))
      const update = (name: string, changes: Partial<IngredientInput>) =>
        idOf(name).then((key) =>
          updateIngredient(db(), key, 1, input(name, changes))
        )
      await update("Ail", { synonyms: ["Gousse d’ail"] })
      await update("Riz", { gramsPer100Ml: 85 })
      await update("Lait", { pieceGrams: 1000 })
      await deleteRecipe(db(), storage, id)
      expect(await catalog()).toEqual(["Ail = Gousse d’ail", "Lait", "Riz"])
    })

    it("leaves the catalog alone when a save is refused", async () => {
      const id = await createRecipe(db(), using("Soupe", "Ail"))
      expect(
        await updateRecipe(db(), id, 9, using("Soupe", "Navet"))
      ).toMatchObject({ error: "CHANGED" })
      expect(await catalog()).toEqual(["Ail"])
    })

    it("links lines from before the catalog", async () => {
      const id = await createRecipe(db(), using("Soupe", "Oignons", "Sel"))
      await db().update(recipeIngredient).set({ ingredientId: null })
      await db().delete(ingredient)
      await db()
        .insert(recipeIngredient)
        .values({ recipeId: id, position: 9, name: "oignon" })
      await linkUnlinkedLines(db())
      expect(await catalog()).toEqual(["Oignons", "Sel"])
      await expectConsistent()
      const before = await db().select().from(ingredient)
      await linkUnlinkedLines(db())
      expect(await db().select().from(ingredient)).toEqual(before)
    })
  })

  describe("editing", () => {
    it("creates, reads and replaces everything", async () => {
      const onion = input("Oignon", {
        aisle: "produce",
        synonyms: ["Oignon jaune", "Oignon blanc"],
        pieceGrams: 92.5,
        gramsPer100Ml: 0.001,
      })
      const id = await created(onion)
      expect(await readIngredient(db(), id, "fr")).toEqual({
        ...onion,
        synonyms: ["Oignon blanc", "Oignon jaune"],
        id,
        version: 1,
        recipes: [],
      })
      expect(
        await updateIngredient(db(), id, 1, input("Échalote"))
      ).toMatchObject({ ok: true })
      expect(await readIngredient(db(), id, "fr")).toEqual({
        ...input("Échalote"),
        id,
        version: 2,
        recipes: [],
      })
    })

    it("stores a name once, even repeated", async () => {
      await created(input("Oignon", { synonyms: ["oignons", "Cive", "CIVES"] }))
      expect(await catalog()).toEqual(["Oignon = Cive"])
    })

    it("refuses a name that belongs to another ingredient", async () => {
      await created(input("Oignon", { synonyms: ["Oignon jaune"] }))
      const id = await created(input("Ail"))
      const taken = { ok: false, error: "NAME_TAKEN", owner: "Oignon" }
      expect(await createIngredient(db(), input("OIGNONS"))).toEqual({
        ...taken,
        name: "OIGNONS",
      })
      expect(
        await updateIngredient(
          db(),
          id,
          1,
          input("Ail", { synonyms: ["Oignons jaunes"] })
        )
      ).toEqual({ ...taken, name: "Oignons jaunes" })
      expect(await catalog()).toEqual(["Ail", "Oignon = Oignon jaune"])
    })

    it("refuses to overwrite a newer version, or a deleted one", async () => {
      const id = await created(input("Ail"))
      await setAisle(db(), id, "produce")
      expect(await updateIngredient(db(), id, 1, input("Ail"))).toEqual({
        ok: false,
        error: "CHANGED",
      })
      expect((await read("Ail")).aisle).toBe("produce")
      expect(await updateIngredient(db(), missing, 1, input("Ail"))).toEqual({
        ok: false,
        error: "DELETED",
      })
    })

    it("keeps the recipes when renamed", async () => {
      await createRecipe(db(), using("Soupe", "Oignons"))
      const id = await idOf("oignon")
      await updateIngredient(db(), id, 1, input("Échalote"))
      expect(await catalog()).toEqual(["Échalote = Oignons"])
      expect((await read("échalote")).recipes).toHaveLength(1)
      await expectConsistent()
    })

    it("does not keep the former name of an unused ingredient", async () => {
      const id = await created(input("Ognon"))
      await updateIngredient(db(), id, 1, input("Oignon"))
      expect(await catalog()).toEqual(["Oignon"])
    })

    it("changes the spelling of a name without a synonym", async () => {
      await createRecipe(db(), using("Soupe", "oignons"))
      await updateIngredient(db(), await idOf("oignon"), 1, input("Oignon"))
      expect(await catalog()).toEqual(["Oignon"])
      await expectConsistent()
    })

    it("separates a name that is taken away", async () => {
      await createRecipe(db(), using("Soupe", "Oignon", "Échalotes"))
      await mergeIngredients(db(), await idOf("Oignon"), await idOf("Échalote"))
      const { id, version } = await read("Oignon")
      await updateIngredient(db(), id, version, input("Oignon"))
      expect(await catalog()).toEqual(["Échalotes", "Oignon"])
      await expectConsistent()
    })

    it("deletes only what no recipe uses", async () => {
      const recipeId = await createRecipe(db(), using("Soupe", "Ail"))
      const id = await idOf("Ail")
      await setAisle(db(), id, "produce")
      expect(await deleteIngredient(db(), id)).toEqual({
        ok: false,
        error: "USED",
      })
      await deleteRecipe(db(), storage, recipeId)
      expect(await deleteIngredient(db(), id)).toEqual({ ok: true })
      expect(await deleteIngredient(db(), id)).toEqual({ ok: true })
      expect(await catalog()).toEqual([])
      expect(await db().select().from(ingredientName)).toEqual([])
      expect(await readIngredient(db(), id, "fr")).toBeNull()
    })
  })

  describe("merging", () => {
    it("moves names and recipes, and fills in what is unknown", async () => {
      await createRecipe(db(), using("Soupe", "Oignons jaunes"))
      await createRecipe(db(), using("Tarte", "Oignon", "oignon jaune"))
      const id = await idOf("Oignon")
      const duplicate = await idOf("Oignon jaune")
      await updateIngredient(db(), id, 1, input("Oignon", { pieceGrams: 100 }))
      await updateIngredient(
        db(),
        duplicate,
        1,
        input("Oignons jaunes", {
          aisle: "produce",
          pieceGrams: 80,
          gramsPer100Ml: 50,
          synonyms: ["Oignon paille"],
        })
      )
      expect(await mergeIngredients(db(), id, duplicate)).toEqual({ ok: true })
      expect(await readIngredient(db(), id, "fr")).toMatchObject({
        name: "Oignon",
        synonyms: ["Oignon paille", "Oignons jaunes"],
        aisle: "produce",
        pieceGrams: 100,
        gramsPer100Ml: 50,
        version: 3,
        recipes: [{ title: "Soupe" }, { title: "Tarte" }],
      })
      expect(await readIngredient(db(), duplicate, "fr")).toBeNull()
      await expectConsistent()

      // From now on, the name is recognized.
      await createRecipe(db(), using("Gratin", "OIGNON JAUNE"))
      expect(await catalog()).toHaveLength(1)
    })

    it("refuses what is gone, and changes nothing", async () => {
      const id = await created(input("Ail"))
      const gone = { ok: false, error: "DELETED" }
      expect(await mergeIngredients(db(), id, missing)).toEqual(gone)
      expect(await mergeIngredients(db(), missing, id)).toEqual(gone)
      expect((await read("Ail")).version).toBe(1)
    })

    it("refuses to merge an ingredient with itself", async () => {
      const id = await created(input("Ail"))
      await expect(mergeIngredients(db(), id, id)).rejects.toThrow()
      expect(await catalog()).toEqual(["Ail"])
    })

    it("refuses a form opened before the merge", async () => {
      const id = await created(input("Ail"))
      await mergeIngredients(db(), id, await created(input("Ail rose")))
      expect(await updateIngredient(db(), id, 1, input("Ail"))).toMatchObject({
        error: "CHANGED",
      })
    })
  })

  describe("at the same time", () => {
    it("adds an ingredient once when recipes are saved together", async () => {
      await Promise.all(
        Array.from({ length: 8 }, (_, index) =>
          createRecipe(
            db(),
            index % 2
              ? using(`Soupe ${index}`, "Ail", "Sel")
              : using(`Soupe ${index}`, "Sels", "Ails")
          )
        )
      )
      expect(await catalog()).toHaveLength(2)
      await expectConsistent()
    })

    it("gives each change its own outcome, whatever the order", async () => {
      // Keeps every ingredient in use, so that none is cleaned up on the way.
      await createRecipe(db(), using("Base", "Ail", "Ail rose", "Sel"))
      const soup = await createRecipe(db(), using("Soupe", "Ail", "Thym"))
      const pie = await createRecipe(db(), using("Tarte", "Ail rose"))
      const cumin = await created(input("Cumin"))
      const garlic = await idOf("Ail")
      const pink = await idOf("Ail rose")
      const salt = await idOf("Sel")

      const [merged, reversed, ...others] = await Promise.all([
        mergeIngredients(db(), garlic, pink),
        mergeIngredients(db(), pink, garlic),
        updateRecipe(db(), soup, 1, using("Soupe", "Ail rose", "Laurier")),
        updateIngredient(db(), salt, 1, input("Gros sel")),
        deleteIngredient(db(), cumin),
        deleteIngredient(db(), salt),
        createRecipe(db(), using("Pain", "Ails", "Ails roses", "Sel")),
        deleteRecipe(db(), storage, pie),
        linkUnlinkedLines(db()),
      ])

      // Whichever merge comes first leaves nothing for the other.
      expect([merged, reversed]).toContainEqual({ ok: true })
      expect([merged, reversed]).toContainEqual({
        ok: false,
        error: "DELETED",
      })
      expect(others).toEqual([
        { ok: true, id: soup },
        { ok: true, id: salt },
        { ok: true },
        { ok: false, error: "USED" },
        expect.any(String),
        undefined,
        undefined,
      ])
      expect(await catalog()).toEqual([
        merged.ok ? "Ail = Ail rose" : "Ail rose = Ail",
        "Gros sel = Sel",
        "Laurier",
      ])
      expect((await read("Ail")).recipes.map((r) => r.title)).toEqual([
        "Base",
        "Pain",
        "Soupe",
      ])
      await expectConsistent()
    })
  })

  it("sorts by name, as each language does", async () => {
    for (const name of ["Zeste", "Échalote", "ail", "Eau"]) {
      await created(input(name))
    }
    expect(await catalog()).toEqual(["ail", "Eau", "Échalote", "Zeste"])
  })

  it("accepts the longest names", async () => {
    for (const char of ["œ", "漢", "ﷺ"]) {
      const name = char.repeat(200)
      expect(ingredientInputSchema.safeParse(input(name)).success).toBe(true)
      await createRecipe(db(), using("Longue", name))
    }
    await expectConsistent()
  })
})

describe("ingredientInputSchema", () => {
  it.each([
    input(""),
    input("  "),
    input("a\0b"),
    input("a".repeat(201)),
    input("Ail", { synonyms: [""] }),
    input("Ail", { synonyms: ["a\0"] }),
    input("Ail", { pieceGrams: 0 }),
    input("Ail", { pieceGrams: -1 }),
    input("Ail", { gramsPer100Ml: 100_001 }),
    input("Ail", { gramsPer100Ml: Number.POSITIVE_INFINITY }),
    { ...input("Ail"), aisle: "garage" },
  ])("refuses %j", (value) => {
    expect(ingredientInputSchema.safeParse(value).success).toBe(false)
  })
})
