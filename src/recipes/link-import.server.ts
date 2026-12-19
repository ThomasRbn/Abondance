import type { Database } from "@/db/client"
import { createFormatter } from "@/lib/regional"
import { fetchPage } from "@/links/fetch-page.server"
import type { Locale } from "@/paraglide/runtime"
import { readSettings } from "@/settings/settings.server"
import { type LinkResult, linkIn } from "./link"
import { readLinkedRecipe } from "./linked-recipe"
import { recipeOfRead } from "./read-recipe"
import { limits } from "./recipes.schema"
import { createRecipeToReview } from "./recipes.server"

/** Saves the recipe of a web page, for someone to check. */
export async function importLink(
  db: Database,
  pasted: string,
  language: Locale,
  fetch: typeof fetchPage = fetchPage
): Promise<LinkResult> {
  const link = linkIn(pasted)
  if (!link) return { ok: false, error: "INVALID" }
  const page = await fetch(link)
  if (!page.ok) return page
  const read = readLinkedRecipe(page.html)
  if (!read || read.ingredients.length + read.steps.length === 0) {
    return { ok: false, error: "NO_RECIPE" }
  }
  const settings = await readSettings(db)
  const { number } = createFormatter(language, settings)
  const { recipe, toCheck } = recipeOfRead(
    read,
    settings.defaultServings,
    (value) => number(value, { maximumFractionDigits: 3 }),
    language
  )
  // Where a short link led is more useful, and lasts longer.
  const source = page.url.length <= limits.source ? page.url : link
  const recipeId = await db.transaction((tx) =>
    createRecipeToReview(tx, { ...recipe, source }, toCheck, [])
  )
  return { ok: true, recipeId }
}
