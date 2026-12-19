import { describe, expect, it } from "vitest"
import { type Unit, units } from "@/recipes/units"
import { type Amount, addUp, convert } from "./quantities"

const unknown = { pieceGrams: null, gramsPer100Ml: null }
const onion = { pieceGrams: 100, gramsPer100Ml: null }
const flour = { pieceGrams: null, gramsPer100Ml: 60 }
const yogurt = { pieceGrams: 125, gramsPer100Ml: 104 }

const amount = (quantity: number | null, unit: Unit | null = null): Amount => ({
  quantity,
  unit,
})

describe("convert", () => {
  it.each([
    [1500, "g", "kg", 1.5],
    [0.25, "kg", "g", 250],
    [1, "l", "cl", 100],
    [1, "l", "ml", 1000],
    [33, "cl", "ml", 330],
    [1, "tbsp", "tsp", 3],
    [1, "tbsp", "ml", 15],
    [2, "tsp", "cl", 1],
    [0.1, "l", "ml", 100],
    [3, "piece", null, 3],
    [3, null, "piece", 3],
  ] as const)("turns %s %s into %s", (quantity, from, to, expected) => {
    expect(convert(amount(quantity, from), to, unknown)).toBe(expected)
  })

  it("keeps a quantity in its own unit", () => {
    for (const unit of [null, ...units].filter((u) => u !== "pinch")) {
      expect(convert(amount(1.234, unit), unit, unknown)).toBe(1.234)
    }
  })

  it("never crosses families without an equivalence", () => {
    const families = [
      ["g", "kg"],
      ["ml", "cl", "l", "tsp", "tbsp"],
      [null, "piece"],
    ]
    for (const from of families) {
      for (const to of families.filter((family) => family !== from)) {
        for (const source of from as (Unit | null)[]) {
          for (const target of to as (Unit | null)[]) {
            expect(convert(amount(1, source), target, unknown)).toBeNull()
          }
        }
      }
    }
  })

  it("uses the equivalence of the ingredient, both ways", () => {
    expect(convert(amount(3), "g", onion)).toBe(300)
    expect(convert(amount(3, "piece"), "g", onion)).toBe(300)
    expect(convert(amount(300, "g"), "piece", onion)).toBe(3)
    expect(convert(amount(0.5, "kg"), null, onion)).toBe(5)
    expect(convert(amount(2, "tbsp"), "g", flour)).toBe(18)
    expect(convert(amount(300, "g"), "l", flour)).toBe(0.5)
  })

  it("goes from pieces to volume only when both weights are known", () => {
    expect(convert(amount(2), "ml", yogurt)).toBe(240.385)
    expect(convert(amount(2), "ml", onion)).toBeNull()
    expect(convert(amount(2, "ml"), null, flour)).toBeNull()
  })

  it("never measures a pinch or a missing quantity", () => {
    expect(convert(amount(2, "pinch"), "g", yogurt)).toBeNull()
    expect(convert(amount(2, "g"), "pinch", yogurt)).toBeNull()
    expect(convert(amount(2, "pinch"), "pinch", yogurt)).toBeNull()
    expect(convert(amount(null), null, yogurt)).toBeNull()
    expect(convert(amount(null), "g", yogurt)).toBeNull()
  })
})

describe("addUp", () => {
  it("adds compatible units", () => {
    expect(addUp([amount(1, "kg"), amount(250, "g")], unknown)).toEqual([
      amount(1250, "g"),
    ])
    expect(
      addUp([amount(1, "l"), amount(5, "cl"), amount(1, "tbsp")], unknown)
    ).toEqual([amount(1065, "ml")])
    expect(addUp([amount(2), amount(1.5)], unknown)).toEqual([amount(3.5)])
    expect(addUp([amount(2, "piece"), amount(3)], unknown)).toEqual([amount(5)])
  })

  it("never adds incompatible units together", () => {
    expect(
      addUp([amount(2), amount(100, "g"), amount(10, "cl")], unknown)
    ).toEqual([amount(100, "g"), amount(100, "ml"), amount(2)])
  })

  it("brings families together with the equivalences", () => {
    expect(addUp([amount(2), amount(0.3, "kg")], onion)).toEqual([
      amount(500, "g"),
    ])
    expect(
      addUp([amount(1), amount(100, "ml"), amount(1, "g")], yogurt)
    ).toEqual([amount(230, "g")])
    expect(addUp([amount(1), amount(100, "ml")], yogurt)).toEqual([
      amount(229, "g"),
    ])
  })

  it("leaves apart what one equivalence does not cover", () => {
    expect(
      addUp([amount(2), amount(50, "g"), amount(100, "ml")], onion)
    ).toEqual([amount(250, "g"), amount(100, "ml")])
    expect(addUp([amount(2), amount(100, "ml")], onion)).toEqual([
      amount(100, "ml"),
      amount(2),
    ])
  })

  it("keeps pieces and volumes as they are when alone", () => {
    expect(addUp([amount(1), amount(2)], yogurt)).toEqual([amount(3)])
    expect(addUp([amount(1, "cl")], yogurt)).toEqual([amount(10, "ml")])
  })

  it("leaves out what has no measure", () => {
    expect(
      addUp([amount(null), amount(3, "pinch"), amount(5, "g")], yogurt)
    ).toEqual([amount(5, "g")])
    expect(addUp([amount(null), amount(null, "pinch")], yogurt)).toEqual([])
    expect(addUp([], yogurt)).toEqual([])
  })

  it("hides floating point noise", () => {
    expect(addUp([amount(0.1), amount(0.2)], unknown)).toEqual([amount(0.3)])
    expect(
      addUp(
        Array.from({ length: 1000 }, () => amount(0.001, "kg")),
        unknown
      )
    ).toEqual([amount(1000, "g")])
  })
})
