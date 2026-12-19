import { z } from "zod"
import type { RecipeStatus } from "./status"
import { type Unit, units } from "./units"

export const limits = {
  title: 200,
  servings: 100,
  /** A week, in minutes: some recipes rest or ferment for days. */
  duration: 7 * 24 * 60,
  appliance: 100,
  source: 1000,
  notes: 5000,
  ingredients: 200,
  ingredientName: 200,
  quantity: 100_000,
  steps: 200,
  stepText: 5000,
  temperature: 500,
  speed: 30,
  /** A day, in seconds. */
  stepDuration: 24 * 60 * 60,
  program: 100,
}

// PostgreSQL cannot store the NUL character in text.
export const text = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .refine((value) => !value.includes("\0"))

/** "A pinch of salt" is the only measure that needs no number. */
export const hasNumber = ({
  quantity,
  unit,
}: {
  quantity: number | null
  unit: Unit | null
}) => quantity !== null || unit === null || unit === "pinch"

export const ingredientSchema = z.object({
  name: text(limits.ingredientName),
  quantity: z.number().min(0.001).max(limits.quantity).nullable(),
  unit: z.enum(units).nullable(),
})

const count = (max: number) => z.number().int().min(1).max(max)

export const recipeInputSchema = z.object({
  title: text(limits.title),
  servings: count(limits.servings),
  duration: count(limits.duration).nullable(),
  appliance: text(limits.appliance).nullable(),
  source: text(limits.source).nullable(),
  notes: text(limits.notes).nullable(),
  ingredients: z
    .array(ingredientSchema.refine(hasNumber))
    .max(limits.ingredients),
  steps: z
    .array(
      z.object({
        text: text(limits.stepText),
        appliance: text(limits.appliance).nullable(),
        temperature: count(limits.temperature).nullable(),
        speed: text(limits.speed).nullable(),
        duration: count(limits.stepDuration).nullable(),
        program: text(limits.program).nullable(),
      })
    )
    .max(limits.steps),
})

export type RecipeInput = z.infer<typeof recipeInputSchema>
export type RecipeIngredient = RecipeInput["ingredients"][number]
export type RecipeStep = RecipeInput["steps"][number]

export const updateRecipeSchema = z.object({
  id: z.uuid(),
  /** The version that was edited. */
  version: z.number().int().min(1).max(2_147_483_647),
  recipe: recipeInputSchema,
  /** Whether someone has checked a recipe read by an AI. */
  approve: z.boolean().default(false),
})

/** Changed on their own, without editing the recipe. */
type RecipeExtras = {
  favorite: boolean
  /** A photo of the dish. */
  photoId: string | null
  status: RecipeStatus
}

/** A recipe from an exported file: a new one, or in place of another. */
export const importRecipeSchema = z.object({
  id: z.uuid().nullable(),
  favorite: z.boolean(),
  recipe: recipeInputSchema,
  replace: updateRecipeSchema.pick({ id: true, version: true }).nullable(),
})

export type Recipe = RecipeInput &
  RecipeExtras & {
    id: string
    version: number
    /** What the AI that read it was not sure of. */
    toCheck: string[]
    /** Photos of the pages it was read on, in order. */
    pageIds: string[]
  }

export type RecipeSummary = Pick<
  Recipe,
  "id" | "version" | "title" | "servings" | "duration" | "appliance" | "source"
> &
  RecipeExtras & {
    /** To search: as written in the recipe, then every name in the catalog. */
    ingredientNames: string[]
    /** The recipe's own, then those of its steps. */
    appliances: string[]
  }

export type SaveRecipeResult =
  | { ok: true; id: string }
  /** Someone else changed or deleted the recipe in the meantime. */
  | { ok: false; error: "CHANGED" | "DELETED" }
