// Imported by the database schema: keep it free of path aliases.
import type { Aisle } from "../ingredients/aisles"

export const locations = ["cupboard", "fridge", "freezer"] as const

export type Location = (typeof locations)[number]

/** What is left, when nobody measures it. */
export const levels = ["full", "opened", "almost_empty"] as const

export type Level = (typeof levels)[number]

/** Why the stock changed. "card" is an answer given from the shopping list. */
export const movementReasons = [
  "entry",
  "use",
  "correction",
  "card",
  "cooking",
  "shopping",
] as const

export type MovementReason = (typeof movementReasons)[number]

/** What someone found at home, when asked for the shopping. */
export const stockAnswers = ["have", "not_enough", "none"] as const

export type StockAnswer = (typeof stockAnswers)[number]

/** Where most people keep what they buy in an aisle. */
export function usualLocation(aisle: Aisle | null): Location {
  switch (aisle) {
    case "frozen":
      return "freezer"
    case "produce":
    case "meat":
    case "fish":
    case "dairy":
      return "fridge"
    default:
      return "cupboard"
  }
}
