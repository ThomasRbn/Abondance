import { ingredientKey } from "@/ingredients/key"
import { plainText } from "@/lib/plain-text"
import {
  type IngredientDraft,
  isBlankIngredient,
  parseQuantity,
  type RecipeDraft,
} from "./draft"
import type { Unit } from "./units"

/** Why a value should be compared with the page. */
export type Suspicion =
  | { reason: "title_missing" | "quantity_missing" | "unreadable" | "unusual" }
  /** What the page says, when a recipe cannot hold it: "1 sachet", "2-3". */
  | { reason: "on_page"; text: string }

/** By field, named like the errors: "ingredient-3-quantity". */
export type Suspicions = Record<string, Suspicion>

/** In grams or milliliters: close enough to notice "5 kg of salt". */
const sizes: Partial<Record<Unit, number>> = {
  g: 1,
  kg: 1000,
  ml: 1,
  cl: 10,
  l: 1000,
  tsp: 5,
  tbsp: 15,
}

/** Words before the food itself: "gros sel", "black pepper". */
const qualifiers = new Set(
  "gros grosse fin fine fleur de du d la le l noir blanc black white sea coarse ground fresh dried".split(
    " "
  )
)
const toTaste = new Set(["sel", "poivre", "salt", "pepper"])
/** Foods that nobody eats by the ladle. */
const strong = new Set([
  ...toTaste,
  ..."levure yeast bicarbonate gelatine gelatin agar vanille vanilla cumin paprika curry curcuma turmeric cannelle cinnamon muscade nutmeg safran saffron".split(
    " "
  ),
])

/** "sel" for "Gros sel de mer", but "beurre" for "Beurre demi-sel". */
const foodOf = (name: string) =>
  plainText(ingredientKey(name))
    .split(/[^\p{L}]+/u)
    .find((word) => word && !qualifiers.has(word)) ?? ""

/** What models and people write in place of a word they cannot read. */
const isUnreadable = (text: string) =>
  /\?{2,}|\uFFFD|[[(]\s*(?:illisible|unreadable|illegible|\?|…|\.{3})\s*[\])]/i.test(
    text
  )

function isUnusual(
  quantity: number,
  { name, unit }: IngredientDraft,
  servings: number
): boolean {
  if (unit === "pinch") return quantity > 10
  const size = unit && sizes[unit]
  // Counted. Often a weight whose unit was lost: "250 flour".
  if (!size) return quantity > 20 && quantity / servings > 10
  if ((unit === "tsp" || unit === "tbsp") && quantity > 20) return true
  const each = (quantity * size) / servings
  return each > (strong.has(foodOf(name)) ? 15 : 1000)
}

/** What is said of an ingredient: "1 sachet" in "Curry: 1 sachet". */
function noteOn(name: string, toCheck: string[]) {
  if (!name) return null
  for (const item of toCheck) {
    if (!item.startsWith(name)) continue
    const [, unit, other] =
      /^\s*(?::\s*(.+)|\((.+)\))$/su.exec(item.slice(name.length)) ?? []
    if (unit) return { text: unit, isUnit: true }
    if (other) return { text: other, isUnit: false }
  }
  return null
}

/**
 * Values that an AI may have misread. Only to draw attention: a recipe can
 * still be approved with them.
 */
export function findSuspicious(
  draft: RecipeDraft,
  /** As it was opened, with what the AI was not sure of. */
  read: { draft: RecipeDraft; toCheck: string[]; untitled: string }
): Suspicions {
  const found: Suspicions = {}
  const title = draft.title.trim()
  if (title === read.untitled) found.title = { reason: "title_missing" }
  else if (isUnreadable(title)) found.title = { reason: "unreadable" }

  // Refused when the recipe is saved. Until then, any household will do.
  const servings = parseQuantity(draft.servings) ?? 4
  if (servings > 30) found.servings = { reason: "unusual" }

  for (const row of draft.ingredients) {
    if (isBlankIngredient(row)) continue
    const field = `ingredient-${row.key}`
    if (isUnreadable(row.name))
      found[`${field}-name`] = { reason: "unreadable" }

    const before = read.draft.ingredients.find(({ key }) => key === row.key)
    const note = before && noteOn(before.name, read.toCheck)
    if (note?.isUnit && !row.unit) {
      found[`${field}-unit`] = { reason: "on_page", text: note.text }
    }
    const quantity = parseQuantity(row.quantity)
    const isUntouched =
      before?.quantity === row.quantity && before.unit === row.unit
    if (note && !note.isUnit && isUntouched) {
      found[`${field}-quantity`] = { reason: "on_page", text: note.text }
    } else if (!row.quantity.trim()) {
      // "Salt, pepper" rarely say how much.
      if (row.unit !== "pinch" && !toTaste.has(foodOf(row.name))) {
        found[`${field}-quantity`] = { reason: "quantity_missing" }
      }
    } else if (quantity !== null && isUnusual(quantity, row, servings)) {
      found[`${field}-quantity`] = { reason: "unusual" }
    }
  }

  for (const row of draft.steps) {
    const field = `step-${row.key}`
    if (isUnreadable(row.text))
      found[`${field}-text`] = { reason: "unreadable" }
    const temperature = parseQuantity(row.temperature)
    // Under 20, it is more likely a gas mark: "thermostat 6".
    if (temperature !== null && (temperature < 20 || temperature > 300)) {
      found[`${field}-temperature`] = { reason: "unusual" }
    }
  }
  return found
}
