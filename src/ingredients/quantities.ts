import type { Unit } from "@/recipes/units"

/** A quantity as a recipe gives it. No unit means counting: "3 eggs". */
export type Amount = { quantity: number | null; unit: Unit | null }

/** What links the unit families for one ingredient. Null when unknown. */
export type Equivalences = {
  /** What one piece weighs, in grams. */
  pieceGrams: number | null
  /** What 100 ml weigh, in grams. */
  gramsPer100Ml: number | null
}

type Family = "mass" | "volume" | "count"

/** Each family's smallest unit: what the others are counted in. */
const baseUnit = { mass: "g", volume: "ml", count: null } as const

/** A pinch is missing on purpose: nobody measures it. */
const measures: Record<
  Exclude<Unit, "pinch">,
  { family: Family; size: number }
> = {
  piece: { family: "count", size: 1 },
  g: { family: "mass", size: 1 },
  kg: { family: "mass", size: 1000 },
  ml: { family: "volume", size: 1 },
  cl: { family: "volume", size: 10 },
  l: { family: "volume", size: 1000 },
  tsp: { family: "volume", size: 5 },
  tbsp: { family: "volume", size: 15 },
}

function measure(unit: Unit | null) {
  if (unit === "pinch") return null
  return measures[unit ?? "piece"]
}

/** Grams in one base unit of a family, or null when nothing says. */
function grams(family: Family, equivalences: Equivalences): number | null {
  switch (family) {
    case "mass":
      return 1
    case "volume":
      return equivalences.gramsPer100Ml && equivalences.gramsPer100Ml / 100
    case "count":
      return equivalences.pieceGrams
  }
}

/** Hides what floating point adds: 0.1 + 0.2 is 0.3. */
const round = (value: number) => Math.round(value * 1000) / 1000

/**
 * Converts a quantity, or returns null when that makes no sense: grams become
 * pieces only if the ingredient says what a piece weighs.
 */
export function convert(
  { quantity, unit }: Amount,
  to: Unit | null,
  equivalences: Equivalences
): number | null {
  const source = measure(unit)
  const target = measure(to)
  if (quantity === null || !source || !target) return null
  const inBase = quantity * source.size
  if (source.family === target.family) return round(inBase / target.size)
  const sourceGrams = grams(source.family, equivalences)
  const targetGrams = grams(target.family, equivalences)
  if (!sourceGrams || !targetGrams) return null
  return round((inBase * sourceGrams) / targetGrams / target.size)
}

/**
 * Adds up what several recipes need of one ingredient, in g, ml or pieces.
 * Quantities that cannot be converted into each other stay separate. Those
 * without a measure, such as "a pinch", are left out.
 */
export function addUp(
  amounts: Amount[],
  equivalences: Equivalences
): { quantity: number; unit: Unit | null }[] {
  const totals = new Map<Family, number>()
  for (const { quantity, unit } of amounts) {
    const source = measure(unit)
    if (quantity === null || !source) continue
    totals.set(
      source.family,
      (totals.get(source.family) ?? 0) + quantity * source.size
    )
  }

  // Families meet in grams, and only if there are several to bring together:
  // "3 onions" alone stays "3 onions".
  const convertible = [...totals].flatMap(([family, total]) => {
    const each = grams(family, equivalences)
    return each ? [{ family, grams: total * each }] : []
  })
  if (convertible.length > 1) {
    for (const { family } of convertible) totals.delete(family)
    totals.set(
      "mass",
      convertible.reduce((sum, item) => sum + item.grams, 0)
    )
  }

  return (["mass", "volume", "count"] as const).flatMap((family) => {
    const total = totals.get(family)
    return total === undefined
      ? []
      : [{ quantity: round(total), unit: baseUnit[family] }]
  })
}
