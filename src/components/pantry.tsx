import { BarcodeIcon, CaretRightIcon } from "@phosphor-icons/react"
import { Link } from "@tanstack/react-router"
import { cn } from "cn"
import { useEffect, useId, useRef, useState } from "react"
import { RestockForm, RestockList } from "@/components/restock"
import {
  LocationField,
  newStock,
  parseStock,
  StockFields,
  stockDraftOf,
} from "@/components/stock-fields"
import { Button, buttonVariants } from "@/components/ui/button"
import { FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { type ReadDate, UseByBadge, UseByLine } from "@/components/use-by"
import type { Formatter } from "@/lib/regional"
import type { Day } from "@/meals/week"
import { amountLabel, locationLabels } from "@/pantry/labels"
import { type Location, locations } from "@/pantry/names"
import type {
  ChangeInput,
  EntryInput,
  Restock,
  RestockInput,
  StockItem,
} from "@/pantry/pantry.schema"
import { whatToUseFirst } from "@/pantry/use-by"
import { m } from "@/paraglide/messages"
import { limits } from "@/recipes/recipes.schema"

export type PantryActions = {
  /** Returns the movement, to undo it. */
  add: (entry: EntryInput) => Promise<number>
  /** Null when the item is no longer there. */
  change: (change: ChangeInput) => Promise<number | null>
  /** False when the item has changed since. */
  undo: (movement: number) => Promise<boolean>
  /** Chooses when to buy a product again. */
  restock: (input: RestockInput) => Promise<unknown>
  refresh: () => Promise<void>
}

type Notice = { text: string; movement?: number }

/** What is at home, by location. Each change can be undone. */
export function Pantry({
  items,
  names,
  toPutAway,
  restock,
  today,
  readDate,
  format,
  actions,
}: {
  items: StockItem[]
  /** Those of the ingredients, to type less. */
  names: string[]
  /** How many purchases wait. */
  toPutAway: number
  /** The products to buy again. */
  restock: Restock[]
  today: Day
  /** Null without an AI that reads photos. */
  readDate: ReadDate | null
  format: Formatter
  actions: PantryActions
}) {
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const [notice, setNotice] = useState<Notice | null>(null)
  const status = useRef<HTMLDivElement>(null)
  const pressed = useRef<Element | null>(null)

  // The button that was pressed may be gone: "Undo" comes next.
  useEffect(() => {
    if (!notice || !pressed.current) return
    const { activeElement } = document
    // Someone who went elsewhere in the meantime stays there.
    if (activeElement === pressed.current || activeElement === document.body) {
      status.current?.focus({ preventScroll: true })
    }
    pressed.current = null
  }, [notice])

  /** Says whether it worked. */
  async function run(action: () => Promise<Notice>, staysThere = false) {
    if (busy) return false
    setBusy(true)
    setFailed(false)
    setNotice(null)
    pressed.current = staysThere ? null : document.activeElement
    try {
      const done = await action()
      // It is saved: an older list on the screen is no reason to do it again.
      await actions.refresh().catch(() => {})
      setNotice(done)
      return true
    } catch {
      setFailed(true)
      return false
    } finally {
      setBusy(false)
    }
  }

  const add = (entry: EntryInput) =>
    run(
      async () => ({
        text: m.pantry_added({ name: entry.name }),
        movement: await actions.add(entry),
      }),
      // Ready for the next one.
      true
    )
  const change = (item: StockItem, next: ChangeInput["change"], text: string) =>
    run(async () => {
      const movement = await actions.change({ id: item.id, change: next })
      return movement === null
        ? { text: m.pantry_gone({ name: item.name }) }
        : { text, movement }
    })
  const setRestock = (input: RestockInput) =>
    run(async () => {
      await actions.restock(input)
      const { name, rule } = input
      return {
        text: rule ? m.restock_saved({ name }) : m.restock_removed({ name }),
      }
    })
  const undo = (movement: number) =>
    run(async () => ({
      text: (await actions.undo(movement))
        ? m.pantry_undone()
        : m.pantry_undo_refused(),
    }))

  return (
    <div className="flex flex-col gap-6 pb-8">
      {toPutAway > 0 && (
        <Link
          to="/pantry/put-away"
          className="flex min-h-13 items-center justify-between gap-3 rounded-2xl bg-primary-soft px-4 py-2 font-semibold text-primary outline-none focus-visible:ring-3 focus-visible:ring-ring/30"
        >
          {toPutAway === 1
            ? m.put_away_open_one()
            : m.put_away_open_other({ count: toPutAway })}
          <CaretRightIcon aria-hidden="true" className="size-5 shrink-0" />
        </Link>
      )}
      <Link
        to="/pantry/scan"
        className={cn(buttonVariants({ variant: "outline" }), "h-13")}
      >
        <BarcodeIcon aria-hidden="true" />
        {m.scan_open()}
      </Link>
      <AddStock names={names} busy={busy} onAdd={add} />
      <p role="alert" className="text-sm text-destructive empty:hidden">
        {failed && m.week_failed()}
      </p>
      <div
        ref={status}
        role="status"
        tabIndex={-1}
        className="sticky top-2 z-10 outline-none empty:hidden"
      >
        {notice && (
          <div className="flex items-center gap-2 rounded-2xl bg-secondary px-4 py-1.5 shadow-sm">
            <p className="flex min-h-11 min-w-0 flex-1 items-center wrap-anywhere">
              {notice.text}
            </p>
            {notice.movement !== undefined && (
              <Button
                variant="ghost"
                className="h-11 font-semibold text-primary"
                aria-disabled={busy}
                onClick={() => {
                  const { movement } = notice
                  if (movement !== undefined) void undo(movement)
                }}
              >
                {m.week_undo()}
              </Button>
            )}
          </div>
        )}
      </div>
      {items.length === 0 && (
        <div className="flex flex-col items-center gap-2 py-8 text-center">
          <h2 className="text-lg font-semibold">{m.pantry_empty_title()}</h2>
          <p className="max-w-xs text-sm text-muted-foreground">
            {m.pantry_empty_description()}
          </p>
        </div>
      )}
      <UseFirst items={items} today={today} format={format} />
      {locations.map((location) => (
        <LocationSection
          key={location}
          location={location}
          items={items.filter((item) => item.location === location)}
          render={(item) => (
            <StockRow
              key={item.id}
              item={item}
              today={today}
              readDate={readDate}
              format={format}
              busy={busy}
              rule={restock.find(({ key }) => key === item.key) ?? null}
              onChange={(next, text) => change(item, next, text)}
              onRestock={setRestock}
            />
          )}
        />
      ))}
      <RestockList
        restock={restock}
        format={format}
        busy={busy}
        onRemove={(name) => void setRestock({ name, rule: null })}
      />
    </div>
  )
}

/** What to eat before the rest. An unknown date is never passed over. */
function UseFirst({
  items,
  today,
  format,
}: {
  items: StockItem[]
  today: Day
  format: Formatter
}) {
  const id = useId()
  const { soon, unknown } = whatToUseFirst(items, today)
  if (soon.length === 0) return null
  return (
    <section aria-labelledby={id} className="flex flex-col gap-2">
      <h2
        id={id}
        className="text-[13px] font-semibold tracking-[0.06em] text-muted-foreground uppercase"
      >
        {m.use_first_title()}
      </h2>
      <ul className="divide-y divide-border-soft rounded-2xl border border-border-soft bg-card px-4">
        {soon.map(({ id: itemId, name, useBy }) => (
          <li
            key={itemId}
            className="flex min-h-12 flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2"
          >
            <span className="min-w-0 text-[15px] font-medium wrap-anywhere">
              {name}
            </span>
            <UseByBadge useBy={useBy} today={today} format={format} />
          </li>
        ))}
      </ul>
      {unknown.length > 0 && (
        <p className="text-sm text-warning-ink">
          {unknown.length === 1
            ? m.use_first_unknown_one()
            : m.use_first_unknown_other({ count: unknown.length })}
        </p>
      )}
    </section>
  )
}

function LocationSection({
  location,
  items,
  render,
}: {
  location: Location
  items: StockItem[]
  render: (item: StockItem) => React.ReactNode
}) {
  const id = useId()
  if (items.length === 0) return null
  return (
    <section aria-labelledby={id} className="flex flex-col gap-2">
      <h2
        id={id}
        className="text-[13px] font-semibold tracking-[0.06em] text-muted-foreground uppercase"
      >
        {locationLabels[location]()}
      </h2>
      <ul className="divide-y divide-border-soft rounded-2xl border border-border-soft bg-card px-4">
        {items.map(render)}
      </ul>
    </section>
  )
}

/** By name alone, it is a full one, put where it usually goes. */
function AddStock({
  names,
  busy,
  onAdd,
}: {
  names: string[]
  busy: boolean
  onAdd: (entry: EntryInput) => Promise<boolean>
}) {
  const id = useId()
  const nameInput = useRef<HTMLInputElement>(null)
  const quantityInput = useRef<HTMLInputElement>(null)
  const [name, setName] = useState("")
  const [stock, setStock] = useState(newStock)
  const [location, setLocation] = useState<Location | null>(null)
  const [problem, setProblem] = useState<{
    field: "name" | "quantity"
    text: string
  } | null>(null)

  async function submit() {
    if (busy) return
    if (!name.trim()) {
      setProblem({ field: "name", text: m.pantry_name_missing() })
      nameInput.current?.focus()
      return
    }
    const parsed = parseStock(stock)
    if ("problem" in parsed) {
      setProblem({ field: "quantity", text: parsed.problem })
      quantityInput.current?.focus()
      return
    }
    setProblem(null)
    if (!(await onAdd({ name: name.trim(), location, ...parsed }))) return
    setName("")
    setStock(newStock)
    // The location stays: people put away one place at a time.
    nameInput.current?.focus()
  }

  return (
    <form
      noValidate
      aria-label={m.pantry_add_title()}
      className="flex flex-col gap-3 rounded-2xl border border-border-soft bg-card p-4"
      onSubmit={(event) => {
        event.preventDefault()
        void submit()
      }}
    >
      <div className="flex flex-col gap-1">
        <FieldLabel htmlFor={`${id}-name`}>{m.pantry_add_title()}</FieldLabel>
        <Input
          ref={nameInput}
          id={`${id}-name`}
          list={`${id}-names`}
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
        <datalist id={`${id}-names`}>
          {names.map((known) => (
            <option key={known} value={known} />
          ))}
        </datalist>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <LocationField
          id={id}
          value={location}
          onChange={setLocation}
          canGuess
        />
        <StockFields
          id={id}
          ref={quantityInput}
          draft={stock}
          onChange={setStock}
          problemId={
            problem?.field === "quantity" ? `${id}-problem` : undefined
          }
        />
      </div>
      <p
        id={`${id}-problem`}
        aria-live="polite"
        className="text-sm text-destructive empty:hidden"
      >
        {problem?.text}
      </p>
      <Button type="submit" className="h-11" aria-disabled={busy}>
        {m.shopping_add()}
      </Button>
    </form>
  )
}

/** Used or finished with one tap. Its name opens what can be corrected. */
function StockRow({
  item,
  today,
  readDate,
  format,
  busy,
  rule,
  onChange,
  onRestock,
}: {
  item: StockItem
  today: Day
  readDate: ReadDate | null
  format: Formatter
  busy: boolean
  /** When it is to buy again. */
  rule: Restock | null
  onChange: (change: ChangeInput["change"], text: string) => Promise<boolean>
  onRestock: (input: RestockInput) => Promise<boolean>
}) {
  const { name, amount } = item
  const id = useId()
  const toggle = useRef<HTMLButtonElement>(null)
  const [isOpen, setIsOpen] = useState(false)
  const level = amount.tracking === "exact" ? "full" : amount.level
  return (
    <li className="flex flex-col py-1.5">
      <div className="flex items-center gap-1">
        <button
          ref={toggle}
          type="button"
          aria-expanded={isOpen}
          aria-controls={isOpen ? `${id}-form` : undefined}
          className="flex min-h-12 min-w-0 flex-1 cursor-pointer flex-col justify-center rounded-lg text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/30"
          onClick={() => setIsOpen(!isOpen)}
        >
          <span className="max-w-full text-[15px] font-medium wrap-anywhere">
            {name}
          </span>
          <span className="text-sm text-muted-foreground">
            {amountLabel(amount, format)}
          </span>
        </button>
        {level === "full" && (
          <Button
            variant="ghost"
            className="h-11 px-3 text-primary"
            aria-label={m.pantry_open_named({ name })}
            aria-disabled={busy}
            onClick={() =>
              void onChange(
                { type: "use", level: "opened" },
                m.pantry_open_named({ name })
              )
            }
          >
            {m.pantry_opened()}
          </Button>
        )}
        {level === "opened" && (
          <Button
            variant="ghost"
            className="h-11 px-3 text-primary"
            aria-label={m.pantry_almost_named({ name })}
            aria-disabled={busy}
            onClick={() =>
              void onChange(
                { type: "use", level: "almost_empty" },
                m.pantry_almost_named({ name })
              )
            }
          >
            {m.pantry_almost_empty()}
          </Button>
        )}
        <Button
          variant="outline"
          className="h-11 px-3"
          aria-label={m.pantry_finish_named({ name })}
          aria-disabled={busy}
          onClick={() =>
            void onChange({ type: "finish" }, m.pantry_finish_named({ name }))
          }
        >
          {m.pantry_finish()}
        </Button>
      </div>
      {item.isUncertain && (
        <div className="flex items-center justify-between gap-3">
          <p className="text-sm font-medium text-warning-ink">
            {m.pantry_uncertain()}
          </p>
          <Button
            variant="ghost"
            className="h-11 px-3 text-primary"
            aria-label={m.pantry_confirm_named({ name })}
            aria-disabled={busy}
            onClick={() =>
              void onChange(
                { type: "confirm" },
                m.pantry_confirm_named({ name })
              )
            }
          >
            {m.pantry_confirm()}
          </Button>
        </div>
      )}
      {/* What keeps for long only has a date for those who want one. */}
      {(item.useBy || isOpen) && (
        <UseByLine
          name={name}
          useBy={item.useBy}
          today={today}
          readDate={readDate}
          format={format}
          busy={busy}
          onSave={(useBy) =>
            onChange(
              { type: "date", useBy },
              useBy ? m.use_by_saved({ name }) : m.use_by_removed({ name })
            )
          }
        />
      )}
      {isOpen && (
        <CorrectStock
          id={`${id}-form`}
          item={item}
          format={format}
          busy={busy}
          onCancel={() => {
            setIsOpen(false)
            toggle.current?.focus()
          }}
          onCorrect={async (change) => {
            const text = m.pantry_corrected({ name: change.name })
            if (await onChange(change, text)) setIsOpen(false)
          }}
        />
      )}
      {isOpen && (
        <RestockForm
          name={name}
          rule={rule}
          format={format}
          busy={busy}
          onSave={onRestock}
        />
      )}
    </li>
  )
}

type Correction = Extract<ChangeInput["change"], { type: "correct" }>

function CorrectStock({
  id,
  item,
  format,
  busy,
  onCancel,
  onCorrect,
}: {
  id: string
  item: StockItem
  format: Formatter
  busy: boolean
  onCancel: () => void
  onCorrect: (change: Correction) => Promise<void>
}) {
  const [name, setName] = useState(item.name)
  const [stock, setStock] = useState(() => stockDraftOf(item.amount, format))
  const [location, setLocation] = useState(item.location)
  const [problem, setProblem] = useState<string | null>(null)
  return (
    <form
      id={id}
      noValidate
      aria-label={m.pantry_correct_named({ name: item.name })}
      className="flex flex-col gap-3 pt-1 pb-3"
      onSubmit={(event) => {
        event.preventDefault()
        if (busy) return
        const parsed = parseStock(stock)
        if (!name.trim() || "problem" in parsed) {
          setProblem(
            "problem" in parsed ? parsed.problem : m.pantry_name_missing()
          )
          return
        }
        setProblem(null)
        void onCorrect({
          type: "correct",
          name: name.trim(),
          location,
          ...parsed,
        })
      }}
    >
      <div className="flex flex-col gap-1">
        <FieldLabel
          htmlFor={`${id}-name`}
          className="text-xs text-muted-foreground"
        >
          {m.pantry_name_label()}
        </FieldLabel>
        <Input
          id={`${id}-name`}
          value={name}
          maxLength={limits.ingredientName}
          autoComplete="off"
          aria-invalid={name.trim() ? undefined : true}
          onChange={(event) => setName(event.target.value)}
        />
      </div>
      <div className="grid grid-cols-2 gap-2">
        <LocationField
          id={id}
          value={location}
          onChange={(next) => next && setLocation(next)}
        />
        <StockFields
          id={id}
          draft={stock}
          onChange={setStock}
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
