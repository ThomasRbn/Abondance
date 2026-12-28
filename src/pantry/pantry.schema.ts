import { z } from "zod"
import type { Aisle } from "@/ingredients/aisles"
import { ingredientSchema } from "@/recipes/recipes.schema"
import { units } from "@/recipes/units"
import { levels, locations } from "./names"

const { name } = ingredientSchema.shape
const quantity = ingredientSchema.shape.quantity.unwrap()
const location = z.enum(locations)

/** Measured, or not: never both. */
const amount = z.discriminatedUnion("tracking", [
  z.object({
    tracking: z.literal("exact"),
    quantity,
    unit: z.enum(units).nullable(),
  }),
  z.object({ tracking: z.literal("approximate"), level: z.enum(levels) }),
])

export type StockAmount = z.infer<typeof amount>

export const entrySchema = z.object({
  name,
  amount,
  /** Null to put it where it usually goes. */
  location: location.nullable(),
})

export type EntryInput = z.infer<typeof entrySchema>

export const changeSchema = z.object({
  id: z.uuid(),
  change: z.discriminatedUnion("type", [
    z.object({
      type: z.literal("use"),
      level: z.enum(["opened", "almost_empty"]),
    }),
    z.object({ type: z.literal("finish") }),
    z.object({ type: z.literal("correct"), name, amount, location }),
  ]),
})

export type ChangeInput = z.infer<typeof changeSchema>

export type StockItem = {
  id: string
  name: string
  aisle: Aisle | null
  location: z.infer<typeof location>
  amount: StockAmount
}
