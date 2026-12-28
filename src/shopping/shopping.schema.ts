import { z } from "zod"
import { stockAnswers } from "@/pantry/names"
import { hasNumber, ingredientSchema, text } from "@/recipes/recipes.schema"

/** Something to buy that no recipe asked for. */
export const extraSchema = ingredientSchema
  .extend({
    /** Put back after a mistake: not a habit. */
    isAgain: z.boolean().optional(),
  })
  .refine(hasNumber)

const amount = ingredientSchema.pick({ quantity: true, unit: true })

/** What someone does to an item, by the name that the list shows. */
export const editSchema = z.object({
  name: ingredientSchema.shape.name,
  change: z.discriminatedUnion("type", [
    z.object({ type: z.literal("remove") }),
    z.object({ type: z.literal("restore") }),
    /** Another amount, or the calculated one again. */
    z.object({
      type: z.literal("correct"),
      amount: amount
        .extend({ quantity: amount.shape.quantity.unwrap() })
        .nullable(),
    }),
    /** For these amounts: they may have changed in the meantime. */
    z.object({ type: z.literal("check"), checkedFor: text(1000) }),
    z.object({ type: z.literal("uncheck") }),
  ]),
})

/** What someone found at home, for what the meals needed on the screen. */
export const answerSchema = z.object({
  name: ingredientSchema.shape.name,
  answer: z.enum(stockAnswers),
  askedFor: text(1000),
})

/** What was checked off on a device, perhaps a while ago without a network. */
export const checksSchema = z
  .array(
    z.object({
      name: ingredientSchema.shape.name,
      /** Null when it was unchecked. */
      checkedFor: text(1000).nullable(),
    })
  )
  .max(1000)

export type AnswerInput = z.infer<typeof answerSchema>
export type CheckInput = z.infer<typeof checksSchema>[number]
export type EditInput = z.infer<typeof editSchema>
export type ExtraInput = z.infer<typeof extraSchema>
