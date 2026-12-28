import { XIcon } from "@phosphor-icons/react"
import { useId, useRef, useState } from "react"
import {
  AmountFields,
  emptyAmount,
  parseAmount,
} from "@/components/amount-fields"
import { stockDraftOf } from "@/components/stock-fields"
import { Button } from "@/components/ui/button"
import { FieldLabel } from "@/components/ui/field"
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select"
import type { Formatter } from "@/lib/regional"
import { restockLabel } from "@/pantry/labels"
import type { Restock, RestockInput } from "@/pantry/pantry.schema"
import { m } from "@/paraglide/messages"

const kinds = {
  never: m.restock_never,
  almost_empty: m.restock_almost_empty,
  below: m.restock_below,
}
type Kind = keyof typeof kinds
const isKind = (value: string): value is Kind => value in kinds

/** Chooses when a product is suggested again. */
export function RestockForm({
  name,
  rule,
  format,
  busy,
  onSave,
}: {
  name: string
  rule: Restock | null
  format: Formatter
  busy: boolean
  onSave: (input: RestockInput) => Promise<boolean>
}) {
  const id = useId()
  const quantityInput = useRef<HTMLInputElement>(null)
  const [kind, setKind] = useState<Kind>(
    !rule ? "never" : rule.quantity === null ? "almost_empty" : "below"
  )
  const [amount, setAmount] = useState(() =>
    rule && rule.quantity !== null
      ? stockDraftOf(
          { tracking: "exact", quantity: rule.quantity, unit: rule.unit },
          format
        ).exact
      : emptyAmount
  )
  const [problem, setProblem] = useState<string | null>(null)

  function parseRule(): { rule: RestockInput["rule"] } | { problem: string } {
    if (kind === "never") return { rule: null }
    if (kind === "almost_empty") return { rule: { quantity: null, unit: null } }
    const parsed = parseAmount(amount)
    if (!parsed.ok) return { problem: parsed.problem }
    return parsed.amount.quantity === null
      ? { problem: m.recipe_edit_error_quantity_missing() }
      : { rule: parsed.amount }
  }

  return (
    <form
      noValidate
      aria-label={`${m.restock_label()} (${name})`}
      className="flex flex-col gap-2 border-t border-border-soft pt-3 pb-3"
      onSubmit={(event) => {
        event.preventDefault()
        if (busy) return
        const parsed = parseRule()
        if ("problem" in parsed) {
          setProblem(parsed.problem)
          quantityInput.current?.focus()
          return
        }
        setProblem(null)
        void onSave({ name, rule: parsed.rule })
      }}
    >
      <FieldLabel
        htmlFor={`${id}-kind`}
        className="text-xs text-muted-foreground"
      >
        {m.restock_label()}
      </FieldLabel>
      <NativeSelect
        id={`${id}-kind`}
        className="w-full"
        value={kind}
        onChange={({ target: { value } }) => {
          setProblem(null)
          if (isKind(value)) setKind(value)
        }}
      >
        {Object.entries(kinds).map(([value, label]) => (
          <NativeSelectOption key={value} value={value}>
            {label()}
          </NativeSelectOption>
        ))}
      </NativeSelect>
      {kind === "below" && (
        <div className="flex items-end gap-2">
          <AmountFields
            id={id}
            ref={quantityInput}
            draft={amount}
            onChange={setAmount}
            problemId={problem ? `${id}-problem` : undefined}
          />
        </div>
      )}
      <p
        id={`${id}-problem`}
        aria-live="polite"
        className="text-sm text-destructive empty:hidden"
      >
        {problem}
      </p>
      <Button
        type="submit"
        variant="outline"
        className="h-11 self-start px-5"
        aria-disabled={busy}
      >
        {m.restock_save()}
      </Button>
    </form>
  )
}

/** Every choice, also for what is finished and no longer in the pantry. */
export function RestockList({
  restock,
  format,
  busy,
  onRemove,
}: {
  restock: Restock[]
  format: Formatter
  busy: boolean
  onRemove: (name: string) => void
}) {
  const id = useId()
  if (restock.length === 0) return null
  return (
    <section aria-labelledby={id} className="flex flex-col gap-2">
      <h2
        id={id}
        className="text-[13px] font-semibold tracking-[0.06em] text-muted-foreground uppercase"
      >
        {m.restock_list_title()}
      </h2>
      <ul className="divide-y divide-border-soft rounded-2xl border border-border-soft bg-card px-4">
        {restock.map((rule) => (
          <li
            key={rule.name}
            className="flex min-h-14 items-center gap-2 py-1.5"
          >
            <div className="flex min-w-0 flex-1 flex-col">
              <span className="text-[15px] font-medium wrap-anywhere">
                {rule.name}
              </span>
              <span className="text-sm text-muted-foreground">
                {restockLabel(rule, format)}
              </span>
            </div>
            <Button
              variant="ghost"
              className="size-11"
              aria-label={m.restock_remove_named({ name: rule.name })}
              aria-disabled={busy}
              onClick={() => !busy && onRemove(rule.name)}
            >
              <XIcon aria-hidden="true" />
            </Button>
          </li>
        ))}
      </ul>
    </section>
  )
}

/** What is running out, above the list. Nobody has to answer. */
export function RestockSuggestions({
  names,
  busy,
  onAnswer,
}: {
  names: string[]
  busy: boolean
  onAnswer: (name: string, buy: boolean) => void
}) {
  const id = useId()
  if (names.length === 0) return null
  return (
    <section
      aria-labelledby={id}
      className="flex flex-col rounded-2xl border border-border-soft bg-card px-4 pt-3 pb-1"
    >
      <h2 id={id} className="font-semibold">
        {m.restock_title()}
      </h2>
      <p className="text-sm text-muted-foreground">{m.restock_hint()}</p>
      <ul className="divide-y divide-border-soft">
        {names.map((name) => (
          <li key={name} className="flex items-center gap-1 py-1.5">
            <span className="min-w-0 flex-1 text-[15px] font-medium wrap-anywhere">
              {name}
            </span>
            <Button
              variant="ghost"
              className="h-11 px-3"
              aria-label={m.restock_ignore_named({ name })}
              aria-disabled={busy}
              onClick={() => onAnswer(name, false)}
            >
              {m.restock_ignore()}
            </Button>
            <Button
              variant="outline"
              className="h-11 px-3 text-primary"
              aria-label={m.shopping_add_named({ name })}
              aria-disabled={busy}
              onClick={() => onAnswer(name, true)}
            >
              {m.shopping_add()}
            </Button>
          </li>
        ))}
      </ul>
    </section>
  )
}
