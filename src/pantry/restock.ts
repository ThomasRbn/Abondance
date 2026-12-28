import {
  type Amount,
  convert,
  type Equivalences,
} from "@/ingredients/quantities"
import type { Level } from "./names"

/** When to buy again: below an amount, or almost empty without one. */
export type RestockRule = Amount

/** Whether what is at home is known to be too little. */
export function isBelow(
  rule: RestockRule,
  packages: (Amount & { level: Level | null })[],
  equivalences: Equivalences
): boolean {
  // Nobody knows how much there is in those.
  if (packages.some(({ level }) => level === "full" || level === "opened")) {
    return false
  }
  const measured = packages.filter(({ quantity }) => quantity !== null)
  if (rule.quantity === null) return measured.length === 0
  let total = 0
  for (const home of measured) {
    const quantity = convert(home, rule.unit, equivalences)
    if (quantity === null) return false
    total += quantity
  }
  return total < rule.quantity
}
