import { useId, useState } from "react"
import { totalLabel } from "@/components/shopping-item"
import { Button } from "@/components/ui/button"
import type { Formatter } from "@/lib/regional"
import type { StockAnswer } from "@/pantry/names"
import { m } from "@/paraglide/messages"
import type { ShoppingItem } from "@/shopping/list"

const answers: { answer: StockAnswer; label: () => string }[] = [
  { answer: "have", label: m.shopping_card_have },
  { answer: "not_enough", label: m.shopping_card_not_enough },
  { answer: "none", label: m.shopping_card_none },
]

/** Asks what is at home, one item at a time. Nobody has to answer. */
export function StockCards({
  items,
  format,
  busy,
  onAnswer,
}: {
  /** Those that nobody knows about. */
  items: ShoppingItem[]
  format: Formatter
  busy: boolean
  onAnswer: (item: ShoppingItem, answer: StockAnswer) => void
}) {
  const id = useId()
  // The last one put off comes back last.
  const [later, setLater] = useState<string[]>([])
  const [item] = items.toSorted(
    (a, b) => later.indexOf(a.key) - later.indexOf(b.key)
  )
  if (!item) return null
  return (
    <section
      aria-labelledby={id}
      className="flex flex-col gap-3 rounded-2xl border border-border-soft bg-card px-4 py-3"
    >
      <div className="flex items-baseline justify-between gap-3">
        <h2 id={id} className="font-semibold">
          {m.shopping_card_title()}
        </h2>
        <span className="shrink-0 text-sm text-muted-foreground">
          {items.length === 1
            ? m.shopping_card_count_one()
            : m.shopping_card_count_other({ count: items.length })}
        </span>
      </div>
      <p
        aria-live="polite"
        className="flex items-baseline justify-between gap-3 text-lg font-semibold"
      >
        <span className="min-w-0 wrap-anywhere">{item.name}</span>
        <span className="max-w-1/2 text-right">{totalLabel(item, format)}</span>
      </p>
      <div className="grid grid-cols-3 gap-2">
        {answers.map(({ answer, label }) => (
          <Button
            key={answer}
            variant="outline"
            className="h-12 px-2"
            aria-label={m.shopping_card_named({
              answer: label(),
              name: item.name,
            })}
            aria-disabled={busy}
            onClick={() => onAnswer(item, answer)}
          >
            {label()}
          </Button>
        ))}
      </div>
      <div className="flex items-center justify-between gap-3">
        <p className="min-w-0 text-sm text-muted-foreground">
          {m.shopping_card_hint()}
        </p>
        {items.length > 1 && (
          <Button
            variant="ghost"
            className="-mr-3 h-11 text-primary"
            onClick={() =>
              setLater((keys) => [
                ...keys.filter((key) => key !== item.key),
                item.key,
              ])
            }
          >
            {m.shopping_card_later()}
          </Button>
        )}
      </div>
    </section>
  )
}
