import { useId, useState } from "react"
import { ServingsStepper } from "@/components/servings-stepper"
import { Button } from "@/components/ui/button"
import { FieldError } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import type { Formatter } from "@/lib/regional"
import type { CookMeal, PlannedMeal } from "@/meals/meals.schema"
import { m } from "@/paraglide/messages"
import { parseQuantity } from "@/recipes/draft"
import { unitLabel } from "@/recipes/format"
import { limits } from "@/recipes/recipes.schema"
import { scaleAmount } from "@/recipes/scale"

/** Nothing used is an answer, unlike in a recipe. */
const usedOf = (text: string) =>
  /^\s*0+([.,]0*)?\s*$/.test(text) ? 0 : parseQuantity(text)

/** Corrects what a meal used, or says that it was not cooked. */
export function CookedForm({
  id,
  meal,
  format,
  busy,
  onSave,
  onUncook,
}: {
  id: string
  meal: PlannedMeal
  format: Formatter
  busy: boolean
  onSave: (changes: Omit<CookMeal, "id">) => void
  onUncook: () => void
}) {
  const fieldId = useId()
  const uses = meal.used ?? []
  const written = (quantity: number) =>
    format.number(quantity, { maximumFractionDigits: 3, useGrouping: false })
  const [servings, setServings] = useState(meal.servings)
  const [drafts, setDrafts] = useState(() =>
    uses.map(({ quantity }) => written(quantity))
  )
  const [showErrors, setShowErrors] = useState(false)
  const quantities = drafts.map((text) => {
    const quantity = usedOf(text)
    return quantity !== null && quantity <= limits.quantity ? quantity : null
  })
  return (
    <form
      id={id}
      noValidate
      aria-label={m.week_change({ title: meal.title })}
      className="flex flex-col gap-3 border-t border-border-soft p-3"
      onSubmit={(event) => {
        event.preventDefault()
        setShowErrors(true)
        const used = uses.flatMap(({ name, unit }, index) => {
          const quantity = quantities[index]
          return quantity == null ? [] : [{ name, unit, quantity }]
        })
        if (used.length === uses.length) onSave({ servings, used })
      }}
    >
      <ServingsStepper
        servings={servings}
        onChange={(change) => {
          const next = change(servings)
          setServings(next)
          // The proportions of the recipe, whatever was typed before.
          setDrafts(
            uses.map((use) =>
              written(
                use.quantity &&
                  (scaleAmount(use, meal.servings, next).quantity ?? 0)
              )
            )
          )
        }}
      />
      {uses.length > 0 && (
        <fieldset className="flex flex-col gap-2">
          <legend className="pb-1 text-sm text-muted-foreground">
            {m.week_cooked_used()}
          </legend>
          {uses.map(({ name, unit }, index) => {
            const isWrong = showErrors && quantities[index] === null
            return (
              // biome-ignore lint/suspicious/noArrayIndexKey: a name can come back with another unit, and the lines never move
              <div key={index} className="flex items-center gap-3">
                <label
                  htmlFor={`${fieldId}-${index}`}
                  className="min-w-0 flex-1 text-[15px] wrap-anywhere"
                >
                  {name}
                </label>
                <Input
                  id={`${fieldId}-${index}`}
                  inputMode="decimal"
                  className="w-24 text-right"
                  maxLength={20}
                  aria-invalid={isWrong || undefined}
                  value={drafts[index] ?? ""}
                  onChange={(event) =>
                    setDrafts((all) =>
                      all.map((text, i) =>
                        i === index ? event.target.value : text
                      )
                    )
                  }
                />
                <span className="w-10 text-sm text-muted-foreground">
                  {unit && unitLabel(unit)}
                </span>
              </div>
            )
          })}
        </fieldset>
      )}
      {showErrors && quantities.includes(null) && (
        <FieldError>{m.recipe_edit_error_quantity()}</FieldError>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" className="h-11 flex-1" aria-disabled={busy}>
          {m.week_save()}
        </Button>
        <Button
          type="button"
          variant="ghost"
          className="h-11 text-destructive"
          aria-disabled={busy}
          onClick={onUncook}
        >
          {m.week_uncook()}
        </Button>
      </div>
    </form>
  )
}
