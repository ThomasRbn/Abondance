import { describe, expect, it } from "vitest"
import { ingredientKey } from "./key"

describe("ingredientKey", () => {
  it.each([
    ["Oignon", "oignons"],
    ["OIGNONS JAUNES", "oignon jaune"],
    ["Poireau", "poireaux"],
    ["Œufs", "oeuf"],
    ["  Huile   d’olive ", "huile d'olive"],
    ["Pomme-de-terre", "pommes de terre"],
    ["Crème\u00a0fraîche", "crème fraîche"],
    // The same letter, as one character or as two.
    ["cr\u00e8me", "cre\u0300me"],
    ["Noix", "noix"],
  ])("matches %s and %s", (a, b) => {
    expect(ingredientKey(a)).toBe(ingredientKey(b))
  })

  it.each([
    ["pâte", "pâtes"],
    ["pâte", "pâté"],
    ["pâtes", "pâté"],
    ["oignon", "oignon jaune"],
    ["lait", "lait de coco"],
    ["ail", "aïl"],
    ["riz", "ris"],
    ["farine T45", "farine T55"],
  ])("keeps %s and %s apart", (a, b) => {
    expect(ingredientKey(a)).not.toBe(ingredientKey(b))
  })

  it.each(["-", "—", "?", "🥚", "s", "x", "¼"])(
    "gives a key to any name: %s",
    (name) => {
      expect(ingredientKey(name)).not.toBe("")
    }
  )

  it("stays short enough for a database index", () => {
    for (const char of ["œ", "ﷺ", "İ", "漢", "é"]) {
      const bytes = Buffer.byteLength(ingredientKey(char.repeat(200)))
      expect(bytes).toBeLessThan(2700)
    }
  })
})
