import { useId, useRef, useState } from "react"
import {
  AmountFields,
  emptyAmount,
  parseAmount,
} from "@/components/amount-fields"
import { Button } from "@/components/ui/button"
import { FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { m } from "@/paraglide/messages"
import { limits } from "@/recipes/recipes.schema"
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
  const [amount, setAmount] = useState(emptyAmount)
  const [problem, setProblem] = useState<Problem | null>(null)

  async function submit() {
    if (busy) return
    if (!name.trim()) {
      setProblem({ field: "name", text: m.shopping_add_name_missing() })
      nameInput.current?.focus()
      return
    }
    const parsed = parseAmount(amount)
    if (!parsed.ok) {
      setProblem({ field: "quantity", text: parsed.problem })
      quantityInput.current?.focus()
      return
    }
    setProblem(null)
    if (!(await onAdd({ name: name.trim(), ...parsed.amount }))) return
    setName("")
    setAmount(emptyAmount)
    // Ready for the next one.
    nameInput.current?.focus()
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
          aria-invalid={problem?.field === "name" ? true : undefined}
          aria-describedby={
            problem?.field === "name" ? `${id}-problem` : undefined
          }
          onChange={(event) => setName(event.target.value)}
        />
      </div>
      <div className="flex items-end gap-2">
        <AmountFields
          id={id}
          ref={quantityInput}
          draft={amount}
          onChange={setAmount}
          problemId={
            problem?.field === "quantity" ? `${id}-problem` : undefined
          }
        />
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
