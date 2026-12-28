import { eq } from "drizzle-orm"
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest"
import { createDb } from "@/db/client"
import {
  extraHabit,
  extraItem,
  ingredient,
  recipe,
  recipeIngredient,
  shoppingEdit,
  stockItem,
} from "@/db/schema"
import { mergeIngredients, setStaple } from "@/ingredients/ingredients.server"
import { ingredientKey } from "@/ingredients/key"
import { addMeal, readWeek, removeMeal, updateMeal } from "@/meals/meals.server"
import type { StockAnswer } from "@/pantry/names"
import { addStock, changeStock, listStock } from "@/pantry/pantry.server"
import type { RecipeInput } from "@/recipes/recipes.schema"
import { createRecipe, updateRecipe } from "@/recipes/recipes.server"
import { createTemporaryDatabase, testDatabaseUrl } from "@/test/database"
import { migrateDatabase } from "../../scripts/migrate"
import { amountKey } from "./list"
import { type EditInput, editSchema, extraSchema } from "./shopping.schema"
import {
  addExtra,
  answerStock,
  editItem,
  finishShopping,
  readShoppingList,
  readSuggestions,
  removeExtra,
  saveChecks,
  setToBuy,
  undoAnswer,
} from "./shopping.server"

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
    await db.delete(extraItem)
    await db.delete(extraHabit)
    await db.delete(shoppingEdit)
    await db.delete(stockItem)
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

  it("buys a staple only for the meals it was confirmed for", async () => {
    const { db } = connection
    const [onion] = await db
      .select({ id: ingredient.id })
      .from(ingredient)
      .where(eq(ingredient.name, "Oignons"))
    const id = onion?.id ?? ""
    const toCheck = async (from = today) =>
      (await readShoppingList(db, from, "fr")).find(
        ({ ingredientId }) => ingredientId === id
      )?.toCheck
    await plan(soup, today)
    expect(await toCheck()).toBe(false)
    await setStaple(db, id, true)
    expect(await toCheck()).toBe(true)
    await setToBuy(db, id, true, today)
    await setToBuy(db, id, true, today)
    expect(await toCheck()).toBe(false)
    // Another meal changes nothing: some will be bought anyway.
    await plan(pie, "2026-12-20")
    expect(await toCheck()).toBe(false)
    // Once the first is past, the question comes back.
    expect(await toCheck("2026-12-17")).toBe(true)
    await setToBuy(db, id, false, today)
    expect(await toCheck()).toBe(true)
  })

  it("keeps a staple when its duplicate is merged", async () => {
    const { db } = connection
    await plan(pie, null)
    const rows = await db.select().from(ingredient)
    const idOf = (name: string) =>
      rows.find((row) => row.name === name)?.id ?? ""
    await setStaple(db, idOf("Farine"), true)
    await setToBuy(db, idOf("Farine"), true, today)
    await mergeIngredients(db, idOf("Oignons"), idOf("Farine"))
    const items = await readShoppingList(db, today, "fr")
    // Asked again rather than bought by mistake.
    expect(items).toMatchObject([{ staple: true, toCheck: true }])
  })

  it("still lists a line that the catalog does not know", async () => {
    const { db } = connection
    await plan(soup, null)
    await plan(soup, null)
    await db.update(recipeIngredient).set({ ingredientId: null })
    expect(await list()).toEqual([["Oignons", "4 null", "Soupe,Soupe"]])
  })

  const extra = (name: string, quantity: number | null = null) =>
    addExtra(connection.db, { name, quantity, unit: null })
  const items = () => readShoppingList(connection.db, today, "fr")
  const suggestions = async () => readSuggestions(connection.db, await items())

  it("lists what was added by hand, without a meal", async () => {
    await extra("Sacs poubelle")
    await extra("sac poubelle", 2)
    const [item, ...others] = await items()
    expect(others).toEqual([])
    expect(item).toMatchObject({
      name: "Sacs poubelle",
      ingredientId: null,
      aisle: null,
      amounts: [{ quantity: 2, unit: null }],
      vague: true,
      uses: [],
    })
    // Nothing enters the catalog: it is for recipes.
    expect(await connection.db.$count(ingredient)).toBe(2)
    await removeExtra(connection.db, item?.extras[1]?.id ?? "")
    expect(await items()).toMatchObject([
      { amounts: [], extras: [{ name: "Sacs poubelle" }] },
    ])
  })

  const putAway = async (
    name: string,
    quantity: number,
    unit: "g" | null = "g"
  ) => {
    const { db } = connection
    await addStock(db, {
      name,
      amount: { tracking: "exact", quantity, unit },
      location: null,
    })
    const [row] = await db
      .select({ id: stockItem.id })
      .from(stockItem)
      .where(eq(stockItem.quantity, quantity))
    return row?.id ?? ""
  }

  it("deducts what is measured at home, whatever its name", async () => {
    const { db } = connection
    await plan(pie, null, 7)
    expect(await list()).toContainEqual(["Farine", "700 g", "Tarte"])
    const id = await putAway("farines", 300)
    expect(await list()).toContainEqual(["Farine", "400 g", "Tarte"])
    // Opened, nobody knows how much is left.
    await changeStock(db, { id, change: { type: "use", level: "opened" } })
    expect(await list()).toContainEqual(["Farine", "700 g", "Tarte"])
    const other = await putAway("Farine", 250)
    await changeStock(db, { id: other, change: { type: "finish" } })
    expect(await list()).toContainEqual(["Farine", "700 g", "Tarte"])
  })

  it("never counts the same stock for two meals", async () => {
    const { db } = connection
    await putAway("Farine", 300)
    const first = await plan(pie, "2026-12-17")
    expect(await list()).toContainEqual(["Farine", "", "Tarte"])
    await finishShopping(db, today, "fr")
    const second = await plan(pie, null)
    // 200 g are for the first one, even once its shopping is done.
    expect(await list()).toContainEqual(["Farine", "100 g", "Tarte"])
    await removeMeal(db, first)
    expect(await list()).toContainEqual(["Farine", "", "Tarte"])
    await updateMeal(db, { id: second, servings: 4 })
    expect(await list()).toContainEqual(["Farine", "100 g", "Tarte"])
  })

  it("leaves what is at home out of what is still to buy", async () => {
    const { db } = connection
    await putAway("Farine", 300)
    await plan(pie, null)
    // Sent late, by a phone that saw the list before.
    await saveChecks(
      db,
      [{ name: "Farine", checkedFor: '[[[200,"g"]],false]' }],
      today,
      "fr"
    )
    expect(await db.select().from(shoppingEdit)).toEqual([])
    await finishShopping(db, today, "fr")
    expect(await items()).toMatchObject([{ name: "Oignons" }])
  })

  const ask = async (name: string) => {
    const item = (await items()).find((item) => item.name === name)
    return {
      askedFor: item?.askedFor ?? null,
      amounts: item?.amounts,
      answer: item?.answer,
    }
  }
  const answer = async (name: string, answer: StockAnswer, askedFor?: string) =>
    answerStock(
      connection.db,
      { name, answer, askedFor: askedFor ?? (await ask(name)).askedFor ?? "" },
      today,
      "fr"
    )
  const pantry = () => listStock(connection.db, "fr")

  const measure = (name: string, quantity: number, isUncertain = true) =>
    connection.db
      .insert(stockItem)
      .values({
        key: ingredientKey(name),
        name,
        location: "cupboard",
        quantity,
        unit: "g",
        isUncertain,
      })
      .returning({ id: stockItem.id })

  it("counts doubtful stock only once someone confirmed it", async () => {
    const { db } = connection
    await plan(pie, null)
    await measure("Farine", 5000)
    const doubt = await ask("Farine")
    expect(doubt.askedFor).not.toBeNull()
    const taken = async () =>
      (await items()).find(({ name }) => name === "Farine")?.fromStock
    expect(await taken()).toEqual([])

    expect(await answer("Farine", "have")).toBe(true)
    const [found] = await pantry()
    expect(found).toMatchObject({ isUncertain: false })
    const covered = await ask("Farine")
    expect(covered).toMatchObject({ amounts: [], answer: "have" })
    expect(await taken()).toEqual(doubt.amounts)
    // Another meal takes from it too, without a question.
    const other = await plan(pie, null)
    expect(await ask("Farine")).toMatchObject({ amounts: [], askedFor: null })
    await removeMeal(db, other)

    await undoAnswer(db, "Farine")
    expect(await pantry()).toMatchObject([{ isUncertain: true }])
    expect((await ask("Farine")).askedFor).toBe(doubt.askedFor)
  })

  it("leaves in doubt what says less than was found", async () => {
    await plan(pie, null)
    await measure("Farine", 10)
    expect(await answer("Farine", "have")).toBe(true)
    expect(await ask("Farine")).toMatchObject({ amounts: [], answer: "have" })
    expect(await pantry()).toMatchObject([
      { isUncertain: true, amount: { quantity: 10 } },
    ])
  })

  it("empties what was in doubt when there is none", async () => {
    await plan(pie, null)
    await measure("Farine", 5000)
    await measure("Farine", 10, false)
    expect(await answer("Farine", "none")).toBe(true)
    // What was already counted stays.
    expect(await pantry()).toMatchObject([{ amount: { quantity: 10 } }])
    await undoAnswer(connection.db, "Farine")
    expect(await pantry()).toHaveLength(2)
  })

  it("puts what someone has in the pantry, and takes it back", async () => {
    const { db } = connection
    await plan(pie, null)
    expect(await answer("Farine", "have")).toBe(true)
    expect(await ask("Farine")).toMatchObject({ amounts: [], answer: "have" })
    const opened = { tracking: "approximate", level: "opened" }
    expect(await pantry()).toMatchObject([{ name: "Farine", amount: opened }])
    // Another meal needs more: asked again, and nothing is put away twice.
    const other = await plan(pie, null)
    expect((await ask("Farine")).askedFor).not.toBeNull()
    expect(await answer("Farine", "have")).toBe(true)
    expect(await pantry()).toHaveLength(1)
    await removeMeal(db, other)
    expect(await answer("Farine", "have")).toBe(true)

    await undoAnswer(db, "farines")
    expect((await ask("Farine")).askedFor).not.toBeNull()
  })

  it("empties the pantry of what is not there, and undoes it", async () => {
    const { db } = connection
    await plan(pie, null)
    await putAway("Farine", 50)
    await addStock(db, {
      name: "farine",
      amount: { tracking: "approximate", level: "full" },
      location: null,
    })
    expect(await answer("Farine", "none")).toBe(true)
    // What was measured is still deducted.
    expect(await ask("Farine")).toEqual({
      askedFor: null,
      amounts: [{ quantity: 150, unit: "g" }],
      answer: "none",
    })
    expect(await pantry()).toHaveLength(1)
    await undoAnswer(db, "Farine")
    expect(await pantry()).toHaveLength(2)
    expect((await ask("Farine")).askedFor).not.toBeNull()
    // Nothing left to undo.
    await undoAnswer(db, "Farine")
    expect(await pantry()).toHaveLength(2)
  })

  it("keeps an entry changed since, when its answer is undone", async () => {
    const { db } = connection
    await plan(pie, null)
    await answer("Farine", "have")
    const [entry] = await pantry()
    await changeStock(db, {
      id: entry?.id ?? "",
      change: { type: "use", level: "almost_empty" },
    })
    await undoAnswer(db, "Farine")
    expect(await pantry()).toHaveLength(1)
  })

  it("refuses an answer to another question", async () => {
    await plan(pie, null)
    const { askedFor } = await ask("Farine")
    await plan(pie, null)
    expect(await answer("Farine", "have", askedFor ?? "")).toBe(false)
    expect(await answer("Inconnu", "have", askedFor ?? "")).toBe(false)
    expect(await pantry()).toEqual([])
  })

  it("keeps one answer when two people give it at once", async () => {
    await plan(pie, null)
    const { askedFor } = await ask("Farine")
    const results = await Promise.all(
      Array.from({ length: 6 }, () => answer("Farine", "have", askedFor ?? ""))
    )
    expect(results.filter(Boolean)).toHaveLength(1)
    expect(await pantry()).toHaveLength(1)
  })

  it("asks again for the next shopping", async () => {
    await plan(pie, null)
    await answer("Farine", "have")
    await finishShopping(connection.db, today, "fr")
    expect(await items()).toMatchObject([{ name: "Oignons" }])
    await plan(pie, null)
    expect((await ask("Farine")).askedFor).not.toBeNull()
  })

  it("files an addition like the ingredient that has its name", async () => {
    const { db } = connection
    await plan(soup, null)
    await extra("OIGNON", 3)
    await db.update(ingredient).set({ aisle: "produce", staple: true })
    expect(await items()).toMatchObject([
      {
        name: "Oignons",
        aisle: "produce",
        toCheck: false,
        amounts: [{ quantity: 5 }],
        uses: [{ title: "Soupe" }],
        extras: [{ name: "OIGNON" }],
      },
    ])
    // The addition stays when the ingredient goes.
    await db.delete(recipe)
    await db.delete(ingredient)
    expect(await items()).toMatchObject([{ name: "OIGNON" }])
  })

  it("suggests what is often added, unless it is on the list", async () => {
    const { db } = connection
    const clear = () => db.delete(extraItem)
    for (const name of ["Café", "Café", "Lait", "café", "lait", "Savon"]) {
      await extra(name)
    }
    expect(await suggestions()).toEqual([])
    await clear()
    expect(await suggestions()).toEqual(["café", "lait"])
    // Put back after a mistake: not a habit.
    await addExtra(db, {
      name: "Savon",
      quantity: null,
      unit: null,
      isAgain: true,
    })
    await clear()
    expect(await suggestions()).toEqual(["café", "lait"])
    await extra("lait")
    expect(await suggestions()).toEqual(["café"])
  })

  it("suggests two names of one ingredient once, and six at most", async () => {
    const { db } = connection
    for (const name of ["Oignon", "Oignon", "Farine", "Farine"]) {
      await extra(name)
    }
    const rows = await db.select().from(ingredient)
    const idOf = (name: string) =>
      rows.find((row) => row.name === name)?.id ?? ""
    await mergeIngredients(db, idOf("Oignons"), idOf("Farine"))
    await db.delete(extraItem)
    expect(await suggestions()).toHaveLength(1)
    for (let index = 0; index < 8; index++) {
      await extra(`Article n° ${index}`)
      await extra(`Article n° ${index}`)
    }
    await db.delete(extraItem)
    expect(await suggestions()).toHaveLength(6)
  })

  it("counts every addition made at the same time", async () => {
    await Promise.all(Array.from({ length: 8 }, () => extra("Café", 1)))
    expect(await items()).toMatchObject([{ amounts: [{ quantity: 8 }] }])
    expect(await connection.db.select().from(extraHabit)).toMatchObject([
      { name: "Café", times: 8 },
    ])
  })

  const edit = (name: string, change: EditInput["change"]) =>
    editItem(connection.db, { name, change })
  const check = async (name: string) => {
    const item = (await items()).find((item) => item.name === name)
    if (!item) throw new Error(`${name} is not on the list`)
    await edit(name, { type: "check", checkedFor: amountKey(item) })
  }
  const finish = (day = today) => finishShopping(connection.db, day, "fr")

  it("keeps each change when the plan changes", async () => {
    await plan(pie, null)
    await edit("Oignons", {
      type: "correct",
      amount: { quantity: 2, unit: "kg" },
    })
    await edit("Farine", { type: "remove" })
    await plan(soup, null)
    expect(await items()).toMatchObject([
      { name: "Farine", isRemoved: true },
      {
        name: "Oignons",
        amounts: [{ quantity: 2, unit: "kg" }],
        calculated: { amounts: [{ quantity: 3, unit: null }] },
      },
    ])
    await edit("Farine", { type: "restore" })
    await edit("Oignons", { type: "correct", amount: null })
    expect(await items()).toMatchObject([
      { name: "Farine", isRemoved: false },
      { amounts: [{ quantity: 3, unit: null }], calculated: null },
    ])
  })

  it("checks an item off until more of it is needed", async () => {
    await plan(soup, null)
    await check("Oignons")
    expect(await items()).toMatchObject([{ isChecked: true }])
    const more = await plan(pie, null)
    expect(await items()).toMatchObject([
      { name: "Farine" },
      { name: "Oignons", isChecked: false },
    ])
    await removeMeal(connection.db, more)
    expect(await items()).toMatchObject([{ isChecked: true }])
    await edit("Oignons", { type: "uncheck" })
    expect(await items()).toMatchObject([{ isChecked: false }])
  })

  it("follows an ingredient that is merged", async () => {
    const { db } = connection
    await plan(pie, null)
    await edit("Oignons", {
      type: "correct",
      amount: { quantity: 4, unit: null },
    })
    const rows = await db.select().from(ingredient)
    const idOf = (name: string) =>
      rows.find((row) => row.name === name)?.id ?? ""
    await mergeIngredients(db, idOf("Oignons"), idOf("Farine"))
    expect(await items()).toMatchObject([{ amounts: [{ quantity: 4 }] }])
    // Changed again under its new name, nothing of the old one comes back.
    await edit("Farine", { type: "remove" })
    expect(await items()).toMatchObject([
      { amounts: [{ quantity: 4 }], isRemoved: true },
    ])
  })

  it("lists again what is added by hand after it was removed", async () => {
    await plan(soup, null)
    await edit("Oignons", { type: "remove" })
    await extra("oignon", 1)
    expect(await items()).toMatchObject([
      { name: "Oignons", isRemoved: false, amounts: [{ quantity: 3 }] },
    ])
  })

  it("ends the shopping, and keeps what was not bought", async () => {
    const { db } = connection
    await plan(soup, "2026-12-15")
    await plan(pie, today)
    await plan(pie, null)
    await extra("Sacs poubelle")
    await extra("Café", 2)
    await check("Farine")
    await check("Café")
    await finish()
    expect(await items()).toMatchObject([
      {
        name: "Oignons",
        amounts: [{ quantity: 2, unit: null }],
        uses: [],
        extras: [{ isLeftover: true }],
      },
      { name: "Sacs poubelle", amounts: [], vague: true },
    ])
    expect(await db.$count(shoppingEdit)).toBe(0)
    // Yesterday's meal was not on the list.
    const { meals } = await readWeek(db, today, "fr")
    expect(meals.map(({ date, isShopped }) => [date, isShopped])).toEqual([
      ["2026-12-15", false],
      [today, true],
      [null, true],
    ])

    // What comes next adds up with what was left.
    await plan(soup, null)
    expect(await list()).toEqual([
      ["Oignons", "4 null", "Soupe"],
      ["Sacs poubelle", "", ""],
    ])
  })

  it("does not buy an unanswered staple later", async () => {
    const { db } = connection
    await plan(soup, null)
    await db.update(ingredient).set({ staple: true })
    expect(await items()).toMatchObject([{ toCheck: true }])
    await finish()
    expect(await items()).toEqual([])
    await finish()
    expect(await items()).toEqual([])
  })

  it("shops again for a meal whose recipe is replaced", async () => {
    const { db } = connection
    const id = await plan(soup, null)
    await check("Oignons")
    await finish()
    await updateMeal(db, { id, servings: 8 })
    expect(await items()).toEqual([])
    await updateMeal(db, { id, recipeId: pie })
    expect(await items()).toHaveLength(2)
    // Removed by mistake, then put back: still done.
    await removeMeal(db, id)
    await addMeal(db, { recipeId: pie, date: null, isShopped: true })
    expect(await items()).toEqual([])
  })

  it("takes what a device checked off without a network", async () => {
    await plan(pie, null)
    await extra("Café", 2)
    await check("Café")
    const checked = (await items()).map((item) => ({
      name: item.name,
      checkedFor: item.name === "Café" ? null : amountKey(item),
    }))
    const save = () => saveChecks(connection.db, checked, today, "fr")
    const states = async () =>
      (await items()).map(({ name, isChecked }) => [name, isChecked])
    // Sent twice when the answer was lost.
    for (const _ of [1, 2]) {
      await save()
      expect(await states()).toEqual([
        ["Café", false],
        ["Farine", true],
        ["Oignons", true],
      ])
    }
  })

  it("applies late checks to what is left, not to the next shopping", async () => {
    await plan(pie, null)
    await extra("Café", 2)
    const before = await items()
    await check("Café")
    // Someone else finished before this device was back online.
    await finish()
    await saveChecks(
      connection.db,
      before.map((item) => ({
        name: item.name,
        checkedFor: amountKey(item),
      })),
      today,
      "fr"
    )
    expect(await items()).toMatchObject([
      { name: "Farine", isChecked: true },
      { name: "Oignons", isChecked: true },
    ])
    expect(await connection.db.$count(shoppingEdit)).toBe(2)
  })

  it("does not check off more than was seen in the store", async () => {
    await plan(soup, null)
    const [onions] = await items()
    if (!onions) throw new Error("Nothing to buy")
    await plan(pie, null)
    const checks = [{ name: "Oignons", checkedFor: amountKey(onions) }]
    await saveChecks(connection.db, checks, today, "fr")
    expect(await items()).toMatchObject([
      { name: "Farine" },
      { name: "Oignons", isChecked: false },
    ])
  })

  it("loses nothing that is added while shopping is being done", async () => {
    for (let round = 0; round < 5; round++) {
      await connection.db.delete(extraItem)
      await extra("Café", 1)
      await check("Café")
      await Promise.all([finish(), extra("Savon", 1), finish()])
      expect(
        (await items()).map(({ name, amounts }) => [name, amounts])
      ).toEqual([["Savon", [{ quantity: 1, unit: null }]]])
    }
  })
})

