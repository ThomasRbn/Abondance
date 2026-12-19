import { describe, expect, it } from "vitest"
import { applyAll, applyDifference, compareDrafts } from "./compare"
import {
  emptyDraft,
  emptyIngredient,
  emptyStep,
  type RecipeDraft,
  type StepDraft,
  sameContent,
} from "./draft"

const untitled = "Recette sans titre"

/** "250 g farine": a quantity, a unit and a name, each but the name optional. */
function draft(
  ingredients: string[],
  steps: (string | Partial<StepDraft>)[] = [],
  fields: Partial<RecipeDraft> = {}
): RecipeDraft {
  return {
    ...emptyDraft(4),
    title: "Salade",
    ...fields,
    ingredients: ingredients.map((text, index) => {
      const [, quantity = "", unit = "", name = ""] =
        /^([\d/,]*) ?(g|tbsp|cl|)\b ?(.*)$/.exec(text) ?? []
      return {
        key: index + 1,
        quantity,
        unit: unit === "g" || unit === "tbsp" || unit === "cl" ? unit : "",
        name,
      }
    }),
    steps: steps.map((step, index) => ({
      ...emptyStep(index + 1),
      ...(typeof step === "string" ? { text: step } : step),
    })),
  }
}
const compare = (current: RecipeDraft, reading: RecipeDraft) =>
  compareDrafts(current, reading, untitled)
const rows = (current: RecipeDraft, reading: RecipeDraft) =>
  compare(current, reading).map((item) =>
    item.kind === "field"
      ? item.after
      : item.kind === "ingredient"
        ? [item.before?.name ?? null, item.after?.name ?? null]
        : [item.before?.text ?? null, item.after?.text ?? null]
  )
const names = ({ ingredients }: RecipeDraft) =>
  ingredients.map(({ name }) => name)

describe("compareDrafts", () => {
  it("finds nothing in the same recipe, however it is written", () => {
    const current = draft(
      ["1/2 g Oignons", "farine"],
      [{ text: "Cuire  10 min. ", minutes: "1", seconds: "30" }]
    )
    current.ingredients.push(emptyIngredient(9))
    current.steps.push(emptyStep(9))
    expect(
      compare(
        current,
        draft(
          ["0,5 g oignon", "farine"],
          [{ text: "Cuire 10 min.", seconds: "90" }]
        )
      )
    ).toEqual([])
  })

  it("compares the fields, but never proposes to erase one", () => {
    const current = draft([], [], {
      title: "Salade",
      servings: "4",
      duration: "35",
      appliance: "Four",
      source: "Mamie",
      notes: "Sans sel",
    })
    const blank = { duration: "", appliance: "", source: "", notes: "" }
    expect(compare(current, draft([], [], blank))).toEqual([])
    expect(
      rows(
        current,
        draft([], [], { ...blank, title: "Soupe", servings: "6", notes: "Riz" })
      )
    ).toEqual(["Soupe", "6", "Riz"])
    // Not a title.
    expect(
      compare(current, draft([], [], { title: untitled, ...blank }))
    ).toEqual([])
  })

  it("pairs a name that was misread with the one in its place", () => {
    const current = draft(["250 g farine", "3 persil", "2 tbsp huile"])
    expect(
      rows(current, draft(["250 g farine", "3 basilic", "2 cl huile"]))
    ).toEqual([
      ["persil", "basilic"],
      ["huile", "huile"],
    ])
  })

  it("tells what is added and what is missing", () => {
    expect(
      rows(draft(["farine", "sel"]), draft(["farine", "lait", "oeufs"]))
    ).toEqual([
      ["sel", "lait"],
      [null, "oeufs"],
    ])
    expect(rows(draft(["farine", "sel"]), draft(["farine"]))).toEqual([
      ["sel", null],
    ])
    expect(rows(draft([]), draft(["farine"], ["Mélanger."]))).toEqual([
      [null, "farine"],
      [null, "Mélanger."],
    ])
  })

  it("compares ingredients with the same name one by one", () => {
    const current = draft(["100 g sucre", "20 g sucre"])
    expect(rows(current, draft(["100 g sucre", "20 g sucre"]))).toEqual([])
    expect(rows(current, draft(["100 g sucre"]))).toEqual([["sucre", null]])
  })

  it("compares the settings of the steps", () => {
    const step = { text: "Cuire.", temperature: "100", speed: "1" }
    expect(rows(draft([], [step]), draft([], [step]))).toEqual([])
    for (const change of [
      { temperature: "180" },
      { speed: "2" },
      { minutes: "5" },
      { program: "Vapeur" },
      { appliance: "Four" },
    ]) {
      expect(
        rows(draft([], [step]), draft([], [{ ...step, ...change }]))
      ).toEqual([["Cuire.", "Cuire."]])
    }
  })

  it("accepts what is typed and not valid yet", () => {
    const current = draft(["farine"], [{ text: "Cuire.", minutes: "abc" }])
    for (const row of current.ingredients) row.quantity = "??"
    const reading = draft(["250 g farine"], [{ text: "Cuire.", minutes: "5" }])
    expect(compare(current, reading)).toHaveLength(2)
    expect(compare(applyAll(current, reading, untitled), reading)).toEqual([])
  })
})

describe("applyDifference", () => {
  it("changes nothing else, and keeps the spelling that was chosen", () => {
    const current = draft(["3 Oignons", "sel"], ["Couper."], { notes: "Bon" })
    const [first] = compare(current, draft(["2 oignon", "poivre"], ["Cuire."]))
    if (!first) throw new Error("no difference")
    expect(applyDifference(current, first)).toEqual({
      ...current,
      ingredients: [
        { key: 1, quantity: "2", unit: "", name: "Oignons" },
        current.ingredients[1],
      ],
    })
  })

  it("puts a new row where the page has it, whichever is taken first", () => {
    const current = draft(["farine", "sel"])
    const reading = draft(["lait", "farine", "oeufs", "beurre", "sel"])
    const all = compare(current, reading)
    expect(all).toHaveLength(3)
    for (const order of [
      [0, 0, 0],
      [2, 1, 0],
      [1, 0, 0],
    ]) {
      let next = current
      for (const index of order) {
        const difference = compare(next, reading)[index]
        if (difference) next = applyDifference(next, difference)
      }
      expect(names(next)).toEqual(names(reading))
      const keys = next.ingredients.map(({ key }) => key)
      expect(new Set(keys).size).toBe(keys.length)
    }
  })

  it("removes a row the new reading does not have", () => {
    const current = draft(["farine", "sel", "lait"])
    const [missing] = compare(current, draft(["farine", "lait"]))
    if (!missing) throw new Error("no difference")
    expect(names(applyDifference(current, missing))).toEqual(["farine", "lait"])
  })
})

describe("applyAll", () => {
  it("ends with the content of the reading", () => {
    const current = draft(
      ["100 g sucre", "sel", "20 g sucre", "eau"],
      ["Mélanger.", "Cuire.", "Servir."]
    )
    const reading = draft(
      ["20 g sucre", "lait", "30 g sucre", "eau", "poivre"],
      ["Mélanger.", { text: "Cuire.", minutes: "5" }, "Attendre.", "Servir."],
      { title: "Gâteau", servings: "6" }
    )
    const result = applyAll(current, reading, untitled)
    expect(sameContent(result, reading)).toBe(true)
    expect(applyAll(result, reading, untitled)).toEqual(result)
  })
})
