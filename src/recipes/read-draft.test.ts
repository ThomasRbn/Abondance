import { beforeEach, describe, expect, it } from "vitest"
import { convertRecipe, type ReadRecipe } from "@/ai/convert"
import { overwriteGetLocale } from "@/paraglide/runtime"
import { sampleRecipe } from "@/test/ai"
import { emptyDraft, parseDraft } from "./draft"
import { draftOfRead } from "./read-draft"

beforeEach(() => overwriteGetLocale(() => "en"))

const sample = convertRecipe(sampleRecipe)
const [ingredient] = sample.ingredients
const [step] = sample.steps
if (!ingredient || !step) throw new Error("empty sample")
const draftOf = (changes: Partial<ReadRecipe>) =>
  draftOfRead({ ...sample, ...changes }, 4, ",")

describe("draftOfRead", () => {
  it("gives a draft that can be saved as it is", () => {
    const { draft, toCheck } = draftOf({})
    expect(toCheck).toEqual([])
    const { ingredients, unreadable: _, ...rest } = sample
    expect(parseDraft(draft)).toEqual({
      ok: true,
      recipe: {
        ...rest,
        source: null,
        notes: null,
        ingredients: ingredients.map(({ otherUnit: _, ...item }) => item),
      },
    })
  })

  it("writes decimals like the household", () => {
    const { draft } = draftOf({
      ingredients: [{ ...ingredient, quantity: 0.667 }],
    })
    expect(draft.ingredients[0]?.quantity).toBe("0,667")
  })

  it("keeps a measure the form does not have, in the notes and the list", () => {
    const { draft, toCheck } = draftOf({
      ingredients: [
        { name: "Curry", quantity: 0.5, unit: null, otherUnit: "sachet" },
      ],
      unreadable: ["Step 2"],
    })
    expect(draft.notes).toBe("Curry: 0,5 sachet")
    expect(toCheck).toEqual(["Curry: 0,5 sachet", "Step 2"])
    expect(draft.ingredients[0]).toMatchObject({ name: "Curry", unit: "" })
  })

  it("is the empty form when nothing was read", () => {
    const { draft } = draftOf({
      title: null,
      servings: null,
      duration: null,
      ingredients: [{ ...ingredient, name: " " }],
      steps: [{ ...step, text: "" }],
    })
    expect(draft).toEqual(emptyDraft(4))
  })

  it("leaves out what the form would refuse", () => {
    const { draft, toCheck } = draftOf({
      title: `\0${"t".repeat(5000)}`,
      servings: -3,
      duration: 1e12,
      ingredients: Array.from({ length: 1000 }, () => ({
        ...ingredient,
        name: "n".repeat(5000),
      })),
      steps: [
        { ...step, temperature: 1e9, duration: -5, text: "x".repeat(99_999) },
        { ...step, temperature: 180.4, duration: 90, speed: "9".repeat(99) },
      ],
      unreadable: Array.from({ length: 1000 }, () => "u".repeat(1000)),
    })
    const result = parseDraft(draft)
    expect(result.ok && result.recipe).toMatchObject({
      servings: 4,
      duration: null,
      steps: [
        { temperature: null, duration: null },
        { temperature: 180, duration: 90 },
      ],
    })
    expect(draft.ingredients).toHaveLength(200)
    expect(toCheck.join("").length).toBeLessThanOrEqual(15_000)
  })
})
