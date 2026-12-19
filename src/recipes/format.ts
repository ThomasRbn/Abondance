import type { Formatter } from "@/lib/regional"
import { m } from "@/paraglide/messages"
import { getLocale } from "@/paraglide/runtime"
import type { RecipeIngredient, RecipeStep } from "./recipes.schema"
import type { Unit } from "./units"

const NBSP = "\u00a0"

function isPlural(count: number): boolean {
  return new Intl.PluralRules(getLocale()).select(count) !== "one"
}

export function unitLabel(unit: Unit, quantity: number | null = null): string {
  switch (unit) {
    case "piece":
      return quantity !== null && isPlural(quantity)
        ? m.unit_piece_other()
        : m.unit_piece_one()
    case "tsp":
      return m.unit_tsp()
    case "tbsp":
      return m.unit_tbsp()
    case "pinch":
      return quantity !== null && isPlural(quantity)
        ? m.unit_pinch_other()
        : m.unit_pinch_one()
    default:
      return unit
  }
}

/** "250 g", "1,5 c. à soupe", "3", or nothing when the recipe does not say. */
export function formatQuantity(
  { quantity, unit }: Pick<RecipeIngredient, "quantity" | "unit">,
  format: Formatter
): string {
  return [
    quantity === null
      ? null
      : format.number(quantity, { maximumFractionDigits: 3 }),
    unit && unitLabel(unit, quantity),
  ]
    .filter((part) => part !== null)
    .join(NBSP)
}

/** Seconds as "2 min 30 s" or "1 h 15 min". These symbols are international. */
export function formatDuration(seconds: number): string {
  const parts: [number, string][] = [
    [Math.floor(seconds / 3600), "h"],
    [Math.floor((seconds % 3600) / 60), "min"],
    [seconds % 60, "s"],
  ]
  return parts
    .filter(([value]) => value > 0)
    .map(([value, symbol]) => `${value}${NBSP}${symbol}`)
    .join(NBSP)
}

export function formatServings(servings: number): string {
  return isPlural(servings)
    ? m.recipe_servings_other({ count: servings })
    : m.recipe_servings_one({ count: servings })
}

/** A step's settings, in the order people set them: "100 °C", "vitesse 2"... */
export function stepSettings(step: RecipeStep): string[] {
  return [
    step.appliance,
    step.program,
    step.temperature && `${step.temperature}${NBSP}°C`,
    step.speed && m.recipe_step_speed_value({ speed: step.speed }),
    step.duration && formatDuration(step.duration),
  ].filter((part) => typeof part === "string")
}

/** The address to link to, when the source is a web page. */
export function sourceLink(
  source: string
): { href: string; host: string } | null {
  if (!/^https?:\/\//i.test(source)) return null
  try {
    const url = new URL(source)
    return { href: url.href, host: url.hostname.replace(/^www\./, "") }
  } catch {
    return null
  }
}
