import { useId, useRef, useState } from "react"
import {
  LocationField,
  parseStock,
  StockFields,
  stockDraftOf,
} from "@/components/stock-fields"
import { Button } from "@/components/ui/button"
import { FieldError, FieldLabel } from "@/components/ui/field"
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select"
import type { Formatter } from "@/lib/regional"
import { amountLabel, locationLabels } from "@/pantry/labels"
import type { Purchase, PutAwayInput } from "@/pantry/pantry.schema"
import { m } from "@/paraglide/messages"

const outcomes = {
  keep: m.put_away_keep,
  missing: m.put_away_missing,
  ignore: m.put_away_ignore,
}
type Outcome = keyof typeof outcomes
const outcomeNames = ["keep", "missing", "ignore"] as const

const draftOf = (purchase: Purchase, format: Formatter) => ({
  outcome: "keep" as Outcome,
  location: purchase.location,
  stock: stockDraftOf(purchase.amount, format),
})
type Draft = ReturnType<typeof draftOf>

/** What was bought, ready to be put away with one tap. */
export function PutAway({
  purchases,
  format,
  onSave,
}: {
  purchases: Purchase[]
  format: Formatter
  onSave: (inputs: PutAwayInput) => Promise<unknown>
}) {
  const [drafts, setDrafts] = useState<Record<string, Draft>>({})
  const [open, setOpen] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const [wrong, setWrong] = useState<string | null>(null)

  async function save(inputs: PutAwayInput) {
    if (busy) return
    setBusy(true)
    setFailed(false)
    try {
      await onSave(inputs)
    } catch {
      setFailed(true)
    }
    setBusy(false)
  }

  function putAll() {
    const inputs: PutAwayInput = []
    for (const purchase of purchases) {
      const { id } = purchase
      const draft = drafts[id] ?? draftOf(purchase, format)
      if (draft.outcome !== "keep") {
        inputs.push({ id, outcome: draft.outcome })
        continue
      }
      const parsed = parseStock(draft.stock)
      if ("problem" in parsed) {
        setOpen(id)
        setWrong(id)
        return
      }
      const { location } = draft
      inputs.push({ id, outcome: "keep", location, ...parsed })
    }
    setWrong(null)
    void save(inputs)
  }

  return (
    <div className="flex flex-col gap-4">
      <ul className="divide-y divide-border-soft rounded-2xl border border-border-soft bg-card px-4">
        {purchases.map((purchase) => (
          <PurchaseRow
            key={purchase.id}
            purchase={purchase}
            draft={drafts[purchase.id] ?? draftOf(purchase, format)}
            format={format}
            isOpen={open === purchase.id}
            isWrong={wrong === purchase.id}
            onToggle={() =>
              setOpen((id) => (id === purchase.id ? null : purchase.id))
            }
            onChange={(draft) =>
              setDrafts((all) => ({ ...all, [purchase.id]: draft }))
            }
          />
        ))}
      </ul>
      {failed && <FieldError>{m.week_failed()}</FieldError>}
      <Button className="h-13" aria-disabled={busy} onClick={putAll}>
        {m.put_away_all()}
      </Button>
      <Button
        variant="ghost"
        className="h-11 text-muted-foreground"
        aria-disabled={busy}
        onClick={() =>
          void save(purchases.map(({ id }) => ({ id, outcome: "ignore" })))
        }
      >
        {m.put_away_ignore_all()}
      </Button>
    </div>
  )
}

function PurchaseRow({
  purchase: { name, product },
  draft,
  format,
  isOpen,
  isWrong,
  onToggle,
  onChange,
}: {
  purchase: Purchase
  draft: Draft
  format: Formatter
  isOpen: boolean
  isWrong: boolean
  onToggle: () => void
  onChange: (draft: Draft) => void
}) {
  const id = useId()
  const quantity = useRef<HTMLInputElement>(null)
  const parsed = parseStock(draft.stock)
  const problem = isWrong && "problem" in parsed ? parsed.problem : null
  const summary =
    draft.outcome !== "keep"
      ? outcomes[draft.outcome]()
      : [
          "amount" in parsed && amountLabel(parsed.amount, format),
          locationLabels[draft.location](),
        ]
          .filter(Boolean)
          .join(" · ")
  return (
    <li aria-label={name} className="flex flex-col py-1.5">
      <button
        type="button"
        aria-expanded={isOpen}
        aria-controls={isOpen ? `${id}-form` : undefined}
        aria-label={m.pantry_correct_named({ name })}
        aria-describedby={`${id}-summary`}
        className="flex min-h-12 cursor-pointer flex-col justify-center rounded-lg text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/30"
        onClick={onToggle}
      >
        <span className="max-w-full text-[15px] font-medium wrap-anywhere">
          {name}
        </span>
        <span
          id={`${id}-summary`}
          className="max-w-full text-sm wrap-anywhere text-muted-foreground"
        >
          {summary}
          {product && <span className="block">{product}</span>}
        </span>
      </button>
      {isOpen && (
        <div id={`${id}-form`} className="grid grid-cols-2 gap-2 pt-1 pb-2">
          <div className="col-span-full flex min-w-0 flex-col gap-1">
            <FieldLabel
              htmlFor={`${id}-outcome`}
              className="text-xs text-muted-foreground"
            >
              {m.put_away_outcome()}
            </FieldLabel>
            <NativeSelect
              id={`${id}-outcome`}
              className="w-full"
              value={draft.outcome}
              onChange={(event) =>
                onChange({
                  ...draft,
                  outcome:
                    outcomeNames.find((name) => name === event.target.value) ??
                    "keep",
                })
              }
            >
              {outcomeNames.map((outcome) => (
                <NativeSelectOption key={outcome} value={outcome}>
                  {outcomes[outcome]()}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </div>
          {draft.outcome === "keep" && (
            <>
              <LocationField
                id={id}
                value={draft.location}
                onChange={(location) =>
                  location && onChange({ ...draft, location })
                }
              />
              <StockFields
                id={id}
                ref={quantity}
                draft={draft.stock}
                onChange={(stock) => onChange({ ...draft, stock })}
                problemId={problem ? `${id}-problem` : undefined}
              />
            </>
          )}
          <p
            id={`${id}-problem`}
            aria-live="polite"
            className="col-span-full text-sm text-destructive empty:hidden"
          >
            {problem}
          </p>
        </div>
      )}
    </li>
  )
}
