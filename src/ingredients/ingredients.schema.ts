import { z } from "zod"
import { limits as recipeLimits, text } from "@/recipes/recipes.schema"
import { aisles } from "./aisles"
import type { Equivalences } from "./quantities"

export const limits = {
  name: recipeLimits.ingredientName,
  /** Merging adds up names, so this is far more than anyone types. */
  synonyms: 1000,
  grams: 100_000,
}

const grams = z.number().min(0.001).max(limits.grams).nullable()

export const ingredientInputSchema = z.object({
  name: text(limits.name),
  aisle: z.enum(aisles).nullable(),
  staple: z.boolean(),
  synonyms: z.array(text(limits.name)).max(limits.synonyms),
  pieceGrams: grams,
  gramsPer100Ml: grams,
})

export type IngredientInput = z.infer<typeof ingredientInputSchema>

export const updateIngredientSchema = z.object({
  id: z.uuid(),
  /** The version that was edited. */
  version: z.number().int().min(1).max(2_147_483_647),
  ingredient: ingredientInputSchema,
})

export type Ingredient = IngredientInput &
  Equivalences & {
    id: string
    version: number
    /** The recipes that use it. */
    recipes: { id: string; title: string }[]
  }

export type IngredientSummary = Pick<
  Ingredient,
  "id" | "name" | "synonyms" | "aisle"
>

export type SaveIngredientResult =
  | { ok: true; id: string }
  /** Someone else changed or deleted the ingredient in the meantime. */
  | { ok: false; error: "CHANGED" | "DELETED" }
  /** One of the names already belongs to another ingredient. */
  | { ok: false; error: "NAME_TAKEN"; name: string; owner: string }

export type MergeResult = { ok: true } | { ok: false; error: "DELETED" }

export type DeleteIngredientResult = { ok: true } | { ok: false; error: "USED" }
