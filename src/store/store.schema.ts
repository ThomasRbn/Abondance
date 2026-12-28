import { z } from "zod"
import { priorities } from "./names"

/** How much less than needed is still enough, in percent. */
export const tolerances = [0, 10, 20, 30, 40, 50] as const

/** People copy it from the address bar, which may hide "https://". */
const url = z
  .string()
  .trim()
  .transform((value) =>
    /^[a-z][a-z\d+.-]*:\/\//i.test(value) ? value : `https://${value}`
  )
  .pipe(z.url({ protocol: /^https?$/ }).max(2000))
  .transform((value) => new URL(value))
  // No credentials: Abondance never stores those of a retailer.
  .refine(
    ({ hostname, username, password }) =>
      hostname.includes(".") && !username && !password
  )
  .transform(({ href }) => href)

const store = z.object({
  retailer: z
    .string()
    .trim()
    .min(1)
    .max(100)
    .refine((value) => !/\p{Cc}/u.test(value)),
  url,
})

/** What finding products needs to know, with or without a connector. */
export const storeSettingsSchema = z.object({
  /** Null: no online shopping. */
  store: store.nullable(),
  /** Each of them once, the one that matters most first. */
  priorities: z
    .array(z.enum(priorities))
    .length(priorities.length)
    .refine((list) => new Set(list).size === list.length),
  tolerance: z.literal(tolerances),
  /** Whether to take more than needed when it costs less and keeps. */
  allowLarger: z.boolean(),
})

export type StoreSettings = z.infer<typeof storeSettingsSchema>
