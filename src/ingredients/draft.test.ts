import { describe, expect, it } from "vitest"
import {
  addSynonym,
  draftOf,
  emptyDraft,
  parseDraft,
  sameContent,
} from "./draft"

const onion = {
  id: "00000000-0000-4000-8000-000000000001",
  version: 3,
  name: "Oignon",
  aisle: "produce" as const,
  staple: true,
  synonyms: ["oignon jaune"],
  pieceGrams: 92.5,
  gramsPer100Ml: null,
  recipes: [],
}

describe("ingredient draft", () => {
  it("saves back what it was made from", () => {
    const { id: _, version: __, recipes: ___, ...ingredient } = onion
    const draft = draftOf(onion, ",")
    expect(draft.pieceGrams).toBe("92,5")
    expect(parseDraft(draft)).toEqual({ ok: true, ingredient })
  })

  it("only needs a name", () => {
    expect(parseDraft({ ...emptyDraft, name: " Riz " })).toEqual({
      ok: true,
      ingredient: {
        name: "Riz",
        aisle: null,
        staple: false,
        synonyms: [],
        pieceGrams: null,
        gramsPer100Ml: null,
      },
    })
  })

  it.each(["0", "-5", "abc", "100001", "1/0"])("refuses %s grams", (text) => {
    expect(
      parseDraft({ ...emptyDraft, pieceGrams: text, gramsPer100Ml: text })
    ).toEqual({
      ok: false,
      errors: { name: true, pieceGrams: true, gramsPer100Ml: true },
    })
  })

  it("saves the synonym still being typed", () => {
    const result = parseDraft({
      ...draftOf(onion, ","),
      newSynonym: " échalion ",
    })
    expect(result.ok && result.ingredient.synonyms).toEqual([
      "oignon jaune",
      "échalion",
    ])
  })

  it.each(["", "  ", "Oignons", "OIGNONS JAUNES"])(
    "does not add a name it already has: “%s”",
    (newSynonym) => {
      const draft = { ...draftOf(onion, ","), newSynonym }
      expect(addSynonym(draft)).toEqual(draftOf(onion, ","))
    }
  )

  it("notices any change", () => {
    const draft = draftOf(onion, ",")
    expect(sameContent(draft, draftOf(onion, ","))).toBe(true)
    expect(sameContent(draft, { ...draft, aisle: "" })).toBe(false)
    expect(sameContent(draft, { ...draft, synonyms: [] })).toBe(false)
    expect(sameContent(draft, { ...draft, newSynonym: "a" })).toBe(false)
  })
})
