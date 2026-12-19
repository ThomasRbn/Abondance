import {
  limits,
  type Recipe,
  type RecipeIngredient,
  type RecipeInput,
  type RecipeStep,
} from "./recipes.schema"
import type { Unit } from "./units"

/** A recipe as typed in the form: text everywhere, right or wrong. */
export type IngredientDraft = {
  key: number
  quantity: string
  unit: Unit | ""
  name: string
}

export type StepDraft = {
  key: number
  text: string
  appliance: string
  temperature: string
  speed: string
  minutes: string
  seconds: string
  program: string
}

export type RecipeDraft = {
  title: string
  servings: string
  duration: string
  appliance: string
  source: string
  notes: string
  ingredients: IngredientDraft[]
  steps: StepDraft[]
}

export type DraftError =
  | "title_missing"
  | "servings"
  | "duration"
  | "quantity"
  | "quantity_missing"
  | "name_missing"
  | "step_text_missing"
  | "temperature"
  | "step_duration"

/** Errors by field: "title", or "ingredient-3-quantity" for a row's key. */
export type DraftErrors = Record<string, DraftError>

/**
 * Keys count up within a draft, rather than globally: the server and the
 * browser must give a row the same one.
 */
export const nextKey = (rows: { key: number }[]): number =>
  Math.max(0, ...rows.map((row) => row.key)) + 1

export const emptyIngredient = (key: number): IngredientDraft => ({
  key,
  quantity: "",
  unit: "",
  name: "",
})

export const emptyStep = (key: number): StepDraft => ({
  key,
  text: "",
  appliance: "",
  temperature: "",
  speed: "",
  minutes: "",
  seconds: "",
  program: "",
})

export function emptyDraft(servings: number): RecipeDraft {
  return {
    title: "",
    servings: String(servings),
    duration: "",
    appliance: "",
    source: "",
    notes: "",
    ingredients: [emptyIngredient(1)],
    steps: [emptyStep(1)],
  }
}

const asText = (value: string | number | null) =>
  value === null ? "" : String(value)

export function draftOf(recipe: Recipe, decimalSeparator: string): RecipeDraft {
  return {
    title: recipe.title,
    servings: String(recipe.servings),
    duration: asText(recipe.duration),
    appliance: asText(recipe.appliance),
    source: asText(recipe.source),
    notes: asText(recipe.notes),
    ingredients: recipe.ingredients.map((item, index) => ({
      key: index + 1,
      quantity: asText(item.quantity).replace(".", decimalSeparator),
      unit: item.unit ?? "",
      name: item.name,
    })),
    steps: recipe.steps.map((step, index) => ({
      key: index + 1,
      text: step.text,
      appliance: asText(step.appliance),
      temperature: asText(step.temperature),
      speed: asText(step.speed),
      minutes: step.duration
        ? asText(Math.floor(step.duration / 60) || null)
        : "",
      seconds: step.duration ? asText(step.duration % 60 || null) : "",
      program: asText(step.program),
    })),
  }
}

const vulgarFractions: Record<string, string> = {
  "¼": "1/4",
  "½": "1/2",
  "¾": "3/4",
  "⅓": "1/3",
  "⅔": "2/3",
  "⅛": "1/8",
}

/**
 * Reads a quantity the way people write it: "1,5", "1.5", "1/2", "1 1/2",
 * "½", "1 500". Returns null when it is not one.
 */
export function parseQuantity(text: string): number | null {
  const value = text
    .replace(/[¼½¾⅓⅔⅛]/g, (char) => ` ${vulgarFractions[char]}`)
    .replace(/\s+/g, " ")
    .trim()
  const fraction = /^(?:(\d{1,6}) )?(\d{1,6}) ?[/⁄] ?(\d{1,6})$/.exec(value)
  let number: number
  if (fraction) {
    number =
      Number(fraction[1] ?? 0) + Number(fraction[2]) / Number(fraction[3])
  } else if (/^(\d{1,3}( \d{3})+|\d+)([.,]\d+)?$|^[.,]\d+$/.test(value)) {
    number = Number(value.replaceAll(" ", "").replace(",", "."))
  } else {
    return null
  }
  const rounded = Math.round(number * 1000) / 1000
  return rounded > 0 && rounded <= limits.quantity ? rounded : null
}

