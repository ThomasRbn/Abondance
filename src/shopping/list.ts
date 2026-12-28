import { type Aisle, aisles } from "@/ingredients/aisles"
import { type Amount, addUp, type Equivalences } from "@/ingredients/quantities"
import type { StockAnswer } from "@/pantry/names"
import { roundUp, scaleAmount } from "@/recipes/scale"
import { isMeasured, takeFrom } from "./stock"

/** What someone added by hand. */
export type Extra = Amount & { id: string; name: string; isLeftover: boolean }

/** What someone changed for one item, until shopping is done. */
export type Edit = Amount & {
  /** That of the item. */
  key: string
  isRemoved: boolean
  checkedFor: string | null
  answer: StockAnswer | null
  /** What the meals needed then. */
  answeredFor: string | null
}

/** The meal that needs an ingredient. */
type Use = {
  mealId: string
  recipeId: string
  title: string
  recipeServings: number
  servings: number
  /** Nothing more is bought for it, but it still needs what is at home. */
  isShopped: boolean
}

/**
 * What is at home, of an ingredient or of an unknown name. Without a quantity
 * when nobody measured it.
 */
export type Stock = Amount & { key: string }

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
  /**
   * What the meals still need, when nobody knows whether it is at home. Null
   * when there is nothing to ask.
   */
  askedFor: string | null
  /** What someone found at home, for what the meals need now. */
  answer: StockAnswer | null
  /** What the meals take from the pantry, and is not bought. */
  fromStock: Amount[]
  /** What it is for, in the order of the meals. */
  uses: (Amount & { mealId: string; recipeId: string; title: string })[]
  /** What was added by hand, oldest first. */
  extras: Extra[]
}

/** What a line needs, before any rounding. */
const exactly = ({ quantity, unit, from }: Need): Amount => ({
  quantity:
    quantity && "mealId" in from
      ? (quantity * from.servings) / from.recipeServings
      : quantity,
  unit,
})

/** Needed without saying how much. */
export const isVague = ({ quantity, unit }: Amount) =>
  quantity === null || unit === "pinch"

const isShopped = ({ from }: Need) => "mealId" in from && from.isShopped

/**
 * What to buy for all the meals together, with what was added by hand. Exact
 * needs are added up, then rounded once: rounding each meal first would add up
 * the errors.
 *
 * What is at home goes first to the meals already shopped for, which counted on
 * it. The others share the rest. What was added by hand is always bought.
 */
export function shoppingList(
  needs: Need[],
  language: string,
  edits: Edit[] = [],
  stock: Stock[] = []
): ShoppingItem[] {
  const editOf = new Map(edits.map((edit) => [edit.key, edit]))
  const groups = new Map<string, [Need, ...Need[]]>()
  for (const need of needs) {
    if (isShopped(need)) continue
    const group = groups.get(need.key)
    if (group) group.push(need)
    else groups.set(need.key, [need])
  }
  return [...groups]
    .map(([key, group]): ShoppingItem => {
      const [first] = group
      const edit = editOf.get(key)
      const atHome = stock.filter((item) => item.key === key)
      const forMeals = group.filter(({ from }) => "mealId" in from).map(exactly)
      const byHand = group
        .filter(({ from }) => !("mealId" in from))
        .map(exactly)
      const free = takeFrom(
        atHome,
        needs
          .filter((need) => need.key === key && isShopped(need))
          .map(exactly),
        first
      ).left
      const { missing, taken } = takeFrom(free, forMeals, first)
      const wanted = {
        amounts: missing.map(roundUp),
        vague: forMeals.some(isVague),
      }
      const isAnswered =
        edit?.answer != null &&
        edit.answeredFor === amountKey(wanted) &&
        // The pantry may say otherwise since then.
        (edit.answer !== "have" || atHome.length > 0) &&
        (edit.answer !== "none" ||
          atHome.every(({ quantity }) => quantity !== null))
      const isFound = isAnswered && edit.answer === "have"
      const toBuy = isFound ? byHand : [...missing, ...byHand]
      const calculated = {
        amounts: addUp(toBuy, first).map(roundUp),
        vague: byHand.some(isVague) || (wanted.vague && !isFound),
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
        toCheck:
          first.staple &&
          !isCovered({ amounts, vague }) &&
          !group.some(({ confirmed }) => confirmed),
        amounts,
        vague,
        calculated: isCorrected ? calculated : null,
        isRemoved: edit?.isRemoved ?? false,
        isChecked:
          !isCovered({ amounts, vague }) &&
          edit?.checkedFor === amountKey({ amounts, vague }),
        // A staple has its own question, and a corrected amount is a choice.
        askedFor:
          first.staple ||
          isAnswered ||
          isCorrected ||
          edit?.isRemoved ||
          isCovered(wanted) ||
          isMeasured(atHome, forMeals, first)
            ? null
            : amountKey(wanted),
        answer: isAnswered ? edit.answer : null,
        fromStock: taken,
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

/** Whether there is nothing to buy: what the meals need is at home. */
export const isCovered = ({
  amounts,
  vague,
}: Pick<ShoppingItem, "amounts" | "vague">) => amounts.length === 0 && !vague

/** What is not in the basket yet. Without an answer, a staple is not bought. */
export const toBuy = (items: ShoppingItem[]) =>
  items.filter(
    (item) =>
      !item.isChecked && !item.isRemoved && !item.toCheck && !isCovered(item)
  )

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
