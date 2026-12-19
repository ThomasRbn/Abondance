import { describe, expect, it } from "vitest"
import {
  draftOf,
  emptyDraft,
  emptyIngredient,
  emptyStep,
  nextKey,
  parseDraft,
  parseQuantity,
  type RecipeDraft,
  sameContent,
} from "./draft"
import { limits, type Recipe, recipeInputSchema } from "./recipes.schema"

const recipe: Recipe = {
  id: "0b6b1a3e-5a53-4a55-9d3c-0d2f6f6c1c11",
  version: 3,
  title: "Soupe de courge",
  servings: 4,
  duration: 45,
  appliance: "Robot cuiseur",
  source: "Carnet de la maison",
  notes: "Moins de sel.",
  favorite: true,
  photoId: null,
  status: "approved",
  toCheck: [],
  pageIds: [],
  ingredients: [
    { name: "Courge", quantity: 1.5, unit: "kg" },
    { name: "Œufs", quantity: 2, unit: null },
    { name: "Sel", quantity: null, unit: "pinch" },
    { name: "Persil", quantity: null, unit: null },
  ],
  steps: [
    {
      text: "Cuire la courge.\nMixer.",
      appliance: "Four",
      temperature: 100,
      speed: "2",
      duration: 330,
      program: "Soupe",
    },
    {
      text: "Servir.",
      appliance: null,
      temperature: null,
      speed: null,
      duration: null,
      program: null,
    },
  ],
}

const draft = (changes: Partial<RecipeDraft> = {}): RecipeDraft => ({
  ...emptyDraft(2),
  title: "Soupe",
  ...changes,
})

function errorsOf(changes: Partial<RecipeDraft>) {
  const result = parseDraft(draft(changes))
  return result.ok ? {} : result.errors
}

describe("parseQuantity", () => {
  it.each([
    ["250", 250],
    [" 3 ", 3],
    ["1,5", 1.5],
    ["1.5", 1.5],
    [",5", 0.5],
    ["1/2", 0.5],
    ["1 / 2", 0.5],
    ["1 1/2", 1.5],
    ["½", 0.5],
    ["1½", 1.5],
    ["2 ¾", 2.75],
    ["1/3", 0.333],
    ["1 500", 1500],
    ["1\u202f500,25", 1500.25],
    ["0.001", 0.001],
    ["100000", 100_000],
  ])("reads %j", (text, expected) => {
    expect(parseQuantity(text)).toBe(expected)
  })

  it.each([
    "",
    " ",
    "0",
    "0,0001",
    "-1",
    "1/0",
    "0/2",
    "100001",
    "1e3",
    "abc",
    "2-3",
    "1 2",
    "1,2,3",
    "1/2/3",
    "½½",
    "Infinity",
    "0x10",
    "9".repeat(400),
  ])("refuses %j", (text) => {
    expect(parseQuantity(text)).toBeNull()
  })
})

describe("draftOf", () => {
  it.each([",", "."])("gives back the same recipe with %j", (separator) => {
    const {
      id: _,
      version: __,
      favorite: ___,
      photoId: ____,
      status: _s,
      toCheck: _c,
      pageIds: _p,
      ...input
    } = recipe
    expect(parseDraft(draftOf(recipe, separator))).toEqual({
      ok: true,
      recipe: input,
    })
  })

  it("splits durations and writes decimals as people do", () => {
    const { steps, ingredients } = draftOf(recipe, ",")
    expect(steps[0]).toMatchObject({ minutes: "5", seconds: "30" })
    expect(steps[1]).toMatchObject({ minutes: "", seconds: "" })
    expect(ingredients[0]?.quantity).toBe("1,5")
  })
})

describe("parseDraft", () => {
  it("accepts a title alone, leaving out empty rows", () => {
    expect(parseDraft(draft({ title: "  Soupe  " }))).toEqual({
      ok: true,
      recipe: {
        title: "Soupe",
        servings: 2,
        duration: null,
        appliance: null,
        source: null,
        notes: null,
        ingredients: [],
        steps: [],
      },
    })
  })

  it("only lets through what the server accepts", () => {
    const result = parseDraft(
      draft({
        title: "x".repeat(limits.title),
        servings: String(limits.servings),
        duration: String(limits.duration),
        ingredients: [
          {
            key: 1,
            name: "y".repeat(limits.ingredientName),
            quantity: String(limits.quantity),
            unit: "g",
          },
        ],
        steps: [
          {
            ...emptyStep(1),
            text: "z".repeat(limits.stepText),
            temperature: String(limits.temperature),
            seconds: String(limits.stepDuration),
          },
        ],
      })
    )
    expect(
      result.ok && recipeInputSchema.safeParse(result.recipe).success
    ).toBe(true)
  })

  it.each(["", "   "])("needs a title, not %j", (title) => {
    expect(errorsOf({ title })).toEqual({ title: "title_missing" })
  })

  it.each(["", "0", "101", "-2", "2,5", "deux"])(
    "refuses %j servings",
    (servings) => {
      expect(errorsOf({ servings })).toEqual({ servings: "servings" })
    }
  )

  it.each(["0", "10081", "1h30", "-5"])("refuses a time of %j", (duration) => {
    expect(errorsOf({ duration })).toEqual({ duration: "duration" })
  })

  it("points at each wrong field of each row", () => {
    expect(
      errorsOf({
        ingredients: [
          { key: 1, name: "Farine", quantity: "beaucoup", unit: "g" },
          { key: 2, name: "Lait", quantity: "", unit: "ml" },
          { key: 3, name: "", quantity: "2", unit: "" },
          { key: 4, name: "Sel", quantity: "", unit: "pinch" },
          emptyIngredient(5),
        ],
        steps: [
          { ...emptyStep(1), speed: "2" },
          { ...emptyStep(2), text: "Cuire", temperature: "501" },
          { ...emptyStep(3), text: "Mixer", minutes: "1,5" },
          { ...emptyStep(4), text: "Attendre", minutes: "1440", seconds: "1" },
          { ...emptyStep(5), text: "Rien", minutes: "0", seconds: "0" },
        ],
      })
    ).toEqual({
      "ingredient-1-quantity": "quantity",
      "ingredient-2-quantity": "quantity_missing",
      "ingredient-3-name": "name_missing",
      "step-1-text": "step_text_missing",
      "step-2-temperature": "temperature",
      "step-3-duration": "step_duration",
      "step-4-duration": "step_duration",
      "step-5-duration": "step_duration",
    })
  })
})

describe("sameContent", () => {
  it("ignores empty rows, but not their order or contents", () => {
    const a = draftOf(recipe, ",")
    const withEmptyRows = {
      ...a,
      ingredients: [emptyIngredient(9), ...a.ingredients],
      steps: [...a.steps, emptyStep(9)],
    }
    expect(sameContent(a, withEmptyRows)).toBe(true)
    expect(
      sameContent(a, { ...a, ingredients: a.ingredients.toReversed() })
    ).toBe(false)
    expect(sameContent(a, { ...a, title: "Autre" })).toBe(false)
  })
})

describe("nextKey", () => {
  it("never reuses a key still in the list", () => {
    expect(nextKey([])).toBe(1)
    expect(nextKey([{ key: 4 }, { key: 2 }])).toBe(5)
  })
})
