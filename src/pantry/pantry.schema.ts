import { z } from "zod"
import type { Aisle } from "@/ingredients/aisles"
import { daySchema } from "@/meals/week"
import { ingredientSchema } from "@/recipes/recipes.schema"
import { units } from "@/recipes/units"
import { barcodeOf } from "./barcode"
import { levels, locations } from "./names"
import type { UseBy } from "./use-by"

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

export const barcodeSchema = z.string().transform((text, context) => {
  const code = barcodeOf(text)
  if (code) return code
  context.addIssue({ code: "custom", message: "Not a barcode" })
  return z.NEVER
})

/** Says what a scanned code is. */
export const linkSchema = z
  .object({
    code: barcodeSchema,
    name,
    /** What a full one contains. */
    quantity: quantity.nullable(),
    unit: z.enum(units).nullable(),
    /** What the scan did, when it was wrong. */
    movement: z.number().int().min(1).max(2_147_483_647).nullable(),
  })
  .refine(({ quantity, unit }) => quantity !== null || unit === null)

export type LinkInput = z.infer<typeof linkSchema>

export type ScanResult =
  | { status: "added"; name: string; amount: StockAmount; movement: number }
  | {
      status: "unknown"
      /** A store's own code cannot be remembered. */
      reason: "not_found" | "unavailable" | "store"
    }

export const changeSchema = z.object({
  id: z.uuid(),
  change: z.discriminatedUnion("type", [
    z.object({
      type: z.literal("use"),
      level: z.enum(["opened", "almost_empty"]),
    }),
    z.object({ type: z.literal("finish") }),
    /** Still there, as the pantry says. */
    z.object({ type: z.literal("confirm") }),
    z.object({ type: z.literal("correct"), name, amount, location }),
    /** The date on the package. Null when it was wrong. */
    z.object({ type: z.literal("date"), useBy: daySchema.nullable() }),
  ]),
})

export type ChangeInput = z.infer<typeof changeSchema>

export const restockSchema = z.object({
  name,
  /** Below an amount, or almost empty without one. Null to stop. */
  rule: z
    .object({ quantity: quantity.nullable(), unit: z.enum(units).nullable() })
    .refine(({ quantity, unit }) => quantity !== null || unit === null)
    .nullable(),
})

/** What to do about a product that is running out. */
export const restockAnswerSchema = z.object({ name, buy: z.boolean() })

export type RestockAnswer = z.infer<typeof restockAnswerSchema>

export type RestockInput = z.infer<typeof restockSchema>

export type Restock = NonNullable<RestockInput["rule"]> & {
  /** That of the stock items it is about. */
  key: string
  name: string
}

/** What became of what was bought. */
export const putAwaySchema = z
  .array(
    z.discriminatedUnion("outcome", [
      z.object({ id: z.uuid(), outcome: z.literal("keep"), amount, location }),
      /** Not received: to buy again. */
      z.object({ id: z.uuid(), outcome: z.literal("missing") }),
      /** Nobody wants it in the pantry. */
      z.object({ id: z.uuid(), outcome: z.literal("ignore") }),
    ])
  )
  .min(1)
  .max(5000)

export type PutAwayInput = z.infer<typeof putAwaySchema>

/** Bought, and still to put away. */
export type Purchase = {
  id: string
  name: string
  /** What the online cart had for it. */
  product: string | null
  amount: StockAmount
  /** Where it usually goes. */
  location: z.infer<typeof location>
}

export type StockItem = {
  id: string
  /** The same for every package of an ingredient. */
  key: string
  name: string
  aisle: Aisle | null
  location: z.infer<typeof location>
  amount: StockAmount
  /** Old, or in doubt: someone has to look. */
  isUncertain: boolean
  /** Null when its date does not matter. */
  useBy: UseBy | null
}
