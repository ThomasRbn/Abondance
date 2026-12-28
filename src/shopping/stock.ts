import {
  type Amount,
  addUp,
  convert,
  type Equivalences,
} from "@/ingredients/quantities"

type Total = ReturnType<typeof addUp>[number]

/** Hides what floating point adds: 0.1 + 0.2 is 0.3. */
const round = (value: number) => Math.round(value * 1000) / 1000

/**
 * Whether the pantry says how much there is of what is needed. Nothing at all
 * says nothing: no inventory is asked for.
 */
export const isMeasured = (
  stock: Amount[],
  needs: Amount[],
  equivalences: Equivalences
) =>
  stock.length > 0 &&
  stock.every((home) =>
    needs.every(
      ({ quantity, unit }) =>
        quantity !== null && convert(home, unit, equivalences) !== null
    )
  )

/**
 * Takes what is needed from what is at home. What cannot be converted, or has
 * no quantity, is never taken: nobody knows whether it is enough.
 */
export function takeFrom(
  stock: Amount[],
  needs: Amount[],
  equivalences: Equivalences
): {
  /** What is still needed. */
  missing: Total[]
  /** What was taken, in the units of the needs. */
  taken: Total[]
  /** What is still at home. */
  left: Total[]
} {
  const left = addUp(stock, equivalences)
  const missing: Total[] = []
  const taken: Total[] = []
  for (const { quantity: needed, unit } of addUp(needs, equivalences)) {
    let rest = needed
    let isKnown = false
    for (const home of left) {
      const available = convert(home, unit, equivalences)
      if (!available) continue
      isKnown = true
      if (rest <= 0) continue
      const used = Math.min(available, rest)
      home.quantity = round(home.quantity * (1 - used / available))
      rest = round(rest - used)
    }
    // So little that it rounds to zero is still needed when there is none.
    if (rest > 0 || !isKnown) missing.push({ quantity: rest, unit })
    if (rest < needed) taken.push({ quantity: round(needed - rest), unit })
  }
  return {
    missing,
    taken,
    left: left.filter(({ quantity }) => quantity > 0),
  }
}
