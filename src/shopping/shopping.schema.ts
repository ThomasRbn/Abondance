import { z } from "zod"
import { hasNumber, ingredientSchema } from "@/recipes/recipes.schema"

/** Something to buy that no recipe asked for. */
export const extraSchema = ingredientSchema
  .extend({
    /** Put back after a mistake: not a habit. */
    isAgain: z.boolean().optional(),
  })
  .refine(hasNumber)

export type ExtraInput = z.infer<typeof extraSchema>
