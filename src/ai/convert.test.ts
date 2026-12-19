import { describe, expect, it } from "vitest"
import { sampleRecipe } from "@/test/ai"
import { convertRecipe } from "./convert"

function convert(
  quantity: string | null,
  unit: string | null,
  handwritten: string | null = null
) {
  const { ingredients, unreadable } = convertRecipe({
    ...sampleRecipe,
    ingredients: [{ name: "Curry", quantity, unit, handwritten }],
    unreadable: ["Step 2"],
  })
  expect(unreadable[0]).toBe("Step 2")
  const { name, ...amount } = ingredients[0] ?? {}
  expect(name).toBe("Curry")
  return { ...amount, toCheck: unreadable.slice(1) }
}
const amount = (
  quantity: number | null,
  unit: string | null,
  otherUnit: string | null = null,
  toCheck: string[] = []
) => ({ quantity, unit, otherUnit, toCheck })

describe("convertRecipe", () => {
  it.each([
    ["500", "g", 500, "g"],
    ["1,5", "kg", 1.5, "kg"],
    ["1 500", "gr.", 1500, "g"],
    ["2½", "cs", 2.5, "tbsp"],
    ["1/2", "cc", 0.5, "tsp"],
    ["2", "c. à s.", 2, "tbsp"],
    ["2", "càs", 2, "tbsp"],
    ["1", "càc", 1, "tsp"],
    ["3", "cuillères à soupe", 3, "tbsp"],
    ["1", "Cuillère à café", 1, "tsp"],
    ["2", "tablespoons", 2, "tbsp"],
    ["1", "pièce(s)", 1, "piece"],
    ["2", "pincées", 2, "pinch"],
    ["2", "dl", 20, "cl"],
    ["1,005", "dl", 10.05, "cl"],
    ["1", "L", 1, "l"],
    ["3", null, 3, null],
    // Both in the same field.
    ["250 ml", null, 250, "ml"],
  ])("reads %j %j", (quantity, unit, number, converted) => {
    expect(convert(quantity, unit)).toEqual(amount(number, converted))
  })

  it.each([
    ["⅔", "sachet(s)", 0.667, "sachet"],
    ["1", "pot", 1, "pot"],
    ["2", "gousses", 2, "gousses"],
    ["1", "constructor", 1, "constructor"],
  ])(
    "keeps the measure it has no unit for: %j %j",
    (quantity, unit, number, other) => {
      expect(convert(quantity, unit)).toEqual(amount(number, null, other))
    }
  )

  it("accepts what has no number", () => {
    expect(convert(null, null)).toEqual(amount(null, null))
    expect(convert(null, "selon votre goût")).toEqual(amount(null, null))
    expect(convert(null, "pincée")).toEqual(amount(null, "pinch"))
  })

  it.each([
    ["2-3", "cs", "Curry (2-3 cs)"],
    ["2 à 3", null, "Curry (2 à 3)"],
    ["0", "g", "Curry (0 g)"],
    ["1/0", "g", "Curry (1/0 g)"],
  ])("guesses nothing from %j %j", (quantity, unit, toCheck) => {
    expect(convert(quantity, unit)).toEqual(amount(null, null, null, [toCheck]))
  })

  it("prefers what the cook wrote by hand", () => {
    expect(convert("1", "sachet(s)", "300g")).toEqual(amount(300, "g"))
    expect(convert("200", "g", "150")).toEqual(amount(150, "g"))
    expect(convert("2", "pièce(s)", "2 pots")).toEqual(amount(2, null, "pots"))
    expect(convert(null, null, "120 mL")).toEqual(amount(120, "ml"))
    expect(convert("5", "g", "curry 60 g")).toEqual(amount(60, "g"))
    expect(convert("5", "g", " ")).toEqual(amount(5, "g"))
  })

  it("leaves out linking words and step numbers", () => {
    const [ingredient] = sampleRecipe.ingredients
    const [step] = sampleRecipe.steps
    if (!ingredient || !step) throw new Error("empty sample")
    const { ingredients, steps } = convertRecipe({
      ...sampleRecipe,
      ingredients: [
        "de farine",
        "d’huile",
        "dés de jambon",
        "Demi-sel",
        "Sachet de levure",
        "sachet cuisson",
      ].map((name) => ({ ...ingredient, unit: "sachet(s)", name })),
      steps: ["1. Cuire.", "3 œufs à battre.", "2. Servir."].map((text) => ({
        ...step,
        text,
      })),
    })
    expect(ingredients.map(({ name }) => name)).toEqual([
      "farine",
      "huile",
      "dés de jambon",
      "Demi-sel",
      "levure",
      "sachet cuisson",
    ])
    expect(steps.map(({ text }) => text)).toEqual([
      "Cuire.",
      "3 œufs à battre.",
      "2. Servir.",
    ])
  })

  it("converts the minutes of the steps to seconds", () => {
    const [step] = sampleRecipe.steps
    if (!step) throw new Error("empty sample")
    const { steps } = convertRecipe({
      ...sampleRecipe,
      steps: [25, 0.5, 0, null].map((duration) => ({ ...step, duration })),
    })
    expect(steps.map(({ duration }) => duration)).toEqual([
      1500,
      30,
      null,
      null,
    ])
  })

  it("keeps the printed quantity when the note is not one, and says so", () => {
    expect(convert("5", "g", "un peu plus")).toEqual(
      amount(5, "g", null, ["Curry (un peu plus)"])
    )
  })
})
