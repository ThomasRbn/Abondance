import { type Aisle, aisles } from "@/ingredients/aisles"
import { type Amount, addUp, type Equivalences } from "@/ingredients/quantities"
import { roundUp, scaleAmount } from "@/recipes/scale"

/** What someone added by hand. */
export type Extra = Amount & { id: string; name: string; isLeftover: boolean }

/** What someone changed for one item, until shopping is done. */
export type Edit = Amount & {
  /** That of the item. */
  key: string
  isRemoved: boolean
  checkedFor: string | null
}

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
  /** What was calculated, when someone chose another amount. */
  calculated: Pick<ShoppingItem, "amounts" | "vague"> | null
  isRemoved: boolean
  isChecked: boolean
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
export function shoppingList(
  needs: Need[],
  language: string,
  edits: Edit[] = []
): ShoppingItem[] {
  const editOf = new Map(edits.map((edit) => [edit.key, edit]))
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
      const edit = editOf.get(key)
      const calculated = {
        amounts: totals.map(roundUp),
        vague: group.some(
          ({ quantity, unit }) => quantity === null || unit === "pinch"
        ),
      }
      const isCorrected = !!edit && edit.quantity !== null
      const { amounts, vague } = isCorrected
        ? {
            amounts: [{ quantity: edit.quantity, unit: edit.unit }],
            vague: false,
          }
        : calculated
      return {
        key,
        ingredientId: first.ingredientId,
        name: first.name,
        aisle: first.aisle,
        staple: first.staple,
        // Out of it for one meal is out of it for all.
        toCheck: first.staple && !group.some(({ confirmed }) => confirmed),
        amounts,
        vague,
        calculated: isCorrected ? calculated : null,
        isRemoved: edit?.isRemoved ?? false,
        isChecked: edit?.checkedFor === amountKey({ amounts, vague }),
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

/** What an item is checked off for: the same text for the same amounts. */
export const amountKey = ({
  amounts,
  vague,
}: Pick<ShoppingItem, "amounts" | "vague">): string =>
  JSON.stringify([amounts.map(({ quantity, unit }) => [quantity, unit]), vague])

/** What is not in the basket yet. Without an answer, a staple is not bought. */
export const toBuy = (items: ShoppingItem[]) =>
  items.filter((item) => !item.isChecked && !item.isRemoved && !item.toCheck)

/** What is left to buy once shopping is done. */
export const leftovers = (
  items: ShoppingItem[]
): (Amount & Pick<ShoppingItem, "name">)[] =>
  toBuy(items).flatMap(({ name, amounts, vague }) => [
    ...amounts.map((amount) => ({ name, ...amount })),
    ...(vague ? [{ name, quantity: null, unit: null }] : []),
  ])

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
