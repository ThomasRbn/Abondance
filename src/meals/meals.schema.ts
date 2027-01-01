import { z } from "zod"
import type { CookedUse } from "@/db/schema"
import { ingredientSchema, limits } from "@/recipes/recipes.schema"
import { units } from "@/recipes/units"
import { type Day, daySchema } from "./week"

const servings = z.number().int().min(1).max(limits.servings)

export const addMealSchema = z.object({
  recipeId: z.uuid(),
  /** Null to choose the day later. */
  date: daySchema.nullable(),
  /** The household's usual number when left out. */
  servings: servings.optional(),
  /** Put back after a mistake, with its shopping already done. */
  isShopped: z.boolean().optional(),
})

/** What was made, when it is not what was planned. */
export const cookMealSchema = z.object({
  id: z.uuid(),
  servings: servings.optional(),
  used: z
    .array(
      z.object({
        name: ingredientSchema.shape.name,
        /** Zero when the meal did without. */
        quantity: z.number().min(0).max(limits.quantity),
        unit: z.enum(units).nullable(),
      })
    )
    .max(limits.ingredients)
    .optional(),
})

/** Cooked without being planned. Its id makes sending it twice harmless. */
export const cookRecipeSchema = z.object({
  id: z.uuid(),
  recipeId: z.uuid(),
  servings,
})

export type CookRecipe = z.infer<typeof cookRecipeSchema>

/** The planned meal that someone who cooks a recipe is most likely making. */
export type MealToCook = { id: string; date: Day | null; servings: number }

export type CookMeal = z.infer<typeof cookMealSchema>

export type CookResult =
  | { ok: true }
  /** The meal was removed, or the pantry changed too much to correct it. */
  | { ok: false; error: "MEAL_GONE" | "STOCK_CHANGED" }

export type UncookResult =
  /** Not complete when some products changed too much since then. */
  { ok: true; isComplete: boolean } | { ok: false; error: "MEAL_GONE" }

/** Only what changes. */
export const updateMealSchema = z.object({
  id: z.uuid(),
  date: daySchema.nullable().optional(),
  servings: servings.optional(),
  recipeId: z.uuid().optional(),
})

export type AddMeal = z.infer<typeof addMealSchema>
export type UpdateMeal = z.infer<typeof updateMealSchema>

export type PlannedMeal = {
  id: string
  recipeId: string
  date: Day | null
  servings: number
  /** Whether its shopping is done. */
  isShopped: boolean
  /** What it used, once it was cooked. */
  used: CookedUse[] | null
  title: string
  photoId: string | null
}

/** Named on the server: browsers do not all write dates the same way. */
export type NamedDay = { date: Day; name: string }

export type Week = {
  /** The day that was asked for. */
  day: Day
  name: string
  /** The seven days of the week, then those of the next one. */
  days: NamedDay[]
  /** Those of the week, and those without a date. */
  meals: PlannedMeal[]
}

export type MealResult =
  | { ok: true; id: string }
  /** Someone else removed the meal or the recipe in the meantime. */
  | { ok: false; error: "MEAL_GONE" | "RECIPE_GONE" }
