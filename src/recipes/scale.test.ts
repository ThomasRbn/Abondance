import { describe, expect, it } from "vitest"
import { limits } from "./recipes.schema"
import { scaleAmount } from "./scale"
import { type Unit, units } from "./units"

describe("scaleAmount", () => {
  it.each([
    // Eggs and other things people count: halves at most.
    [3, null, 4, 2, 1.5, null],
    [3, null, 4, 3, 2.5, null],
    [1, null, 4, 3, 1, null],
    [1, null, 4, 2, 0.5, null],
    [1, null, 4, 1, 0.5, null],
    [2, null, 4, 6, 3, null],
    [1, "piece", 3, 4, 1.5, "piece"],
    [12, "piece", 4, 5, 15, "piece"],
    [11, "piece", 4, 5, 14, "piece"],
    // Spoons come in quarters when there are few.
    [1, "tbsp", 4, 1, 0.25, "tbsp"],
    [1, "tsp", 12, 1, 0.25, "tsp"],
    [2, "tbsp", 4, 3, 1.5, "tbsp"],
    [3, "tbsp", 4, 3, 2.5, "tbsp"],
    [10, "tbsp", 4, 5, 13, "tbsp"],
    [3, "pinch", 4, 2, 2, "pinch"],
    [1, "pinch", 4, 1, 1, "pinch"],
    // Finer for small weights, where it matters: yeast, saffron.
    [0.5, "g", 4, 2, 0.3, "g"],
    [7, "g", 4, 2, 3.5, "g"],
    [125, "g", 4, 2, 63, "g"],
    [250, "g", 4, 2, 125, "g"],
    [250, "g", 4, 3, 190, "g"],
    [500, "ml", 3, 10, 1670, "ml"],
    [25, "cl", 4, 2, 12.5, "cl"],
    [10, "cl", 4, 3, 7.5, "cl"],
    [10, "cl", 3, 1, 3.3, "cl"],
    // Below one, kilograms and liters read better as grams and milliliters.
    [1.5, "kg", 4, 2, 750, "g"],
    [1, "l", 4, 1, 250, "ml"],
    [0.5, "kg", 4, 6, 750, "g"],
    [0.5, "l", 4, 8, 1, "l"],
    [1.5, "kg", 4, 6, 2.25, "kg"],
    [1, "kg", 3, 4, 1.33, "kg"],
  ] as const)(
    "turns %d %s for %d into what %d need",
    (quantity, unit, from, to, expected, expectedUnit) => {
      expect(scaleAmount({ quantity, unit }, from, to)).toEqual({
        quantity: expected,
        unit: expectedUnit,
      })
    }
  )

  it.each([null, "pinch"] as const)(
    "leaves %s without a quantity alone",
    (unit) => {
      const item = { quantity: null, unit }
      expect(scaleAmount(item, 4, 2)).toEqual(item)
    }
  )

  it("does not round the recipe's own quantities", () => {
    const item = { quantity: 0.333, unit: "kg" } as const
    expect(scaleAmount(item, 4, 4)).toEqual(item)
  })

  it("does not modify the recipe", () => {
    const item = Object.freeze({ quantity: 3, unit: null })
    scaleAmount(item, 4, 2)
    expect(item.quantity).toBe(3)
  })

  it("always gives a usable quantity, never moved the wrong way", () => {
    const base = { kg: 1000, l: 1000 } as Partial<Record<Unit, number>>
    const size = (unit: Unit | null) => (unit && base[unit]) || 1
    for (const unit of [null, ...units]) {
      for (const quantity of [
        0.001,
        0.25,
        0.333,
        1,
        7,
        99.9,
        limits.quantity,
      ]) {
        for (const from of [1, 3, 4, limits.servings]) {
          for (const to of [1, 2, 5, limits.servings]) {
            const scaled = scaleAmount({ quantity, unit }, from, to)
            const before = quantity * size(unit)
            const after = (scaled.quantity ?? 0) * size(scaled.unit)
            const label = `${quantity} ${unit}, ${from} to ${to}`
            expect(after, label).toBeGreaterThan(0)
            if (to <= from) {
              expect(after, label).toBeLessThanOrEqual(before + 1e-6)
            } else {
              expect(after, label).toBeGreaterThanOrEqual(before - 1e-6)
            }
          }
        }
      }
    }
  })
})