describe("extraSchema", () => {
  const extra = { name: " Lait ", quantity: 1, unit: "l" }
  it("takes what the form sends", () => {
    expect(extraSchema.parse(extra)).toEqual({ ...extra, name: "Lait" })
    for (const unit of [null, "pinch"]) {
      const result = extraSchema.safeParse({ ...extra, quantity: null, unit })
      expect(result.success).toBe(true)
    }
  })
  it.each([
    { name: "  " },
    { name: "a".repeat(201) },
    { name: "a\0" },
    { quantity: 0 },
    { quantity: -1 },
    { quantity: 100_001 },
    { quantity: null },
    { unit: "bag" },
  ])("refuses %j", (changes) => {
    expect(extraSchema.safeParse({ ...extra, ...changes }).success).toBe(false)
  })
})

describe("editSchema", () => {
  const isValid = (change: object) =>
    editSchema.safeParse({ name: "Lait", change }).success
  it("takes what the list sends", () => {
    for (const change of [
      { type: "remove" },
      { type: "restore" },
      { type: "correct", amount: { quantity: 1, unit: "l" } },
      { type: "correct", amount: { quantity: 1, unit: null } },
      { type: "correct", amount: null },
      { type: "check", checkedFor: "[]" },
      { type: "uncheck" },
    ]) {
      expect(isValid(change)).toBe(true)
    }
  })
  it.each([
    { type: "delete" },
    { type: "correct" },
    { type: "correct", amount: { quantity: 0, unit: "l" } },
    { type: "correct", amount: { quantity: null, unit: null } },
    { type: "correct", amount: { quantity: 100_001, unit: null } },
    { type: "correct", amount: { quantity: 1, unit: "bag" } },
    { type: "check" },
    { type: "check", checkedFor: "a".repeat(1001) },
    { type: "check", checkedFor: "a\0" },
  ])("refuses %j", (change) => {
    expect(isValid(change)).toBe(false)
  })
})
