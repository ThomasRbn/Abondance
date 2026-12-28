import { CaretDownIcon } from "@phosphor-icons/react"
import { Link } from "@tanstack/react-router"
import { cn } from "cn"
import { useId, useRef, useState } from "react"
import { AmountFields, parseAmount } from "@/components/amount-fields"
import { Button } from "@/components/ui/button"
import type { Amount } from "@/ingredients/quantities"
import type { Formatter } from "@/lib/regional"
import { m } from "@/paraglide/messages"
import { formatQuantity } from "@/recipes/format"
import { type Extra, isCovered, type ShoppingItem } from "@/shopping/list"

/** "350 g + 2", and whether more is needed without saying how much. */
export function totalLabel(
  { amounts, vague, uses }: Pick<ShoppingItem, "amounts" | "vague" | "uses">,
  format: Formatter
) {
  const known = amounts.map((amount) => formatQuantity(amount, format))
  if (!vague) return known.join(" + ")
  return known.length > 0
    ? m.shopping_at_least({ amount: known.join(" + ") })
    : // "Bin bags" says enough.
      uses.length > 0 && m.shopping_no_amount()
}

/** What the meals take from the pantry. */
export const homeLabel = (amounts: Amount[], format: Formatter) =>
  amounts.map((amount) => formatQuantity(amount, format)).join(" + ")

/** Checked off with one tap. Opens to show what needs it, and to change it. */
export function ShoppingItemRow({
  item,
  format,
  busy,
  onCheck,
  onAsk,
  onRemoveExtra,
  onRemove,
  onCorrect,
  onBuyAfterAll,
}: {
  item: ShoppingItem
  format: Formatter
  busy: boolean
  onCheck: (isChecked: boolean) => void
  onAsk: (ingredientId: string) => void
  onRemoveExtra: (extra: Extra) => void
  onRemove: () => void
  /** Null for what was calculated. */
  onCorrect: (amount: Amount | null) => Promise<boolean>
  /** What was found at home is not there, or not enough. */
  onBuyAfterAll: () => void
}) {
  const { ingredientId, calculated } = item
  const [correcting, setCorrecting] = useState(false)
  const summary = useRef<HTMLElement>(null)

  /** The form is gone: back to what it was about. */
  function close() {
    setCorrecting(false)
    summary.current?.focus()
  }

  return (
    <li className="flex items-start gap-1">
      <label className="-ml-3 flex size-12 shrink-0 cursor-pointer items-center justify-center">
        <input
          type="checkbox"
          className="size-5 accent-primary"
          aria-label={m.shopping_bought({ name: item.name })}
          checked={item.isChecked}
          onChange={(event) => onCheck(event.target.checked)}
        />
      </label>
      <details className="group min-w-0 flex-1">
        <summary
          ref={summary}
          data-item={item.key}
          className={cn(
            "flex min-h-12 cursor-pointer list-none items-center gap-3 rounded-lg py-2 text-[15px] outline-none focus-visible:ring-3 focus-visible:ring-ring/30 [&::-webkit-details-marker]:hidden",
            item.isChecked && "text-muted-foreground line-through"
          )}
        >
          <span className="min-w-0 flex-1 font-medium wrap-anywhere">
            {item.name}
            {item.askedFor !== null && !item.isChecked && (
              <span className="block text-[13px] font-normal text-muted-foreground">
                {m.shopping_unverified()}
              </span>
            )}
          </span>
          <span className="max-w-1/2 text-right font-semibold">
            {totalLabel(item, format)}
          </span>
          <CaretDownIcon
            aria-hidden="true"
            className="size-4 shrink-0 text-muted-foreground group-open:rotate-180"
          />
        </summary>
        <ul>
          {item.uses.map((use, index) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: a recipe can name an ingredient twice, and the list never changes in place
            <li key={index}>
              <Link
                to="/recipes/$recipeId"
                params={{ recipeId: use.recipeId }}
                className="flex min-h-11 items-center justify-between gap-3 rounded-lg text-sm text-muted-foreground outline-none focus-visible:ring-3 focus-visible:ring-ring/30"
              >
                <span className="min-w-0 wrap-anywhere underline underline-offset-4">
                  {use.title}
                </span>
                <span className="shrink-0">{formatQuantity(use, format)}</span>
              </Link>
            </li>
          ))}
          {item.extras.map((extra) => (
            <li
              key={extra.id}
              className="flex min-h-11 items-center gap-3 text-sm text-muted-foreground"
            >
              <span className="min-w-0 flex-1">
                {extra.isLeftover
                  ? m.shopping_leftover()
                  : m.shopping_by_hand()}
              </span>
              <span className="shrink-0">{formatQuantity(extra, format)}</span>
              <Button
                variant="ghost"
                className="-mr-3 h-11 text-primary"
                aria-label={m.recipe_edit_remove({ row: extra.name })}
                aria-disabled={busy}
                onClick={() => onRemoveExtra(extra)}
              >
                {m.week_remove()}
              </Button>
            </li>
          ))}
          {(item.fromStock.length > 0 || item.answer === "have") && (
            <li className="flex min-h-11 items-center gap-3 text-sm text-muted-foreground">
              <span className="min-w-0 flex-1">{m.shopping_at_home()}</span>
              <span className="shrink-0">
                {homeLabel(item.fromStock, format)}
              </span>
              {item.answer === "have" && (
                <BuyAfterAll
                  name={item.name}
                  busy={busy}
                  onClick={onBuyAfterAll}
                />
              )}
            </li>
          )}
        </ul>
        {calculated && (
          <p className="flex min-h-11 items-center gap-3 text-sm text-muted-foreground">
            <span className="min-w-0 flex-1">
              {m.shopping_calculated({
                amount: isCovered(calculated)
                  ? m.shopping_calculated_nothing()
                  : totalLabel({ ...calculated, uses: item.uses }, format) ||
                    m.shopping_no_amount(),
              })}
            </span>
            <Button
              variant="ghost"
              className="-mr-3 h-11 text-primary"
              aria-label={m.shopping_recalculate_named({ name: item.name })}
              aria-disabled={busy}
              onClick={() => void onCorrect(null)}
            >
              {m.shopping_recalculate()}
            </Button>
          </p>
        )}
        {correcting ? (
          <CorrectForm
            item={item}
            format={format}
            busy={busy}
            onCancel={close}
            onCorrect={async (amount) => {
              if (await onCorrect(amount)) close()
            }}
          />
        ) : (
          <div className="-ml-3 flex flex-wrap pb-2">
            <Button
              variant="ghost"
              className="h-11 text-primary"
              aria-label={m.shopping_correct_named({ name: item.name })}
              onClick={() => setCorrecting(true)}
            >
              {m.shopping_correct()}
            </Button>
            {/* Added by hand alone, each line has its own button. */}
            {item.uses.length > 0 && (
              <Button
                variant="ghost"
                className="h-11 text-primary"
                aria-label={m.shopping_remove_named({ name: item.name })}
                aria-disabled={busy}
                onClick={onRemove}
              >
                {m.shopping_remove()}
              </Button>
            )}
            {/* Added by hand, it is bought whatever is left at home. */}
            {ingredientId && item.extras.length === 0 && (
              <Button
                variant="ghost"
                className="h-11 text-primary"
                aria-disabled={busy}
                onClick={() => onAsk(ingredientId)}
              >
                {item.staple ? m.shopping_have() : m.shopping_staple()}
              </Button>
            )}
          </div>
        )}
      </details>
    </li>
  )
}

