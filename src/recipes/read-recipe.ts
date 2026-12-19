import type { ReadRecipe } from "@/ai/convert"
import { m } from "@/paraglide/messages"
import type { Locale } from "@/paraglide/runtime"
import { limits, type RecipeInput } from "./recipes.schema"

/** At most as long as a recipe accepts, and without what cannot be stored. */
const cut = (text: string | null, max: number) =>
  (text ?? "").replaceAll("\0", "").trim().slice(0, max).trim()

const optional = (text: string | null, max: number) => cut(text, max) || null

/** A whole number that a recipe accepts, or nothing. */
function count(value: number | null, max: number): number | null {
  const rounded = Math.round(value ?? 0)
  return rounded >= 1 && rounded <= max ? rounded : null
}

/** Whether nothing like a recipe was read. */
export const isEmptyReading = ({ title, ingredients, steps }: ReadRecipe) =>
  !title?.trim() &&
  ingredients.every(({ name }) => !name.trim()) &&
  steps.every(({ text }) => !text.trim())

/**
 * Turns what was read on photos into a recipe that can be saved, with what the
 * user must check. An AI can answer anything: what a recipe would refuse is
 * cut or left out.
 */
export function recipeOfRead(
  read: ReadRecipe,
  defaultServings: number,
  formatNumber: (value: number) => string,
  language: Locale
): { recipe: RecipeInput; toCheck: string[] } {
  const amountOf = (
    name: string,
    quantity: number | null,
    unit: string | null
  ) =>
    m.photo_import_other_unit(
      {
        name,
        amount: [quantity === null ? null : formatNumber(quantity), unit]
          .filter(Boolean)
          .join(" "),
      },
      { locale: language }
    )
  // "Curry: 1 sachet". Recipes have no such unit, and it must not get lost.
  const otherUnits: string[] = []
  const refused: string[] = []
  const ingredients = read.ingredients
    .filter(({ name }) => cut(name, limits.ingredientName))
    .slice(0, limits.ingredients)
    .map(({ name: written, quantity, unit, otherUnit }) => {
      const name = cut(written, limits.ingredientName)
      if (otherUnit) otherUnits.push(amountOf(name, quantity, otherUnit))
      const fits =
        quantity === null
          ? unit === null || unit === "pinch"
          : quantity >= 0.001 && quantity <= limits.quantity
      if (!fits) refused.push(amountOf(name, quantity, unit))
      return fits
        ? { name, quantity, unit }
        : { name, quantity: null, unit: null }
    })
  const title = cut(read.title, limits.title)
  return {
    recipe: {
      title: title || m.review_untitled({}, { locale: language }),
      servings: count(read.servings, limits.servings) ?? defaultServings,
      duration: count(read.duration, limits.duration),
      appliance: optional(read.appliance, limits.appliance),
      source: null,
      notes: optional(otherUnits.join("\n"), limits.notes),
      ingredients,
      steps: read.steps
        .filter(({ text }) => cut(text, limits.stepText))
        .slice(0, limits.steps)
        .map((step) => ({
          text: cut(step.text, limits.stepText),
          appliance: optional(step.appliance, limits.appliance),
          temperature: count(step.temperature, limits.temperature),
          speed: optional(step.speed, limits.speed),
          duration: count(step.duration, limits.stepDuration),
          program: optional(step.program, limits.program),
        })),
    },
    toCheck: [
      ...(title ? [] : [m.review_title_missing({}, { locale: language })]),
      ...otherUnits,
      ...refused,
      ...read.unreadable,
    ]
      .map((item) => cut(item, 300))
      .filter(Boolean)
      .slice(0, 50),
  }
}
