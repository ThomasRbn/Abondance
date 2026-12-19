import type { RecipeIngredient } from "./recipes.schema"
import type { Unit } from "./units"

type Amount = Pick<RecipeIngredient, "quantity" | "unit">

/** Kilograms and liters, in the smaller unit that people read below 1. */
const smaller = {
  kg: { unit: "g", size: 1000 },
  l: { unit: "ml", size: 1000 },
} as const

/** What a quantity is rounded to: what people can count, spoon or weigh. */
function step(quantity: number, unit: Unit | null): number {
  switch (unit) {
    // Half an egg can be used, a third cannot.
    case null:
    case "piece":
      return quantity < 10 ? 0.5 : 1
    case "pinch":
      return 1
    case "tsp":
    case "tbsp":
      if (quantity < 2) return 0.25
      return quantity < 10 ? 0.5 : 1
    case "kg":
    case "l":
      return step(quantity * 1000, "g") / 1000
    case "cl":
      return step(quantity * 10, "ml") / 10
    case "g":
    case "ml":
      if (quantity < 1) return 0.1
      if (quantity < 10) return 0.5
      if (quantity < 100) return 1
      return quantity < 1000 ? 5 : 10
  }
}

/**
 * A recipe's quantity for another number of servings, rounded to something
 * usable. Never zero, and never moved the wrong way by the rounding: fewer
 * servings cannot need more.
 */
export function scaleAmount(
  { quantity, unit }: Amount,
  from: number,
  to: number
): Amount {
  if (quantity === null || from === to) return { quantity, unit }
  const exact = (quantity * to) / from
  const size = step(exact, unit)
  const rounded = Math.max(Math.round(exact / size), 1) * size
  const kept =
    to < from ? Math.min(rounded, quantity) : Math.max(rounded, quantity)

  const below = (unit === "kg" || unit === "l") && kept < 1 && smaller[unit]
  // Hides what floating point adds: 3 × 0.1 is 0.3.
  const clean = (value: number) => Math.round(value * 1000) / 1000
  return below
    ? { quantity: clean(kept * below.size), unit: below.unit }
    : { quantity: clean(kept), unit }
}

/** An amount to buy, in g, ml or pieces: enough, and easy to read. */
export function roundUp({ quantity, unit }: Amount): Amount {
  if (quantity === null) return { quantity, unit }
  // Nobody buys half an egg, or a fraction of a gram.
  const size = Math.max(step(quantity, unit), 1)
  const rounded = Math.max(Math.ceil(quantity / size), 1) * size
  if (rounded < 1000) return { quantity: rounded, unit }
  if (unit === "g") return { quantity: rounded / 1000, unit: "kg" }
  if (unit === "ml") return { quantity: rounded / 1000, unit: "l" }
  return { quantity: rounded, unit }
}
