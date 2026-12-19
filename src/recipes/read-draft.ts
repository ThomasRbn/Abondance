import type { ReadRecipe } from "@/ai/convert"
import { m } from "@/paraglide/messages"
import {
  emptyDraft,
  emptyIngredient,
  emptyStep,
  type RecipeDraft,
} from "./draft"
import { limits } from "./recipes.schema"

/** At most as long as the form accepts, and without what cannot be stored. */
const cut = (text: string | null, max: number) =>
  (text ?? "").replaceAll("\0", "").trim().slice(0, max)

/** A whole number the form accepts, or nothing: it is the user's to fill in. */
function count(value: number | null, max: number): string {
  const rounded = Math.round(value ?? 0)
  return rounded >= 1 && rounded <= max ? String(rounded) : ""
}

/**
 * Turns a recipe read on photos into a draft for the form, with what the user
 * must check. An AI can answer anything: what the form would refuse is cut or
 * left out.
 */
export function draftOfRead(
  read: ReadRecipe,
  defaultServings: number,
  decimalSeparator: string
): { draft: RecipeDraft; toCheck: string[] } {
  const empty = emptyDraft(defaultServings)
  const asText = (quantity: number) =>
    String(quantity).replace(".", decimalSeparator)
  // "Curry: 1 sachet". The form has no such unit, and it must not get lost.
  const otherUnits = read.ingredients
    .filter(({ otherUnit }) => otherUnit)
    .map(({ name, quantity, otherUnit }) =>
      m.photo_import_other_unit({
        name,
        amount:
          `${quantity === null ? "" : asText(quantity)} ${otherUnit}`.trim(),
      })
    )
  const ingredients = read.ingredients
    .filter(({ name }) => name.trim())
    .slice(0, limits.ingredients)
    .map(({ name, quantity, unit }, index) => ({
      ...emptyIngredient(index + 1),
      name: cut(name, limits.ingredientName),
      quantity: quantity === null ? "" : asText(quantity),
      unit: unit ?? ("" as const),
    }))
  const steps = read.steps
    .filter(({ text }) => text.trim())
    .slice(0, limits.steps)
    .map((step, index) => {
      const seconds = Number(count(step.duration, limits.stepDuration))
      return {
        ...emptyStep(index + 1),
        text: cut(step.text, limits.stepText),
        appliance: cut(step.appliance, limits.appliance),
        temperature: count(step.temperature, limits.temperature),
        speed: cut(step.speed, limits.speed),
        minutes: count(Math.floor(seconds / 60), limits.stepDuration),
        seconds: count(seconds % 60, limits.stepDuration),
        program: cut(step.program, limits.program),
      }
    })
  return {
    draft: {
      ...empty,
      title: cut(read.title, limits.title),
      servings: count(read.servings, limits.servings) || empty.servings,
      duration: count(read.duration, limits.duration),
      appliance: cut(read.appliance, limits.appliance),
      notes: cut(otherUnits.join("\n"), limits.notes),
      ingredients: ingredients.length > 0 ? ingredients : empty.ingredients,
      steps: steps.length > 0 ? steps : empty.steps,
    },
    toCheck: [...otherUnits, ...read.unreadable.map((item) => cut(item, 300))]
      .filter(Boolean)
      .slice(0, 50),
  }
}
