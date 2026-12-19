import type { Ref } from "react"
import { FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select"
import type { Amount } from "@/ingredients/quantities"
import { m } from "@/paraglide/messages"
import { parseQuantity } from "@/recipes/draft"
import { unitLabel } from "@/recipes/format"
import { hasNumber } from "@/recipes/recipes.schema"
import { type Unit, units } from "@/recipes/units"

/** An amount as typed. */
export type AmountDraft = { quantity: string; unit: Unit | "" }

export const emptyAmount: AmountDraft = { quantity: "", unit: "" }

/** The amount, or what is wrong with it. */
export function parseAmount(
  draft: AmountDraft
): { ok: true; amount: Amount } | { ok: false; problem: string } {
  const isTyped = draft.quantity.trim() !== ""
  const amount = {
    quantity: isTyped ? parseQuantity(draft.quantity) : null,
    unit: draft.unit || null,
  }
  if (isTyped && amount.quantity === null) {
    return { ok: false, problem: m.recipe_edit_error_quantity() }
  }
  if (!hasNumber(amount)) {
    return { ok: false, problem: m.recipe_edit_error_quantity_missing() }
  }
  return { ok: true, amount }
}

/** A quantity and its unit, side by side. */
export function AmountFields({
  id,
  draft,
  onChange,
  problemId,
  ref,
}: {
  id: string
  draft: AmountDraft
  onChange: (draft: AmountDraft) => void
  /** The text that says what is wrong, if something is. */
  problemId?: string | undefined
  /** The quantity. */
  ref?: Ref<HTMLInputElement>
}) {
  return (
    <>
      <div className="flex w-20 shrink-0 flex-col gap-1">
        <FieldLabel
          htmlFor={`${id}-quantity`}
          className="text-xs text-muted-foreground"
        >
          {m.recipe_edit_quantity_label()}
        </FieldLabel>
        <Input
          ref={ref}
          id={`${id}-quantity`}
          value={draft.quantity}
          maxLength={20}
          autoComplete="off"
          aria-invalid={problemId ? true : undefined}
          aria-describedby={problemId}
          onChange={(event) =>
            onChange({ ...draft, quantity: event.target.value })
          }
        />
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <FieldLabel
          htmlFor={`${id}-unit`}
          className="text-xs text-muted-foreground"
        >
          {m.recipe_edit_unit_label()}
        </FieldLabel>
        <NativeSelect
          id={`${id}-unit`}
          className="w-full"
          value={draft.unit}
          onChange={(event) =>
            onChange({
              ...draft,
              unit: units.find((known) => known === event.target.value) ?? "",
            })
          }
        >
          <NativeSelectOption value="">
            {m.recipe_edit_unit_none()}
          </NativeSelectOption>
          {units.map((known) => (
            <NativeSelectOption key={known} value={known}>
              {unitLabel(known)}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      </div>
    </>
  )
}
