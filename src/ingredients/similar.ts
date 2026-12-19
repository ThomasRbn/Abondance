import { plainText } from "@/lib/plain-text"
import type { IngredientSummary } from "./ingredients.schema"
import { ingredientKey } from "./key"

type Names = Pick<IngredientSummary, "name" | "synonyms">

/** Every key the catalog knows: those of the main names and the synonyms. */
export const knownKeys = (catalog: Names[]): Set<string> =>
  new Set(
    catalog.flatMap(({ name, synonyms }) =>
      [name, ...synonyms].map(ingredientKey)
    )
  )

/** Words that tell nothing about the food. */
const small = new Set(
  "a au aux d de des du en et l la le les of or ou the with".split(" ")
)

const wordsOf = (name: string) =>
  plainText(ingredientKey(name))
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word && !small.has(word))

/** Whether one letter was added, left out, changed or swapped. */
function isTypo(a: string, b: string): boolean {
  if (Math.min(a.length, b.length) < 5 || Math.abs(a.length - b.length) > 1) {
    return false
  }
  let start = 0
  while (start < a.length && a[start] === b[start]) start++
  let end = 0
  while (
    end < Math.min(a.length, b.length) - start &&
    a.at(-1 - end) === b.at(-1 - end)
  ) {
    end++
  }
  const [left, right] = [
    a.slice(start, a.length - end),
    b.slice(start, b.length - end),
  ]
  return (
    Math.max(left.length, right.length) <= 1 ||
    (left.length === 2 && left[0] === right[1] && left[1] === right[0])
  )
}

const same = (a: string, b: string) => a === b || isTypo(a, b)

/** How close two names are: 0 when they have nothing to do with each other. */
function likeness(a: string[], b: string[]): number {
  const [short, long] = a.length < b.length ? [a, b] : [b, a]
  // "Ail" and "gousse d'ail", but not "crème fraîche" and "menthe fraîche".
  const within =
    short.length > 0 &&
    short.every((word) => long.some((other) => same(word, other)))
  return within ? short.length / long.length : 0
}

/**
 * Catalog ingredients that a name could mean, the closest first. Only to
 * suggest: "pâte" and "pâté" are close, and not the same food.
 */
export function similarIngredients(
  name: string,
  catalog: Names[],
  max = 3
): string[] {
  const words = wordsOf(name)
  return catalog
    .map((item) => ({
      name: item.name,
      score: Math.max(
        ...[item.name, ...item.synonyms].map((known) =>
          likeness(words, wordsOf(known))
        )
      ),
    }))
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, max)
    .map((item) => item.name)
}
