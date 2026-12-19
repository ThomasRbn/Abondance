import { CaretDownIcon } from "@phosphor-icons/react"
import { Link } from "@tanstack/react-router"
import type { Formatter } from "@/lib/regional"
import { m } from "@/paraglide/messages"
import { formatQuantity } from "@/recipes/format"
import type { ShoppingItem } from "@/shopping/list"

/** What to buy. Each item opens to show the meals that need it. */
export function ShoppingList({
  items,
  format,
}: {
  items: ShoppingItem[]
  format: Formatter
}) {
  return (
    <ul className="divide-y divide-border-soft rounded-2xl border border-border-soft bg-card px-4">
      {items.map((item) => (
        <li key={item.key}>
          <details className="group">
            <summary className="flex min-h-12 cursor-pointer list-none items-center gap-3 rounded-lg py-2 text-[15px] outline-none focus-visible:ring-3 focus-visible:ring-ring/30 [&::-webkit-details-marker]:hidden">
              <span className="min-w-0 flex-1 font-medium wrap-anywhere">
                {item.name}
              </span>
              <span className="max-w-1/2 text-right font-semibold">
                {totalLabel(item, format)}
              </span>
              <CaretDownIcon
                aria-hidden="true"
                className="size-4 shrink-0 text-muted-foreground group-open:rotate-180"
              />
            </summary>
            <ul className="pb-2">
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
                    <span className="shrink-0">
                      {formatQuantity(use, format)}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </details>
        </li>
      ))}
    </ul>
  )
}

/** "350 g + 2", and whether a recipe needs more without saying how much. */
function totalLabel({ amounts, vague }: ShoppingItem, format: Formatter) {
  const known = amounts.map((amount) => formatQuantity(amount, format))
  if (!vague) return known.join(" + ")
  return known.length > 0
    ? m.shopping_at_least({ amount: known.join(" + ") })
    : m.shopping_no_amount()
}
