import { Link } from "@tanstack/react-router"
import { useEffect, useId, useRef, useState } from "react"
import { AddExtra } from "@/components/add-extra"
import { FinishShopping } from "@/components/finish-shopping"
import { RestockSuggestions } from "@/components/restock"
import {
  BuyAfterAll,
  homeLabel,
  ShoppingItemRow,
  totalLabel,
} from "@/components/shopping-item"
import { StockCards } from "@/components/stock-cards"
import { Button } from "@/components/ui/button"
import { aisleLabel } from "@/ingredients/format"
import type { Formatter } from "@/lib/regional"
import type { RestockAnswer } from "@/pantry/pantry.schema"
import { m } from "@/paraglide/messages"
import {
  byAisle,
  isCovered,
  leftovers,
  type ShoppingItem,
} from "@/shopping/list"
import type {
  AnswerInput,
  EditInput,
  ExtraInput,
} from "@/shopping/shopping.schema"

export type ShoppingActions = {
  setToBuy: (ingredientId: string, toBuy: boolean) => Promise<unknown>
  setStaple: (ingredientId: string, staple: boolean) => Promise<unknown>
  addExtra: (extra: ExtraInput) => Promise<unknown>
  /** Whether to buy what is running out. */
  answerRestock: (answer: RestockAnswer) => Promise<unknown>
  removeExtra: (id: string) => Promise<unknown>
  edit: (edit: EditInput) => Promise<unknown>
  /** What is at home. */
  answer: (answer: AnswerInput) => Promise<unknown>
  undoAnswer: (name: string) => Promise<unknown>
  /** Shows at once, and is sent when it can be. */
  check: (item: ShoppingItem, isChecked: boolean) => void
  finish: () => Promise<unknown>
  refresh: () => Promise<unknown>
}

type Notice = { text: string; undo?: () => void }

/** Where an item goes after an action. */
type Place = Pick<ShoppingItem, "key" | "toCheck">

/** What to add by hand, the staples to check, then what to buy, aisle by aisle. */
export function ShoppingList({
  items,
  suggestions,
  restock,
  format,
  actions,
}: {
  items: ShoppingItem[]
  /** Names often added by hand. */
  suggestions: string[]
  /** Names of what is running out at home. */
  restock: string[]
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
  const covered = listed.filter(isCovered)
  const wanted = listed.filter((item) => !item.toCheck && !isCovered(item))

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
    done: {
      notice?: Notice
      place?: Place
      /** The same button is for the next item. */
      staysThere?: boolean
    }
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
      const staysThere = done.staysThere && pressed?.isConnected
      if (
        !staysThere &&
        [pressed, document.body].includes(document.activeElement)
      ) {
        top.current?.focus({ preventScroll: true })
      }
      setNotice(done.notice ?? null)
      setPlace(done.place ?? null)
      return true
    } catch {
      setFailed(true)
      // Says so when the device is offline.
      void actions.refresh()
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
  const buyAfterAll = ({ key, name }: ShoppingItem) =>
    run(() => actions.undoAnswer(name), { place: { key, toCheck: false } })
  const left = new Set(leftovers(listed).map(({ name }) => name)).size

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
      <RestockSuggestions
        names={restock}
        busy={busy}
        onAnswer={(name, buy) =>
          void run(() => actions.answerRestock({ name, buy }), {
            notice: {
              text: buy
                ? m.shopping_added({ name })
                : m.restock_ignored({ name }),
            },
          })
        }
      />
      <StockCards
        items={wanted.filter(
          (item) => item.askedFor !== null && !item.isChecked
        )}
        format={format}
        busy={busy}
        onAnswer={(item, answer) => {
          const { name, askedFor } = item
          if (askedFor === null) return
          void run(() => actions.answer({ name, answer, askedFor }), {
            staysThere: true,
            notice: {
              text: m.shopping_card_noted({ name }),
              undo: () => void buyAfterAll(item),
            },
          })
        }}
      />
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
      {byAisle(wanted).map((group) => (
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
              onCheck={(next) => actions.check(item, next)}
              onAsk={(ingredientId) =>
                void run(
                  () =>
                    item.staple
                      ? actions.setToBuy(ingredientId, false)
                      : actions.setStaple(ingredientId, true),
                  { place: { key: item.key, toCheck: true } }
                )
              }
              onBuyAfterAll={() => void buyAfterAll(item)}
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
      {covered.length > 0 && (
        <div className="flex flex-col gap-1">
          <AisleSection name={m.shopping_at_home()}>
            {covered.map((item) => (
              <li
                key={item.key}
                className="flex min-h-12 items-center gap-3 text-[15px] text-muted-foreground"
              >
                <span className="min-w-0 flex-1 wrap-anywhere">
                  {item.name}
                </span>
                <span className="shrink-0">
                  {homeLabel(item.fromStock, format)}
                </span>
                {item.answer === "have" && (
                  <BuyAfterAll
                    name={item.name}
                    busy={busy}
                    onClick={() => void buyAfterAll(item)}
                  />
                )}
              </li>
            ))}
          </AisleSection>
          <p className="px-1 pt-1 text-sm text-muted-foreground">
            {m.shopping_at_home_hint()}
          </p>
          <Link
            to="/pantry"
            className="flex min-h-11 w-fit items-center rounded-lg px-1 text-sm font-medium text-primary outline-none focus-visible:ring-3 focus-visible:ring-ring/30"
          >
            {m.shopping_at_home_open()}
          </Link>
        </div>
      )}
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
              notice: {
                text: listed.some((item) => item.isChecked)
                  ? m.shopping_finished_put_away()
                  : m.shopping_finished(),
              },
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