/** Takes back "I have it". */
export function BuyAfterAll({
  name,
  busy,
  onClick,
}: {
  name: string
  busy: boolean
  onClick: () => void
}) {
  return (
    <Button
      variant="ghost"
      className="-mr-3 h-11 text-primary"
      aria-label={m.shopping_buy_named({ name })}
      aria-disabled={busy}
      onClick={onClick}
    >
      {m.shopping_buy()}
    </Button>
  )
}

/** Chooses another amount to buy. */
function CorrectForm({
  item,
  format,
  busy,
  onCancel,
  onCorrect,
}: {
  item: ShoppingItem
  format: Formatter
  busy: boolean
  onCancel: () => void
  onCorrect: (amount: Amount) => Promise<void>
}) {
  const id = useId()
  const input = useRef<HTMLInputElement>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [draft, setDraft] = useState(() => {
    // "200 g + 2" has no single amount to start from.
    const [amount, ...others] = item.amounts
    const single = others.length === 0 ? amount : undefined
    return {
      quantity:
        single?.quantity == null
          ? ""
          : String(single.quantity).replace(
              ".",
              format.number(0.5).includes(",") ? "," : "."
            ),
      unit: single?.unit ?? ("" as const),
    }
  })
  return (
    <form
      noValidate
      aria-label={m.shopping_correct_named({ name: item.name })}
      className="flex flex-col gap-2 pb-3"
      onSubmit={(event) => {
        event.preventDefault()
        if (busy) return
        const parsed = parseAmount(draft)
        if (parsed.ok && parsed.amount.quantity !== null) {
          setProblem(null)
          void onCorrect(parsed.amount)
          return
        }
        setProblem(parsed.ok ? m.recipe_edit_error_quantity() : parsed.problem)
        input.current?.focus()
      }}
    >
      <div className="flex items-end gap-2">
        <AmountFields
          id={id}
          // It was just asked for, with a button that is now gone.
          ref={(element) => {
            if (element && !input.current) element.focus()
            input.current = element
          }}
          draft={draft}
          onChange={setDraft}
          problemId={problem ? `${id}-problem` : undefined}
        />
      </div>
      <p
        id={`${id}-problem`}
        aria-live="polite"
        className="text-sm text-destructive empty:hidden"
      >
        {problem}
      </p>
      <div className="flex gap-2">
        <Button type="submit" className="h-11 px-5" aria-disabled={busy}>
          {m.week_save()}
        </Button>
        <Button
          type="button"
          variant="ghost"
          className="h-11"
          onClick={onCancel}
        >
          {m.shopping_cancel()}
        </Button>
      </div>
    </form>
  )
}
