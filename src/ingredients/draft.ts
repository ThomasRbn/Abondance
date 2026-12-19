import { parseQuantity } from "@/recipes/draft"
import type { Aisle } from "./aisles"
import type { Ingredient, IngredientInput } from "./ingredients.schema"
import { ingredientKey } from "./key"

/** An ingredient as typed in the form: text everywhere, right or wrong. */
export type IngredientDraft = {
  name: string
  aisle: Aisle | ""
  staple: boolean
  synonyms: string[]
  /** A synonym being typed, not added to the list yet. */
  newSynonym: string
  pieceGrams: string
  gramsPer100Ml: string
}

export type DraftErrors = Partial<
  Record<"name" | "pieceGrams" | "gramsPer100Ml", true>
>

export const emptyDraft: IngredientDraft = {
  name: "",
  aisle: "",
  staple: false,
  synonyms: [],
  newSynonym: "",
  pieceGrams: "",
  gramsPer100Ml: "",
}

export function draftOf(
  ingredient: Ingredient,
  decimalSeparator: string
): IngredientDraft {
  const asText = (value: number | null) =>
    value === null ? "" : String(value).replace(".", decimalSeparator)
  return {
    name: ingredient.name,
    aisle: ingredient.aisle ?? "",
    staple: ingredient.staple,
    synonyms: ingredient.synonyms,
    newSynonym: "",
    pieceGrams: asText(ingredient.pieceGrams),
    gramsPer100Ml: asText(ingredient.gramsPer100Ml),
  }
}

/** Moves the synonym being typed to the list, unless it is already there. */
export function addSynonym(draft: IngredientDraft): IngredientDraft {
  const added = draft.newSynonym.trim()
  const known = [draft.name, ...draft.synonyms].map(ingredientKey)
  return {
    ...draft,
    newSynonym: "",
    synonyms:
      added && !known.includes(ingredientKey(added))
        ? [...draft.synonyms, added]
        : draft.synonyms,
  }
}

/** Whether two drafts would save the same thing. */
export function sameContent(a: IngredientDraft, b: IngredientDraft): boolean {
  return JSON.stringify(a) === JSON.stringify(b)
}

export function parseDraft(
  draft: IngredientDraft
):
  | { ok: true; ingredient: IngredientInput }
  | { ok: false; errors: DraftErrors } {
  // A name typed but not added yet is meant to be saved too.
  const { synonyms, aisle, ...typed } = addSynonym(draft)
  const errors: DraftErrors = {}
  const name = typed.name.trim()
  if (!name) errors.name = true
  const grams = (field: "pieceGrams" | "gramsPer100Ml") => {
    if (!typed[field].trim()) return null
    const value = parseQuantity(typed[field])
    if (value === null) errors[field] = true
    return value
  }
  const pieceGrams = grams("pieceGrams")
  const gramsPer100Ml = grams("gramsPer100Ml")
  if (Object.keys(errors).length > 0) return { ok: false, errors }
  return {
    ok: true,
    ingredient: {
      name,
      aisle: aisle || null,
      staple: typed.staple,
      synonyms,
      pieceGrams,
      gramsPer100Ml,
    },
  }
}
