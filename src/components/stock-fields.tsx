import type { Ref } from "react"
import {
  type AmountDraft,
  AmountFields,
  emptyAmount,
  parseAmount,
} from "@/components/amount-fields"
import { FieldLabel } from "@/components/ui/field"
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select"
import type { Formatter } from "@/lib/regional"
import { levelLabels, locationLabels } from "@/pantry/labels"
import { type Level, type Location, levels, locations } from "@/pantry/names"
import type { StockAmount } from "@/pantry/pantry.schema"
import { m } from "@/paraglide/messages"

/** What is left, as typed. */
export type StockDraft = { level: Level | "exact"; exact: AmountDraft }

export const newStock: StockDraft = { level: "full", exact: emptyAmount }

export const stockDraftOf = (
  amount: StockAmount,
  format: Formatter
): StockDraft =>
  amount.tracking === "approximate"
    ? { level: amount.level, exact: emptyAmount }
    : {
        level: "exact",
        exact: {
          quantity: String(amount.quantity).replace(
            ".",
            format.number(0.5).includes(",") ? "," : "."
          ),
          unit: amount.unit ?? "",
        },
      }

/** The amount, or what is wrong with it. */
export function parseStock({
  level,
  exact,
}: StockDraft): { amount: StockAmount } | { problem: string } {
  if (level !== "exact") return { amount: { tracking: "approximate", level } }
  const parsed = parseAmount(exact)
  if (!parsed.ok) return { problem: parsed.problem }
  const { quantity, unit } = parsed.amount
  return quantity === null
    ? { problem: m.recipe_edit_error_quantity_missing() }
    : { amount: { tracking: "exact", quantity, unit } }
}

/** How much is left: a word, or a quantity for those who measure. */
export function StockFields({
  id,
  draft,
  onChange,
  problemId,
  ref,
}: {
  id: string
  draft: StockDraft
  onChange: (draft: StockDraft) => void
  problemId?: string | undefined
  /** The quantity. */
  ref?: Ref<HTMLInputElement>
}) {
  return (
    <>
      <div className="flex min-w-0 flex-col gap-1">
        <FieldLabel
          htmlFor={`${id}-level`}
          className="text-xs text-muted-foreground"
        >
          {m.pantry_level_label()}
        </FieldLabel>
        <NativeSelect
          id={`${id}-level`}
          className="w-full"
          value={draft.level}
          onChange={(event) =>
            onChange({
              ...draft,
              level:
                levels.find((level) => level === event.target.value) ?? "exact",
            })
          }
        >
          {levels.map((level) => (
            <NativeSelectOption key={level} value={level}>
              {levelLabels[level]()}
            </NativeSelectOption>
          ))}
          <NativeSelectOption value="exact">
            {m.pantry_exact()}
          </NativeSelectOption>
        </NativeSelect>
      </div>
      {draft.level === "exact" && (
        <div className="col-span-full flex items-end gap-2">
          <AmountFields
            id={id}
            ref={ref}
            draft={draft.exact}
            onChange={(exact) => onChange({ ...draft, exact })}
            problemId={problemId}
          />
        </div>
      )}
    </>
  )
}

export function LocationField({
  id,
  value,
  onChange,
  canGuess = false,
}: {
  id: string
  /** Null for the usual one. */
  value: Location | null
  onChange: (location: Location | null) => void
  canGuess?: boolean
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <FieldLabel
        htmlFor={`${id}-location`}
        className="text-xs text-muted-foreground"
      >
        {m.pantry_location_label()}
      </FieldLabel>
      <NativeSelect
        id={`${id}-location`}
        className="w-full"
        value={value ?? ""}
        onChange={(event) =>
          onChange(
            locations.find((location) => location === event.target.value) ??
              null
          )
        }
      >
        {canGuess && (
          <NativeSelectOption value="">
            {m.pantry_location_usual()}
          </NativeSelectOption>
        )}
        {locations.map((location) => (
          <NativeSelectOption key={location} value={location}>
            {locationLabels[location]()}
          </NativeSelectOption>
        ))}
      </NativeSelect>
    </div>
  )
}
