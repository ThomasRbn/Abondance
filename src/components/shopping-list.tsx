import { CaretDownIcon } from "@phosphor-icons/react"
import { Link } from "@tanstack/react-router"
import { useEffect, useId, useRef, useState } from "react"
import { AddExtra } from "@/components/add-extra"
import { Button } from "@/components/ui/button"
import { aisleLabel } from "@/ingredients/format"
import type { Formatter } from "@/lib/regional"
import { m } from "@/paraglide/messages"
import { formatQuantity } from "@/recipes/format"
import { byAisle, type Extra, type ShoppingItem } from "@/shopping/list"
import type { ExtraInput } from "@/shopping/shopping.schema"

export type ShoppingActions = {
  setToBuy: (ingredientId: string, toBuy: boolean) => Promise<unknown>
  setStaple: (ingredientId: string, staple: boolean) => Promise<unknown>
  addExtra: (extra: ExtraInput) => Promise<unknown>
  removeExtra: (id: string) => Promise<unknown>
  refresh: () => Promise<void>
}

type Notice = { text: string; removed?: Extra }

/** Where an item goes after an action. */
type Place = Pick<ShoppingItem, "key" | "toCheck">

/** What to add by hand, the staples to check, then what to buy, aisle by aisle. */
export function ShoppingList({
  items,
  suggestions,
  format,
  actions,
}: {
  items: ShoppingItem[]
  /** Names often added by hand. */
  suggestions: string[]
  format: Formatter
  actions: ShoppingActions
}) {
  const checkId = useId()
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const [notice, setNotice] = useState<Notice | null>(null)
  const top = useRef<HTMLDivElement>(null)
  const status = useRef<HTMLDivElement>(null)
  const toCheck = items.filter((item) => item.toCheck)

  // The item moves, with its button: the keyboard's place follows it.
  const [place, setPlace] = useState<Place | null>(null)
  const isThere = items.some(
    ({ key, toCheck }) => key === place?.key && toCheck === place.toCheck
  )
  useEffect(() => {
    if (!place || !isThere) return
    setPlace(null)
    // Someone who went elsewhere in the meantime stays there.
    if (document.activeElement !== top.current) return
    const buttons = top.current?.querySelectorAll<HTMLElement>("[data-item]")
    for (const button of buttons ?? []) {
      if (button.dataset.item === place.key) button.focus()
    }
  }, [place, isThere])

  // What was pressed is gone: "Undo" comes next.
  useEffect(() => {
    if (notice?.removed && document.activeElement === top.current) {
      status.current?.focus()
    }
  }, [notice])

  async function run(
    action: () => Promise<unknown>,
    done: { notice?: Notice; place?: Place }
  ): Promise<boolean> {
    if (busy) return false
    setBusy(true)
    setFailed(false)
    setNotice(null)
    setPlace(null)
    const pressed = document.activeElement
    try {
      await action()
      await actions.refresh()
      // Someone who went elsewhere in the meantime stays there.
      if ([pressed, document.body].includes(document.activeElement)) {
        top.current?.focus({ preventScroll: true })
      }
      setNotice(done.notice ?? null)
      setPlace(done.place ?? null)
      return true
    } catch {
      setFailed(true)
      return false
    } finally {
      setBusy(false)
    }
  }

  const add = (extra: ExtraInput) =>
    run(() => actions.addExtra(extra), {
      notice: { text: m.shopping_added({ name: extra.name }) },
    })
  const removed = notice?.removed

  return (
    <div ref={top} tabIndex={-1} className="flex flex-col gap-6 outline-none">
      <p role="alert" className="text-sm text-destructive empty:hidden">
        {failed && m.week_failed()}
      </p>
      <AddExtra suggestions={suggestions} busy={busy} onAdd={add} />
      <div
        ref={status}
        role="status"
        tabIndex={-1}
        className="outline-none empty:hidden"
      >
        {notice && (
          <div className="flex items-center gap-2 rounded-2xl bg-secondary px-4 py-1.5">
            <p className="flex min-h-11 min-w-0 flex-1 items-center wrap-anywhere">
              {notice.text}
            </p>
            {removed && (
              <Button
                variant="ghost"
                className="h-11 font-semibold text-primary"
                aria-disabled={busy}
                onClick={() => {
                  const { name, quantity, unit } = removed
                  void add({ name, quantity, unit, isAgain: true })
                }}
              >
                {m.week_undo()}
              </Button>
            )}
          </div>
        )}
      </div>
      {toCheck.length > 0 && (
        <section
          aria-labelledby={checkId}
          className="flex flex-col rounded-2xl bg-warning-soft px-4 pt-3 pb-1 text-warning-ink"
        >
          <h2 id={checkId} className="font-semibold">
            {m.shopping_check_title()}
          </h2>
          <p className="text-sm">{m.shopping_check_description()}</p>
          <ul>
            {toCheck.map((item) => (
              <li
                key={item.key}
                className="flex items-center gap-3 border-warning-ink/15 py-2 text-[15px] not-first:border-t"
              >
                <span className="min-w-0 flex-1 font-medium wrap-anywhere">
                  {item.name}
                </span>
                <span className="text-right text-sm">
                  {totalLabel(item, format)}
                </span>
                <Button
                  variant="outline"
                  className="h-11 text-foreground"
                  data-item={item.key}
                  aria-label={m.shopping_buy_named({ name: item.name })}
                  aria-disabled={busy}
                  onClick={() => {
                    const { ingredientId } = item
                    if (ingredientId) {
                      void run(() => actions.setToBuy(ingredientId, true), {
                        place: { key: item.key, toCheck: false },
                      })
                    }
                  }}
                >
                  {m.shopping_buy()}
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {byAisle(items.filter((item) => !item.toCheck)).map((group) => (
        <AisleSection
          key={group.aisle ?? ""}
          name={group.aisle ? aisleLabel(group.aisle) : m.ingredients_unfiled()}
        >
          {group.items.map((item) => (
            <Item
              key={item.key}
              item={item}
              format={format}
              busy={busy}
              onAsk={(ingredientId) =>
                void run(
                  () =>
                    item.staple
                      ? actions.setToBuy(ingredientId, false)
                      : actions.setStaple(ingredientId, true),
                  { place: { key: item.key, toCheck: true } }
                )
              }
              onRemove={(extra) =>
                void run(() => actions.removeExtra(extra.id), {
                  notice: {
                    text: m.shopping_removed({ name: extra.name }),
                    removed: extra,
                  },
                })
              }
            />
          ))}
        </AisleSection>
      ))}
    </div>
  )
}

function AisleSection({
  name,
  children,
}: {
  name: string
  children: React.ReactNode
}) {
  const id = useId()
  return (
    <section aria-labelledby={id} className="flex flex-col gap-2">
      <h2
        id={id}
        className="text-[13px] font-semibold tracking-[0.06em] text-muted-foreground uppercase"
      >
        {name}
      </h2>
      <ul className="divide-y divide-border-soft rounded-2xl border border-border-soft bg-card px-4">
        {children}
      </ul>
    </section>
  )
}

/** Opens to show the meals that need it, and to leave it at home. */
function Item({
  item,
  format,
  busy,
  onAsk,
  onRemove,
}: {
  item: ShoppingItem
  format: Formatter
  busy: boolean
  onAsk: (ingredientId: string) => void
  onRemove: (extra: Extra) => void
}) {
  const { ingredientId } = item
  return (
    <li>
      <details className="group">
        <summary
          data-item={item.key}
          className="flex min-h-12 cursor-pointer list-none items-center gap-3 rounded-lg py-2 text-[15px] outline-none focus-visible:ring-3 focus-visible:ring-ring/30 [&::-webkit-details-marker]:hidden"
        >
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
              <span className="min-w-0 flex-1">{m.shopping_by_hand()}</span>
              <span className="shrink-0">{formatQuantity(extra, format)}</span>
              <Button
                variant="ghost"
                className="-mr-3 h-11 text-primary"
                aria-label={m.recipe_edit_remove({ row: extra.name })}
                aria-disabled={busy}
                onClick={() => onRemove(extra)}
              >
                {m.week_remove()}
              </Button>
            </li>
          ))}
        </ul>
        {/* Added by hand, it is bought whatever is left at home. */}
        {ingredientId && item.extras.length === 0 && (
          <Button
            variant="ghost"
            className="mb-2 -ml-3 h-11 text-primary"
            aria-disabled={busy}
            onClick={() => onAsk(ingredientId)}
          >
            {item.staple ? m.shopping_have() : m.shopping_staple()}
          </Button>
        )}
      </details>
    </li>
  )
}

/** "350 g + 2", and whether more is needed without saying how much. */
function totalLabel({ amounts, vague, uses }: ShoppingItem, format: Formatter) {
  const known = amounts.map((amount) => formatQuantity(amount, format))
  if (!vague) return known.join(" + ")
  return known.length > 0
    ? m.shopping_at_least({ amount: known.join(" + ") })
    : // "Bin bags" says enough.
      uses.length > 0 && m.shopping_no_amount()
}
