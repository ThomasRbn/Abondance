// Imported by the database schema: keep it free of path aliases.
import type { Aisle } from "../ingredients/aisles"

export const locations = ["cupboard", "fridge", "freezer"] as const

export type Location = (typeof locations)[number]

/** What is left, when nobody measures it. */
export const levels = ["full", "opened", "almost_empty"] as const

export type Level = (typeof levels)[number]

/** How many days what someone said about a product can be relied on. */
const reliableDays: Record<Location, number> = {
  fridge: 14,
  cupboard: 180,
  freezer: 180,
}

/** Whether nobody has said anything about it for too long. */
export const isOld = (location: Location, since: Date, now = new Date()) =>
  now.getTime() - since.getTime() > reliableDays[location] * 24 * 3600 * 1000

/** Why the stock changed. "card" is an answer given from the shopping list. */
export const movementReasons = [
  "entry",
  "use",
  "correction",
  "card",
  "cooking",
  "shopping",
  "scan",
] as const

/** Who said what a barcode is. */
export const barcodeSources = ["open_food_facts", "manual"] as const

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
