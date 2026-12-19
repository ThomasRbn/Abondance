import { plainText } from "@/lib/plain-text"
import { sourceLink } from "./format"
import type { RecipeSummary } from "./recipes.schema"

/** What the list is narrowed to. Null means anything. */
export type RecipeFilters = {
  search: string
  /** In minutes. */
  maxDuration: number | null
  appliance: string | null
  source: string | null
  /** Only favorites. */
  favorite: boolean
}

export const noFilters: RecipeFilters = {
  search: "",
  maxDuration: null,
  appliance: null,
  source: null,
  favorite: false,
}

/** The times to choose from, in minutes. */
export const maxDurations = [15, 30, 45, 60, 120]

export const isFiltering = (filters: RecipeFilters): boolean =>
  filters.search.trim() !== "" ||
  filters.maxDuration !== null ||
  filters.appliance !== null ||
  filters.source !== null ||
  filters.favorite

/** The site or the book: what many recipes share, without the page. */
export function sourceName(source: string): string {
  const link = sourceLink(source)
  if (link) return link.host
  const book = source.replace(/[\s,;:(–-]+(?:pages?|pp?\.?)\s*\d.*$/i, "")
  return book || source
}

/** Whether a recipe passes every filter. */
export function matchesFilters(
  recipe: RecipeSummary,
  { search, maxDuration, appliance, source, favorite }: RecipeFilters
): boolean {
  if (favorite && !recipe.favorite) return false
  // A recipe without a time may be long: do not promise that it is quick.
  if (
    maxDuration !== null &&
    (recipe.duration === null || recipe.duration > maxDuration)
  ) {
    return false
  }
  if (
    appliance !== null &&
    !recipe.appliances.some((name) => plainText(name) === appliance)
  ) {
    return false
  }
  if (
    source !== null &&
    (recipe.source === null || plainText(sourceName(recipe.source)) !== source)
  ) {
    return false
  }
  // Each word can be anywhere: "poulet citron" finds a chicken with lemon.
  const texts = [recipe.title, ...recipe.ingredientNames].map(plainText)
  return plainText(search)
    .split(/\s+/)
    .every((word) => texts.some((text) => text.includes(word)))
}

export type FilterOption = { value: string; label: string }

/** Each name once, whatever its case and accents, in alphabetical order. */
function options(names: string[], language: string): FilterOption[] {
  const labels = new Map<string, string>()
  for (const name of names) {
    const value = plainText(name)
    if (!labels.has(value)) labels.set(value, name)
  }
  const { compare } = new Intl.Collator(language, { numeric: true })
  return [...labels]
    .map(([value, label]) => ({ value, label }))
    .sort((a, b) => compare(a.label, b.label))
}

export const applianceOptions = (recipes: RecipeSummary[], language: string) =>
  options(
    recipes.flatMap((recipe) => recipe.appliances),
    language
  )

export const sourceOptions = (recipes: RecipeSummary[], language: string) =>
  options(
    recipes.flatMap(({ source }) => (source ? [sourceName(source)] : [])),
    language
  )
