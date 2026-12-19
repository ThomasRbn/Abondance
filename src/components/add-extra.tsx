import { useId, useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import { FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select"
import { m } from "@/paraglide/messages"
import { parseQuantity } from "@/recipes/draft"
import { unitLabel } from "@/recipes/format"
import { hasNumber, limits } from "@/recipes/recipes.schema"
import { type Unit, units } from "@/recipes/units"
import type { ExtraInput } from "@/shopping/shopping.schema"

type Problem = { field: "name" | "quantity"; text: string }

/** Adds something that no recipe asked for, typed or picked from the habits. */
export function AddExtra({
  suggestions,
  busy,
  onAdd,
}: {
  suggestions: string[]
  busy: boolean
  /** Says whether it worked: if not, what was typed stays. */
  onAdd: (extra: ExtraInput) => Promise<boolean>
}) {
  const id = useId()
  const nameInput = useRef<HTMLInputElement>(null)
  const quantityInput = useRef<HTMLInputElement>(null)
  const [name, setName] = useState("")
  const [quantity, setQuantity] = useState("")
  const [unit, setUnit] = useState<Unit | "">("")
  const [problem, setProblem] = useState<Problem | null>(null)

  async function submit() {
    if (busy) return
    const amount = {
      quantity: quantity.trim() ? parseQuantity(quantity) : null,
      unit: unit || null,
    }
    if (!name.trim()) {
      setProblem({ field: "name", text: m.shopping_add_name_missing() })
      nameInput.current?.focus()
      return
    }
    if (quantity.trim() && amount.quantity === null) {
      setProblem({ field: "quantity", text: m.recipe_edit_error_quantity() })
      quantityInput.current?.focus()
      return
    }
    if (!hasNumber(amount)) {
      setProblem({
        field: "quantity",
        text: m.recipe_edit_error_quantity_missing(),
      })
      quantityInput.current?.focus()
      return
    }
    setProblem(null)
    if (!(await onAdd({ name: name.trim(), ...amount }))) return
    setName("")
    setQuantity("")
    setUnit("")
    // Ready for the next one.
    nameInput.current?.focus()
  }

  const invalid = (field: Problem["field"]) =>
    problem?.field === field && {
      "aria-invalid": true,
      "aria-describedby": `${id}-problem`,
    }
  return (
    <form
      noValidate
      aria-label={m.shopping_add_title()}
      className="flex flex-col gap-3 rounded-2xl border border-border-soft bg-card p-4"
      onSubmit={(event) => {
        event.preventDefault()
        void submit()
      }}
    >
      <div className="flex flex-col gap-1">
        <FieldLabel htmlFor={`${id}-name`}>{m.shopping_add_title()}</FieldLabel>
        <Input
          ref={nameInput}
          id={`${id}-name`}
          value={name}
          maxLength={limits.ingredientName}
          autoComplete="off"
          enterKeyHint="done"
          {...invalid("name")}
          onChange={(event) => setName(event.target.value)}
        />
      </div>
      <div className="flex items-end gap-2">
        <div className="flex w-20 shrink-0 flex-col gap-1">
          <FieldLabel
            htmlFor={`${id}-quantity`}
            className="text-xs text-muted-foreground"
          >
            {m.recipe_edit_quantity_label()}
          </FieldLabel>
          <Input
            ref={quantityInput}
            id={`${id}-quantity`}
            value={quantity}
            maxLength={20}
            autoComplete="off"
            {...invalid("quantity")}
            onChange={(event) => setQuantity(event.target.value)}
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
            value={unit}
            onChange={(event) =>
              setUnit(units.find((known) => known === event.target.value) ?? "")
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
        <Button type="submit" className="h-11 px-5" aria-disabled={busy}>
          {m.shopping_add()}
        </Button>
      </div>
      <p
        id={`${id}-problem`}
        aria-live="polite"
        className="text-sm text-destructive empty:hidden"
      >
        {problem?.text}
      </p>
      {suggestions.length > 0 && (
        <div className="flex flex-col gap-1">
          <p id={`${id}-often`} className="text-xs text-muted-foreground">
            {m.shopping_often()}
          </p>
          <ul
            aria-labelledby={`${id}-often`}
            className="flex flex-wrap gap-2 text-sm"
          >
            {suggestions.map((suggestion) => (
              <li key={suggestion} className="max-w-full">
                <Button
                  type="button"
                  variant="outline"
                  className="h-auto min-h-11 max-w-full text-left wrap-anywhere whitespace-normal"
                  aria-label={m.shopping_add_named({ name: suggestion })}
                  aria-disabled={busy}
                  onClick={() => {
                    if (busy) return
                    void onAdd({ name: suggestion, quantity: null, unit: null })
                  }}
                >
                  {suggestion}
                </Button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </form>
  )
}
