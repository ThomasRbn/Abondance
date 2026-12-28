import type { Amount } from "@/ingredients/quantities"
import { limits } from "@/recipes/recipes.schema"
import type { Unit } from "@/recipes/units"

const units: Record<string, Unit> = {
  kg: "kg",
  g: "g",
  gr: "g",
  l: "l",
  cl: "cl",
  ml: "ml",
}
const numberOf = (text: string) => Number(text.replace(",", "."))

/**
 * How much there is in some packages: "6 x 33 cl" twice is 396 cl. Null when
 * the size does not say, so that nobody relies on a guess.
 */
export function boughtAmount(
  size: string | null,
  count: number | null
): Amount | null {
  if (!size || !count) return null
  const pieces = /^\s*[x×]\s*(\d{1,3})\s*$/i.exec(size)?.[1]
  if (pieces) return usable(Number(pieces) * count, null)
  const found =
    /(?:(?<![\d.,])(\d{1,3})\s*[x×*]\s*)?(?<![\d.,])(\d{1,5}(?:[.,]\d{1,3})?)\s*(kg|gr|g|cl|ml|l)(?![\p{L}\d])/iu.exec(
      size
    )
  const unit = units[found?.[3]?.toLowerCase() ?? ""]
  if (!found?.[2] || !unit) return null
  const quantity =
    Math.round(Number(found[1] ?? 1) * numberOf(found[2]) * count * 1000) / 1000
  return usable(quantity, unit)
}

/** What the pantry accepts. */
const usable = (quantity: number, unit: Unit | null): Amount | null =>
  quantity > 0 && quantity <= limits.quantity ? { quantity, unit } : null
