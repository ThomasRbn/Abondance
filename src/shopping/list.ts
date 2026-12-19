import { type Amount, addUp, type Equivalences } from "@/ingredients/quantities"
import { roundUp, scaleAmount } from "@/recipes/scale"

/** An ingredient of a planned meal, as its recipe gives it. */
export type Need = Amount &
  Equivalences & {
    /** The same for every line of an ingredient. */
    key: string
    name: string
    mealId: string
    recipeId: string
    title: string
    recipeServings: number
    servings: number
  }

export type ShoppingItem = {
  key: string
  name: string
  /** Several when they cannot be converted into each other. */
  amounts: Amount[]
  /** Whether a recipe needs some without saying how much. */
  vague: boolean
  /** What it is for, in the order of the meals. */
  uses: (Amount & { mealId: string; recipeId: string; title: string })[]
}

/**
 * What to buy for all the meals together. Exact needs are added up, then
 * rounded once: rounding each meal first would add up the errors.
 */
export function shoppingList(needs: Need[], language: string): ShoppingItem[] {
  const groups = new Map<string, [Need, ...Need[]]>()
  for (const need of needs) {
    const group = groups.get(need.key)
    if (group) group.push(need)
    else groups.set(need.key, [need])
  }
  return [...groups]
    .map(([key, group]): ShoppingItem => {
      const [first] = group
      const totals = addUp(
        group.map(({ quantity, unit, servings, recipeServings }) => ({
          quantity: quantity && (quantity * servings) / recipeServings,
          unit,
        })),
        first
      )
      return {
        key,
        name: first.name,
        amounts: totals.map(roundUp),
        vague: group.some(
          ({ quantity, unit }) => quantity === null || unit === "pinch"
        ),
        uses: group.map(
          ({ mealId, recipeId, title, recipeServings, servings, ...need }) => ({
            mealId,
            recipeId,
            title,
            ...scaleAmount(need, recipeServings, servings),
          })
        ),
      }
    })
    .sort(
      (a, b) =>
        a.name.localeCompare(b.name, language) || a.key.localeCompare(b.key)
    )
}
