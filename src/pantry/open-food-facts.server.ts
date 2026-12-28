import { z } from "zod"
import { boughtAmount } from "@/cart/size"
import { readEnv, readVersion } from "@/env"
import type { Amount } from "@/ingredients/quantities"
import type { Locale } from "@/paraglide/runtime"
import { limits } from "@/recipes/recipes.schema"

/** What Open Food Facts knows about a code. */
export type Product = {
  name: string
  brand: string | null
  amount: Amount | null
  /** What may be the ingredient, from the most to the least precise. */
  kinds: string[]
}

export type Lookup =
  | { status: "found"; product: Product }
  | { status: "not_found" }
  /** Down, too slow, or asked too often. */
  | { status: "unavailable" }

const timeout = 5000
/** What they allow. Asking more would get the household's address banned. */
const maxPerMinute = 15
let asked: number[] = []

/** Anyone can write in their database: whatever is odd counts as missing. */
const text = z
  .string()
  .transform((value) => value.replace(/\s+/g, " ").trim())
  .catch("")
const answerSchema = z.object({
  result: z.object({ id: z.string() }),
  product: z
    .object({ brands: text, quantity: text })
    .catchall(z.unknown())
    .optional(),
})

/** Reads a product. Only its code is sent. */
export async function findProduct(
  code: string,
  language: Locale,
  fetch: typeof globalThis.fetch = globalThis.fetch
): Promise<Lookup> {
  const now = Date.now()
  asked = asked.filter((time) => now - time < 60_000)
  if (asked.length >= maxPerMinute) return { status: "unavailable" }
  asked.push(now)
  const base =
    readEnv().OPEN_FOOD_FACTS_URL ?? "https://world.openfoodfacts.org"
  const url = new URL(`/api/v3/product/${code}`, base)
  url.search = new URLSearchParams({
    lc: language,
    fields: [
      "product_name",
      `product_name_${language}`,
      `generic_name_${language}`,
      `categories_tags_${language}`,
      "brands",
      "quantity",
    ].join(","),
  }).toString()
  try {
    const response = await fetch(url, {
      headers: {
        // They ask every app to say who it is.
        "User-Agent": `Abondance/${readVersion().version} (https://github.com/ThomasRbn/Abondance)`,
      },
      signal: AbortSignal.timeout(timeout),
    })
    if (!response.ok && response.status !== 404) {
      return { status: "unavailable" }
    }
    const { result, product } = answerSchema.parse(await response.json())
    if (result.id === "product_not_found") return { status: "not_found" }
    if (!product) return { status: "unavailable" }
    return readProduct(product, language)
  } catch {
    return { status: "unavailable" }
  }
}

function readProduct(
  product: NonNullable<z.infer<typeof answerSchema>["product"]>,
  language: Locale
): Lookup {
  const own = text.parse(product[`product_name_${language}`])
  const generic = text.parse(product[`generic_name_${language}`])
  const name = own || text.parse(product.product_name) || generic
  if (!name) return { status: "not_found" }
  const category = z
    .array(z.string())
    .catch([])
    .parse(product[`categories_tags_${language}`])
    // "en:…" was not translated.
    .findLast((category) => !/^[a-z]{2}:/.test(category))
  return {
    status: "found",
    product: {
      name: name.slice(0, limits.ingredientName).trim(),
      brand: product.brands.slice(0, limits.ingredientName) || null,
      amount: boughtAmount(product.quantity, 1),
      // Only the last category: "Fruits" would say too little.
      kinds: [name, generic, category ?? ""].filter(Boolean),
    },
  }
}
