import { type Aisle, aisles } from "@/ingredients/aisles"
import { type Amount, addUp, type Equivalences } from "@/ingredients/quantities"
import { roundUp, scaleAmount } from "@/recipes/scale"

/** What someone added by hand. */
export type Extra = Amount & { id: string; name: string }

/** The meal that needs an ingredient. */
type Use = {
  mealId: string
  recipeId: string
  title: string
  recipeServings: number
  servings: number
}

/** An ingredient of a planned meal, or something added by hand. */
export type Need = Amount &
  Equivalences & {
    /** The same for every line of an ingredient. */
    key: string
    /** Null for a line that the catalog does not know. */
    ingredientId: string | null
    name: string
    aisle: Aisle | null
    staple: boolean
    /** Whether someone said to buy this staple for this meal. */
    confirmed: boolean
    from: Use | Extra
  }

export type ShoppingItem = {
  key: string
  ingredientId: string | null
  name: string
  aisle: Aisle | null
  staple: boolean
  /** A staple waits until someone says that it must be bought. */
  toCheck: boolean
  /** Several when they cannot be converted into each other. */
  amounts: Amount[]
  /** Whether some is needed without saying how much. */
  vague: boolean
  /** What it is for, in the order of the meals. */
  uses: (Amount & { mealId: string; recipeId: string; title: string })[]
  /** What was added by hand, oldest first. */
  extras: Extra[]
}

/**
 * What to buy for all the meals together, with what was added by hand. Exact
 * needs are added up, then rounded once: rounding each meal first would add up
 * the errors.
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
        group.map(({ quantity, unit, from }) => ({
          quantity:
            quantity && "mealId" in from
              ? (quantity * from.servings) / from.recipeServings
              : quantity,
          unit,
        })),
        first
      )
      return {
        key,
        ingredientId: first.ingredientId,
        name: first.name,
        aisle: first.aisle,
        staple: first.staple,
        // Out of it for one meal is out of it for all.
        toCheck: first.staple && !group.some(({ confirmed }) => confirmed),
        amounts: totals.map(roundUp),
        vague: group.some(
          ({ quantity, unit }) => quantity === null || unit === "pinch"
        ),
        uses: group.flatMap(({ quantity, unit, from }) => {
          if (!("mealId" in from)) return []
          const { mealId, recipeId, title, recipeServings, servings } = from
          const amount = scaleAmount(
            { quantity, unit },
            recipeServings,
            servings
          )
          return [{ mealId, recipeId, title, ...amount }]
        }),
        extras: group.flatMap(({ from }) => ("mealId" in from ? [] : [from])),
      }
    })
    .sort(
      (a, b) =>
        a.name.localeCompare(b.name, language) || a.key.localeCompare(b.key)
    )
}

/** Aisle by aisle, as people walk through a store. Unfiled items come last. */
export function byAisle(
  items: ShoppingItem[]
): { aisle: Aisle | null; items: ShoppingItem[] }[] {
  return [...aisles, null]
    .map((aisle) => ({
      aisle,
      items: items.filter((item) => item.aisle === aisle),
    }))
    .filter(({ items }) => items.length > 0)
}