/** Reads a whole number from 0 to `max`. Returns null when it is not one. */
function parseCount(text: string, max: number): number | null {
  const value = text.trim()
  if (!/^\d{1,9}$/.test(value)) return null
  const number = Number(value)
  return number <= max ? number : null
}

const optional = (text: string) => text.trim() || null

/** Whether any appliance setting is filled in. */
export function hasSettings(step: StepDraft): boolean {
  const { key: _, text: __, ...settings } = step
  return Object.values(settings).some((value) => value.trim() !== "")
}

export function isBlankIngredient(row: IngredientDraft): boolean {
  return !row.name.trim() && !row.quantity.trim() && !row.unit
}

export function isBlankStep(row: StepDraft): boolean {
  return !row.text.trim() && !hasSettings(row)
}

/** Whether two drafts would save the same thing. */
export function sameContent(a: RecipeDraft, b: RecipeDraft): boolean {
  const content = (draft: RecipeDraft) =>
    JSON.stringify({
      ...draft,
      ingredients: draft.ingredients
        .filter((row) => !isBlankIngredient(row))
        .map((row) => ({ ...row, key: 0 })),
      steps: draft.steps
        .filter((row) => !isBlankStep(row))
        .map((row) => ({ ...row, key: 0 })),
    })
  return content(a) === content(b)
}

/** Checks a draft. Empty rows are left out rather than refused. */
export function parseDraft(
  draft: RecipeDraft
): { ok: true; recipe: RecipeInput } | { ok: false; errors: DraftErrors } {
  const errors: DraftErrors = {}

  const title = draft.title.trim()
  if (!title) errors.title = "title_missing"

  const servings = parseCount(draft.servings, limits.servings)
  if (!servings) errors.servings = "servings"

  let duration: number | null = null
  if (draft.duration.trim()) {
    duration = parseCount(draft.duration, limits.duration)
    if (!duration) errors.duration = "duration"
  }

  const ingredients: RecipeIngredient[] = []
  for (const row of draft.ingredients) {
    const field = `ingredient-${row.key}`
    const name = row.name.trim()
    const hasQuantity = row.quantity.trim() !== ""
    if (isBlankIngredient(row)) continue
    const quantity = hasQuantity ? parseQuantity(row.quantity) : null
    if (hasQuantity && quantity === null) {
      errors[`${field}-quantity`] = "quantity"
    } else if (!hasQuantity && row.unit && row.unit !== "pinch") {
      errors[`${field}-quantity`] = "quantity_missing"
    }
    if (!name) errors[`${field}-name`] = "name_missing"
    ingredients.push({ name, quantity, unit: row.unit || null })
  }

  const steps: RecipeStep[] = []
  for (const row of draft.steps) {
    const field = `step-${row.key}`
    const text = row.text.trim()
    if (isBlankStep(row)) continue
    if (!text) errors[`${field}-text`] = "step_text_missing"

    let temperature: number | null = null
    if (row.temperature.trim()) {
      temperature = parseCount(row.temperature, limits.temperature)
      if (!temperature) errors[`${field}-temperature`] = "temperature"
    }

    let stepDuration: number | null = null
    if (row.minutes.trim() || row.seconds.trim()) {
      const minutes = parseCount(row.minutes.trim() || "0", limits.stepDuration)
      const seconds = parseCount(row.seconds.trim() || "0", limits.stepDuration)
      const total =
        minutes === null || seconds === null ? 0 : minutes * 60 + seconds
      if (total < 1 || total > limits.stepDuration) {
        errors[`${field}-duration`] = "step_duration"
      } else {
        stepDuration = total
      }
    }

    steps.push({
      text,
      appliance: optional(row.appliance),
      temperature,
      speed: optional(row.speed),
      duration: stepDuration,
      program: optional(row.program),
    })
  }

  if (!servings || Object.keys(errors).length > 0) return { ok: false, errors }
  return {
    ok: true,
    recipe: {
      title,
      servings,
      duration,
      appliance: optional(draft.appliance),
      source: optional(draft.source),
      notes: optional(draft.notes),
      ingredients,
      steps,
    },
  }
}
