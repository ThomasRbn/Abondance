import { describe, expect, it } from "vitest"
import { emptyDraft, emptyIngredient, emptyStep } from "./draft"
import { findSuspicious } from "./suspicious"
import type { Unit } from "./units"

const untitled = "Untitled recipe"
const draftWith = (
  name: string,
  quantity: string,
  unit: Unit | "" = "",
  servings = "4"
) => ({
  ...emptyDraft(4),
  title: "Soup",
  servings,
  ingredients: [{ ...emptyIngredient(1), name, quantity, unit }],
})
const check = (
  draft: ReturnType<typeof draftWith>,
  toCheck: string[] = [],
  before = draft
) => findSuspicious(draft, { draft: before, toCheck, untitled })

describe("findSuspicious", () => {
  it.each<[string, string, Unit | ""]>([
    ["salt", "5", "kg"],
    ["Gros sel", "5", "kg"],
    ["Fleur de sel", "0,5", "l"],
    ["Black pepper", "100", "g"],
    ["Levure chimique", "500", "g"],
    ["Curry", "5", "tbsp"],
    ["Farine", "5", "kg"],
    ["Lait", "10", "l"],
    ["Huile", "21", "tbsp"],
    ["Sel", "11", "pinch"],
    // The unit was lost.
    ["Farine", "250", ""],
    ["Œufs", "41", "piece"],
  ])("flags %s: %s %s for four", (name, quantity, unit) => {
    expect(check(draftWith(name, quantity, unit))).toEqual({
      "ingredient-1-quantity": { reason: "unusual" },
    })
  })

  it.each<[string, string, Unit | ""]>([
    ["Sel", "10", "g"],
    ["Sel", "", ""],
    ["Sel et poivre", "", ""],
    ["Persil", "", "pinch"],
    ["Beurre demi-sel", "250", "g"],
    ["Poivrons", "600", "g"],
    ["Levure fraîche", "42", "g"],
    ["Bouillon", "2", "l"],
    ["Pommes de terre", "1,5", "kg"],
    ["Œufs", "1/2", ""],
    ["Olives", "40", "piece"],
    // An error, which the form shows itself.
    ["Farine", "abc", "g"],
    ["", "", ""],
  ])("accepts %s: %s %s for four", (name, quantity, unit) => {
    expect(check(draftWith(name, quantity, unit))).toEqual({})
  })

  it("counts the servings", () => {
    expect(check(draftWith("Farine", "3", "kg"))).toEqual({})
    expect(check(draftWith("Farine", "3", "kg", "2"))).not.toEqual({})
    expect(check(draftWith("Farine", "3", "kg", ""))).toEqual({})
    expect(check(draftWith("Farine", "3", "kg", "40"))).toEqual({
      servings: { reason: "unusual" },
    })
  })

  it("flags a missing quantity", () => {
    expect(check(draftWith("Farine", " "))).toEqual({
      "ingredient-1-quantity": { reason: "quantity_missing" },
    })
  })

  // The form writes them so in English, then in French.
  it.each(["Curry: 1 sachet", "Curry\u00a0: 1 sachet"])(
    "shows the unknown unit of %j until one is chosen",
    (item) => {
      const before = draftWith("Curry", "1")
      expect(check(before, [item])).toEqual({
        "ingredient-1-unit": { reason: "on_page", text: "1 sachet" },
      })
      // Renamed in the meantime: still the same row.
      expect(check(draftWith("Curcuma", "1"), [item], before)).not.toEqual({})
      expect(check(draftWith("Curry", "8", "g"), [item], before)).toEqual({})
    }
  )

  it.each(["", "3"])("shows what was not understood, over %j", (quantity) => {
    const before = draftWith("Carottes", quantity)
    const toCheck = ["Carottes (2-3 ?)"]
    expect(check(before, toCheck)).toEqual({
      "ingredient-1-quantity": { reason: "on_page", text: "2-3 ?" },
    })
    expect(check(draftWith("Carottes", "2"), toCheck, before)).toEqual({})
  })

  it("does not mistake another ingredient for it", () => {
    const draft = draftWith("Sel", "1", "pinch")
    expect(check(draft, ["Sel fin: 1 sachet", "Selon goût", "Sel"])).toEqual({})
  })

  it("flags what could not be read", () => {
    const draft = {
      ...draftWith("Fa??ne", "1", "kg"),
      title: untitled,
      steps: [
        { ...emptyStep(1), text: "Mélanger [illisible] et cuire." },
        { ...emptyStep(2), text: "Prêt ? Servir (chaud)." },
      ],
    }
    expect(check(draft)).toEqual({
      title: { reason: "title_missing" },
      "ingredient-1-name": { reason: "unreadable" },
      "step-1-text": { reason: "unreadable" },
    })
  })

  it.each([
    ["6", true],
    ["19", true],
    ["20", false],
    ["300", false],
    ["301", true],
    ["", false],
    ["abc", false],
  ])("flags an oven at %j °C: %j", (temperature, flagged) => {
    const draft = {
      ...draftWith("Riz", "1", "kg"),
      steps: [{ ...emptyStep(1), text: "Cuire.", temperature }],
    }
    expect("step-1-temperature" in check(draft)).toBe(flagged)
  })
})
