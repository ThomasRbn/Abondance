import { beforeEach, describe, expect, it } from "vitest"
import { convertRecipe, type ReadRecipe } from "@/ai/convert"
import { overwriteGetLocale } from "@/paraglide/runtime"
import { sampleRecipe } from "@/test/ai"
import { isEmptyReading, recipeOfRead } from "./read-recipe"
import { recipeInputSchema } from "./recipes.schema"

// The language given counts, not that of the process.
beforeEach(() => overwriteGetLocale(() => "fr"))

const sample = convertRecipe(sampleRecipe)
const [ingredient] = sample.ingredients
const [step] = sample.steps
if (!ingredient || !step) throw new Error("empty sample")
const from = (changes: Partial<ReadRecipe>) =>
  recipeOfRead(
    { ...sample, ...changes },
    4,
    (value) => String(value).replace(".", ","),
    "en"
  )

describe("recipeOfRead", () => {
  it("keeps what was read", () => {
    const { recipe, toCheck } = from({})
    expect(toCheck).toEqual([])
    const { ingredients, unreadable: _, ...rest } = sample
    expect(recipe).toEqual({
      ...rest,
      source: null,
      notes: null,
      ingredients: ingredients.map(({ otherUnit: _, ...item }) => item),
    })
  })

  it("keeps a measure that recipes do not have, in the notes and the list", () => {
    const { recipe, toCheck } = from({
      ingredients: [
        { name: "Curry", quantity: 0.5, unit: null, otherUnit: "sachet" },
      ],
      unreadable: ["Step 2"],
    })
    expect(recipe.notes).toBe("Curry: 0,5 sachet")
    expect(toCheck).toEqual(["Curry: 0,5 sachet", "Step 2"])
    expect(recipe.ingredients).toEqual([
      { name: "Curry", quantity: 0.5, unit: null },
    ])
  })

  it("says when there is no title", () => {
    const { recipe, toCheck } = from({ title: " " })
    expect(recipe.title).toBe("Untitled recipe")
    expect(toCheck).toEqual(["The title was not found."])
  })

  it("lists the quantities that a recipe would refuse", () => {
    const { recipe, toCheck } = from({
      ingredients: [
        { name: "Flour", quantity: 1e9, unit: "g", otherUnit: null },
        { name: "Salt", quantity: -1, unit: null, otherUnit: null },
      ],
    })
    expect(recipe.ingredients).toEqual([
      { name: "Flour", quantity: null, unit: null },
      { name: "Salt", quantity: null, unit: null },
    ])
    expect(toCheck).toEqual(["Flour: 1000000000 g", "Salt: -1"])
  })

  it("can always be saved", () => {
    const { recipe, toCheck } = from({
      title: `\0${"t".repeat(5000)}`,
      servings: -3,
      duration: 1e12,
      ingredients: Array.from({ length: 1000 }, () => ({
        ...ingredient,
        otherUnit: "x".repeat(5000),
        name: ` ${"n".repeat(5000)}`,
      })),
      steps: [
        { ...step, temperature: 1e9, duration: -5, text: "x".repeat(99_999) },
        { ...step, temperature: 180.4, duration: 90, speed: "9".repeat(99) },
        { ...step, text: " \0 " },
      ],
      unreadable: Array.from({ length: 1000 }, () => "u".repeat(1000)),
    })
    expect(recipeInputSchema.parse(recipe)).toEqual(recipe)
    expect(recipe).toMatchObject({
      servings: 4,
      duration: null,
      steps: [
        { temperature: null, duration: null },
        { temperature: 180, duration: 90 },
      ],
    })
    expect(recipe.ingredients).toHaveLength(200)
    expect(toCheck.join("").length).toBeLessThanOrEqual(15_000)
  })
})

describe("isEmptyReading", () => {
  it("is for pages without a recipe", () => {
    const empty = { ...sample, title: " ", ingredients: [], steps: [] }
    expect(isEmptyReading(empty)).toBe(true)
    expect(isEmptyReading({ ...empty, title: "Flan" })).toBe(false)
    expect(isEmptyReading({ ...empty, steps: [step] })).toBe(false)
  })
})
