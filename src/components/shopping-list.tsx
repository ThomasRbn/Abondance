import { useEffect, useId, useRef, useState } from "react"
import { AddExtra } from "@/components/add-extra"
import { FinishShopping } from "@/components/finish-shopping"
import { ShoppingItemRow, totalLabel } from "@/components/shopping-item"
import { Button } from "@/components/ui/button"
import { aisleLabel } from "@/ingredients/format"
import type { Formatter } from "@/lib/regional"
import { m } from "@/paraglide/messages"
import {
  amountKey,
  byAisle,
  leftovers,
  type ShoppingItem,
} from "@/shopping/list"
import type { EditInput, ExtraInput } from "@/shopping/shopping.schema"

export type ShoppingActions = {
  setToBuy: (ingredientId: string, toBuy: boolean) => Promise<unknown>
  setStaple: (ingredientId: string, staple: boolean) => Promise<unknown>
  addExtra: (extra: ExtraInput) => Promise<unknown>
  removeExtra: (id: string) => Promise<unknown>
  edit: (edit: EditInput) => Promise<unknown>
  finish: () => Promise<unknown>
  refresh: () => Promise<void>
}

type Notice = { text: string; undo?: () => void }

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
  const listed = items.filter((item) => !item.isRemoved)
  const removed = items.filter((item) => item.isRemoved)
  const toCheck = listed.filter((item) => item.toCheck)

  // People check off faster than the server answers: each tap shows at once,
  // and they are sent one after the other.
  const [ticks, setTicks] = useState<Record<string, boolean>>({})
  const queue = useRef(Promise.resolve())
  const isChecked = (item: ShoppingItem) => ticks[item.key] ?? item.isChecked
  function check(item: ShoppingItem, next: boolean) {
    const { key, name } = item
    setTicks((all) => ({ ...all, [key]: next }))
    setFailed(false)
    queue.current = queue.current.then(async () => {
      try {
        await actions.edit({
          name,
          change: next
            ? { type: "check", checkedFor: amountKey(item) }
            : { type: "uncheck" },
        })
        await actions.refresh()
      } catch {
        setFailed(true)
      }
      // Unless it was pressed again in the meantime.
      setTicks(({ [key]: last, ...others }) =>
        last === next || last === undefined
          ? others
          : { ...others, [key]: last }
      )
    })
  }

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
    if (notice?.undo && document.activeElement === top.current) {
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
      await queue.current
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
  const restore = (item: ShoppingItem) =>
    run(() => actions.edit({ name: item.name, change: { type: "restore" } }), {
      place: { key: item.key, toCheck: item.toCheck },
    })
  const left = new Set(
    leftovers(
      listed.map((item) => ({ ...item, isChecked: isChecked(item) }))
    ).map(({ name }) => name)
  ).size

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
            {notice.undo && (
              <Button
                variant="ghost"
                className="h-11 font-semibold text-primary"
                aria-disabled={busy}
                onClick={notice.undo}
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
      {byAisle(listed.filter((item) => !item.toCheck)).map((group) => (
        <AisleSection
          key={group.aisle ?? ""}
          name={group.aisle ? aisleLabel(group.aisle) : m.ingredients_unfiled()}
        >
          {group.items.map((item) => (
            <ShoppingItemRow
              key={item.key}
              item={item}
              format={format}
              busy={busy}
              isChecked={isChecked(item)}
              onCheck={(next) => check(item, next)}
              onAsk={(ingredientId) =>
                void run(
                  () =>
                    item.staple
                      ? actions.setToBuy(ingredientId, false)
                      : actions.setStaple(ingredientId, true),
                  { place: { key: item.key, toCheck: true } }
                )
              }
              onRemoveExtra={({ id, name, quantity, unit }) =>
                void run(() => actions.removeExtra(id), {
                  notice: {
                    text: m.shopping_removed({ name }),
                    undo: () =>
                      void add({ name, quantity, unit, isAgain: true }),
                  },
                })
              }
              onRemove={() =>
                void run(
                  () =>
                    actions.edit({
                      name: item.name,
                      change: { type: "remove" },
                    }),
                  {
                    notice: {
                      text: m.shopping_removed({ name: item.name }),
                      undo: () => void restore(item),
                    },
                  }
                )
              }
              onCorrect={(amount) =>
                run(
                  () =>
                    actions.edit({
                      name: item.name,
                      change: {
                        type: "correct",
                        amount:
                          amount && amount.quantity !== null
                            ? { quantity: amount.quantity, unit: amount.unit }
                            : null,
                      },
                    }),
                  { place: { key: item.key, toCheck: false } }
                )
              }
            />
          ))}
        </AisleSection>
      ))}
      {removed.length > 0 && (
        <AisleSection name={m.shopping_removed_title()}>
          {removed.map((item) => (
            <li key={item.key} className="flex min-h-12 items-center gap-3">
              <span className="min-w-0 flex-1 text-[15px] wrap-anywhere text-muted-foreground">
                {item.name}
              </span>
              <Button
                variant="ghost"
                className="-mr-3 h-11 text-primary"
                aria-label={m.shopping_restore_named({ name: item.name })}
                aria-disabled={busy}
                onClick={() => void restore(item)}
              >
                {m.shopping_restore()}
              </Button>
            </li>
          ))}
        </AisleSection>
      )}
      {items.length > 0 && (
        <FinishShopping
          left={left}
          onFinish={() =>
            run(() => actions.finish(), {
              notice: { text: m.shopping_finished() },
            })
          }
        />
      )}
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
