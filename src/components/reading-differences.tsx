import { useId, useRef } from "react"
import { Button } from "@/components/ui/button"
import { m } from "@/paraglide/messages"
import type { Difference } from "@/recipes/compare"
import type { IngredientDraft, RecipeDraft, StepDraft } from "@/recipes/draft"
import { stepSettings, unitLabel } from "@/recipes/format"

const fieldLabels = {
  title: m.recipe_edit_name_label,
  servings: m.recipe_edit_servings_label,
  duration: m.recipe_edit_duration_label,
  appliance: m.recipe_edit_appliance_label,
  notes: m.recipe_notes_title,
}

const ingredientText = ({ quantity, unit, name }: IngredientDraft) =>
  [quantity, unit && unitLabel(unit), name].filter(Boolean).join(" ")

const stepText = ({ minutes, seconds, ...step }: StepDraft) =>
  [
    step.text,
    ...stepSettings({
      text: step.text,
      appliance: step.appliance || null,
      program: step.program || null,
      speed: step.speed || null,
      temperature: Number(step.temperature) || null,
      duration: Number(minutes) * 60 + Number(seconds) || null,
    }),
  ].join(" · ")

/** What it is about, then what each reading says. */
function describe(difference: Difference, draft: RecipeDraft) {
  const absent = m.second_reading_absent()
  switch (difference.kind) {
    case "field":
      return {
        label: fieldLabels[difference.field](),
        before: draft[difference.field].trim() || m.second_reading_empty(),
        after: difference.after,
      }
    case "ingredient":
      return {
        label: (difference.before ?? difference.after)?.name ?? "",
        before: difference.before ? ingredientText(difference.before) : absent,
        after: difference.after ? ingredientText(difference.after) : absent,
      }
    case "step": {
      const { before, after } = difference
      const index = draft.steps.findIndex(({ key }) => key === before?.key)
      return {
        label: before
          ? m.recipe_edit_step({ number: index + 1 })
          : m.recipe_edit_add_step(),
        before: before ? stepText(before) : absent,
        after: after ? stepText(after) : absent,
      }
    }
  }
}

/** Compares a second reading with the form. Each change is taken by hand. */
export function ReadingDifferences({
  draft,
  differences,
  model,
  toCheck,
  take,
  takeAll,
  undo,
  close,
}: {
  draft: RecipeDraft
  differences: Difference[]
  model: string
  toCheck: string[]
  take: (difference: Difference) => void
  takeAll: () => void
  /** After something was taken. */
  undo: (() => void) | null
  close: () => void
}) {
  const titleId = useId()
  const title = useRef<HTMLHeadingElement>(null)
  // The button that was used goes away with its row.
  const then = (action: () => void) => () => {
    action()
    title.current?.focus()
  }
  return (
    <section
      aria-labelledby={titleId}
      className="flex flex-col gap-3 rounded-2xl border border-border-soft bg-card px-4 py-3 text-sm"
    >
      <h2
        ref={title}
        id={titleId}
        tabIndex={-1}
        className="text-base font-semibold outline-none"
      >
        {m.second_reading_compare_title()}
      </h2>
      <p className="wrap-anywhere text-muted-foreground">
        {differences.length > 0
          ? m.second_reading_compare({ model })
          : m.second_reading_same({ model })}
      </p>
      {toCheck.length > 0 && (
        <div className="text-warning-ink">
          <p>{m.second_reading_unsure()}</p>
          <ul className="list-disc pl-5 wrap-anywhere">
            {toCheck.map((item, index) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: the list never changes, and two items can be the same.
              <li key={index}>{item}</li>
            ))}
          </ul>
        </div>
      )}
      <ul className="flex flex-col empty:hidden">
        {differences.map((difference, index) => {
          const { label, before, after } = describe(difference, draft)
          const removes = difference.kind !== "field" && !difference.after
          const action = removes
            ? m.second_reading_remove()
            : m.second_reading_take()
          return (
            <li
              // biome-ignore lint/suspicious/noArrayIndexKey: rows keep no state, and have no other name of their own.
              key={index}
              className="flex items-center gap-3 border-border-soft py-2 not-first:border-t"
            >
              <div className="min-w-0 flex-1 wrap-anywhere">
                <p className="font-medium">{label}</p>
                <p className="text-muted-foreground">
                  {m.second_reading_before({ text: before })}
                </p>
                <p>{m.second_reading_after({ text: after })}</p>
              </div>
              <Button
                type="button"
                variant="secondary"
                className="h-11 bg-primary-soft text-primary"
                aria-label={m.second_reading_named_action({ action, label })}
                onClick={then(() => take(difference))}
              >
                {action}
              </Button>
            </li>
          )
        })}
      </ul>
      <div aria-live="polite" className="empty:hidden">
        {undo && (
          <div className="flex items-center justify-between rounded-2xl bg-secondary pl-4">
            {m.second_reading_taken()}
            <Button
              type="button"
              variant="ghost"
              className="h-11 px-4 font-semibold text-primary"
              onClick={then(undo)}
            >
              {m.recipe_edit_undo()}
            </Button>
          </div>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        {differences.length > 1 && (
          <Button
            type="button"
            variant="secondary"
            className="h-11"
            onClick={then(takeAll)}
          >
            {m.second_reading_take_all()}
          </Button>
        )}
        <Button
          type="button"
          variant="secondary"
          className="h-11"
          onClick={close}
        >
          {m.second_reading_close()}
        </Button>
      </div>
    </section>
  )
}
