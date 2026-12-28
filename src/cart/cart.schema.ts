import { z } from "zod"
import type { Amount } from "@/ingredients/quantities"
import type { StoreSettings } from "@/store/store.schema"
import { isBought, lineStatuses } from "./names"

export const limits = {
  product: 200,
  brand: 100,
  size: 100,
  count: 999,
  price: 100_000,
  url: 2000,
  reason: 500,
}

const text = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .refine((value) => !value.includes("\0"))
    .nullable()

const url = z
  .url({ protocol: /^https?$/ })
  .max(limits.url)
  .nullable()

/** What became of an item, as the report says or as someone corrected it. */
export const lineInputSchema = z
  .object({
    position: z.number().int().min(1),
    status: z.enum(lineStatuses),
    product: text(limits.product),
    brand: text(limits.brand),
    size: text(limits.size),
    /** How many of the product. */
    count: z.number().int().min(1).max(limits.count).nullable(),
    /** Of one, in the household's currency. */
    price: z.number().min(0).max(limits.price).nullable(),
    url,
    reason: text(limits.reason),
  })
  .refine(
    ({ status, product, count }) =>
      !isBought(status) || (product !== null && count !== null)
  )

export type LineInput = z.infer<typeof lineInputSchema>

export const reportInputSchema = z.object({
  runId: z.uuid(),
  lines: z.array(lineInputSchema).min(1).max(5000),
})

export type ReportInput = z.infer<typeof reportInputSchema>

/** Something to find, as the list was when the cart was started. */
export type CartNeed = {
  /** From 1: what the report calls it. */
  position: number
  name: string
  amounts: Amount[]
  vague: boolean
}

export type CartLine = CartNeed &
  Omit<LineInput, "position" | "status"> & {
    /** Null until there is a report. */
    status: LineInput["status"] | null
  }

export type CartRun = {
  id: string
  store: NonNullable<StoreSettings["store"]>
  isDone: boolean
  lines: CartLine[]
}
