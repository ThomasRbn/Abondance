import { z } from "zod"
import { limits } from "@/recipes/recipes.schema"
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
