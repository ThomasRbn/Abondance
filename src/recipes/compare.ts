import { ingredientKey } from "@/ingredients/key"
import {
  type IngredientDraft,
  isBlankIngredient,
  isBlankStep,
  nextKey,
  parseQuantity,
  type RecipeDraft,
  type StepDraft,
} from "./draft"

export const comparedFields = [
  "title",
  "servings",
  "duration",
  "appliance",
  "notes",
] as const

/** One of the two is always there. */
type Row<T> = {
  /** Null when only the new reading has it. */
  before: T | null
  /** Null when only the recipe has it. */
  after: T | null
  /** The row of the recipe it comes after, when it is new. Null for the first. */
  following: number | null
}

/** What a second reading would change in a recipe. */
export type Difference =
  | { kind: "field"; field: (typeof comparedFields)[number]; after: string }
  | ({ kind: "ingredient" } & Row<IngredientDraft>)
  | ({ kind: "step" } & Row<StepDraft>)

const plain = (text: string) => text.replace(/\s+/g, " ").trim()

function sameQuantity(a: string, b: string): boolean {
  if (plain(a) === plain(b)) return true
  const value = parseQuantity(a)
  return value !== null && value === parseQuantity(b)
}

const sameIngredient = (a: IngredientDraft, b: IngredientDraft) =>
  ingredientKey(a.name) === ingredientKey(b.name) &&
  a.unit === b.unit &&
  sameQuantity(a.quantity, b.quantity)

const seconds = (step: StepDraft) =>
  Number(step.minutes) * 60 + Number(step.seconds)

const sameStep = (a: StepDraft, b: StepDraft) =>
  plain(a.text) === plain(b.text) &&
  seconds(a) === seconds(b) &&
  (["appliance", "temperature", "speed", "program"] as const).every(
    (key) => plain(a[key]) === plain(b[key])
  )

/**
 * Pairs the rows of two lists: those with the same name first, then those left
 * between the same neighbours, such as a name that was misread.
 */
function compareRows<T extends { key: number }>(
  before: T[],
  after: T[],
  nameOf: (row: T) => string,
  isSame: (a: T, b: T) => boolean
): Row<T>[] {
  const pairs = new Map<T, T>()
  const free = [...after]
  for (const row of before) {
    const index = free.findIndex((other) => nameOf(other) === nameOf(row))
    const [match] = index < 0 ? [] : free.splice(index, 1)
    if (match) pairs.set(match, row)
  }
  // The rows without a pair, by the row of the recipe that they follow.
  const paired = new Set(pairs.values())
  const gaps = new Map<number | null, T[]>()
  let last: number | null = null
  for (const row of before) {
    if (paired.has(row)) last = row.key
    else gaps.set(last, [...(gaps.get(last) ?? []), row])
  }
  const rows: Row<T>[] = []
  let following: number | null = null
  let gap: number | null = null
  for (const row of after) {
    const named = pairs.get(row)
    if (named) gap = named.key
    const match = named ?? gaps.get(gap)?.shift()
    if (match) {
      following = match.key
      if (!isSame(match, row)) {
        rows.push({ before: match, after: row, following: null })
      }
    } else {
      rows.push({ before: null, after: row, following })
    }
  }
  for (const row of before) {
    if ([...gaps.values()].some((left) => left.includes(row))) {
      rows.push({ before: row, after: null, following: null })
    }
  }
  return rows
}

/**
 * What a second reading says differently. What it did not find in a field, such
 * as a duration, is no reason to erase it. The order of the rows is not
 * compared, nor is the source, which no page gives.
 */
export function compareDrafts(
  current: RecipeDraft,
  reading: RecipeDraft,
  /** What a recipe is called when its page has no title. */
  untitled: string
): Difference[] {
  const fields = comparedFields.flatMap((field): Difference[] => {
    const after = reading[field]
    if (!after.trim() || plain(after) === plain(current[field])) return []
    if (field === "title" && after === untitled) return []
    return [{ kind: "field", field, after }]
  })
  const ingredients = compareRows(
    current.ingredients.filter((row) => !isBlankIngredient(row)),
    reading.ingredients,
    ({ name }) => ingredientKey(name),
    sameIngredient
  )
  const steps = compareRows(
    current.steps.filter((row) => !isBlankStep(row)),
    reading.steps,
    ({ text }) => plain(text).toLowerCase(),
    sameStep
  )
  return [
    ...fields,
    ...ingredients.map((row) => ({ kind: "ingredient" as const, ...row })),
    ...steps.map((row) => ({ kind: "step" as const, ...row })),
  ]
}

function applyRow<T extends { key: number }>(
  rows: T[],
  difference: Row<T>,
  replace: (before: T, after: T) => T
): T[] {
  const { before, after, following } = difference
  if (!after) return rows.filter((row) => row.key !== before?.key)
  if (before) {
    return rows.map((row) =>
      row.key === before.key ? replace(row, after) : row
    )
  }
  const index = rows.findIndex((row) => row.key === following)
  return rows.toSpliced(index + 1, 0, { ...after, key: nextKey(rows) })
}

/** Takes what the second reading says, for one difference. */
export function applyDifference(
  draft: RecipeDraft,
  difference: Difference
): RecipeDraft {
  switch (difference.kind) {
    case "field":
      return { ...draft, [difference.field]: difference.after }
    case "ingredient":
      return {
        ...draft,
        ingredients: applyRow(
          draft.ingredients,
          difference,
          (before, after) => ({
            ...after,
            key: before.key,
            // The spelling that was chosen stays: only the measure changes.
            name:
              ingredientKey(before.name) === ingredientKey(after.name)
                ? before.name
                : after.name,
          })
        ),
      }
    case "step":
      return {
        ...draft,
        steps: applyRow(draft.steps, difference, (before, after) => ({
          ...after,
          key: before.key,
        })),
      }
  }
}

/** Takes everything that the second reading says. */
export function applyAll(
  draft: RecipeDraft,
  reading: RecipeDraft,
  untitled: string
): RecipeDraft {
  let current = draft
  // Rows move as others are added: compare again after each one.
  let left = compareDrafts(draft, reading, untitled).length
  for (; left > 0; left--) {
    const [next] = compareDrafts(current, reading, untitled)
    if (!next) break
    current = applyDifference(current, next)
  }
  return current
}
