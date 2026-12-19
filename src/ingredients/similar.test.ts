import { describe, expect, it } from "vitest"
import { similarIngredients } from "./similar"

const catalog = [
  { name: "Ail", synonyms: ["Gousse d’ail"] },
  { name: "Huile d’olive", synonyms: [] },
  { name: "Huile de tournesol", synonyms: [] },
  { name: "Crème fraîche", synonyms: [] },
  { name: "Menthe fraîche", synonyms: [] },
  { name: "Pâte", synonyms: [] },
  { name: "Riz", synonyms: [] },
  { name: "Lentilles", synonyms: ["Lentilles vertes"] },
]

describe("similarIngredients", () => {
  it.each([
    ["ail rose", ["Ail"]],
    ["olive", ["Huile d’olive"]],
    ["Huile", ["Huile d’olive", "Huile de tournesol"]],
    ["crème", ["Crème fraîche"]],
    // Only an adjective in common.
    ["Coriandre fraîche", []],
    ["Pâté", ["Pâte"]],
    // Misread by the AI.
    ["Lentiles", ["Lentilles"]],
    ["Lentlilles vertes", ["Lentilles"]],
    // Too short to be a typo.
    ["Ris", []],
    ["de la", []],
    ["", []],
    ["🥣", []],
  ])("finds what %j could be", (name, expected) => {
    expect(similarIngredients(name, catalog)).toEqual(expected)
  })

  it("gives the closest ones first, three at most", () => {
    const many = ["Sel fin de mer", "Sel fin", "Sel", "Sel de mer gris"]
    expect(
      similarIngredients(
        "sel",
        many.map((name) => ({ name, synonyms: [] }))
      )
    ).toEqual(["Sel", "Sel fin", "Sel fin de mer"])
  })
})
