import {
  CookingPotIcon,
  PlusIcon,
  SlidersHorizontalIcon,
} from "@phosphor-icons/react"
import { Link } from "@tanstack/react-router"
import { cn } from "cn"
import { useEffect, useId, useRef, useState } from "react"
import { CookedForm } from "@/components/cooked-form"
import { RecipeTile } from "@/components/recipe-tile"
import { ServingsStepper } from "@/components/servings-stepper"
import { Button, buttonVariants } from "@/components/ui/button"
import {
  NativeSelect,
  NativeSelectOptGroup,
  NativeSelectOption,
} from "@/components/ui/native-select"
import type { Formatter } from "@/lib/regional"
import type {
  AddMeal,
  CookMeal,
  CookResult,
  MealResult,
  NamedDay,
  PlannedMeal,
  UncookResult,
  UpdateMeal,
  Week,
} from "@/meals/meals.schema"
import type { Day } from "@/meals/week"
import { m } from "@/paraglide/messages"
import { formatServings } from "@/recipes/format"

export type MealActions = {
  add: (meal: AddMeal) => Promise<MealResult>
  update: (meal: UpdateMeal) => Promise<MealResult>
  remove: (id: string) => Promise<unknown>
  cook: (meal: CookMeal) => Promise<CookResult>
  /** With a date, puts it back there. */
  uncook: (id: string, date?: Day | null) => Promise<UncookResult>
  refresh: () => Promise<void>
}

type Notice = {
  text: string
  failed?: boolean
  undo?: () => void
}

/** The meals of a week, day by day, after those that have no day yet. */
export function WeekPlan({
  week,
  today,
  format,
  actions,
}: {
  week: Week
  today: Day
  format: Formatter
  actions: MealActions
}) {
  const [editing, setEditing] = useState<string | null>(null)
  const [notice, setNotice] = useState<Notice | null>(null)
  const [busy, setBusy] = useState(false)
  const status = useRef<HTMLDivElement>(null)
  const days = week.days.slice(0, 7)
  const undated = week.meals.filter(({ date }) => date === null)

  // Whatever was pressed is gone or closed: keep the keyboard's place.
  useEffect(() => {
    if (notice) status.current?.focus()
  }, [notice])

  /** Does one thing at a time, then shows the week as it now is. */
  async function run(
    action: () => Promise<MealResult | CookResult | null>,
    done: Notice
  ) {
    if (busy) return
    setBusy(true)
    try {
      const result = await action()
      setEditing(null)
      await actions.refresh()
      if (!result || result.ok) setNotice(done)
      else {
        const text =
          result.error === "STOCK_CHANGED"
            ? m.week_stock_changed()
            : m.week_meal_gone()
        setNotice({ text, failed: true })
      }
    } catch {
      setNotice({ text: m.week_failed(), failed: true })
    }
    setBusy(false)
  }

  const cook = (meal: PlannedMeal, changes: Omit<CookMeal, "id"> = {}) =>
    run(() => actions.cook({ id: meal.id, ...changes }), {
      text: m.week_cooked({ title: meal.title }),
      // A correction is undone by another one.
      ...(!meal.used && { undo: () => void uncook(meal, meal.date) }),
    })

  async function uncook(meal: PlannedMeal, date?: Day | null) {
    const done: Notice = { text: m.week_uncooked({ title: meal.title }) }
    await run(async () => {
      const result = await actions.uncook(meal.id, date)
      if (!result.ok) return result
      if (!result.isComplete) done.text = m.week_uncooked_partly()
      return null
    }, done)
  }

  const restore = (removed: PlannedMeal) => {
    const { recipeId, date, servings, isShopped, title } = removed
    return run(() => actions.add({ recipeId, date, servings, isShopped }), {
      text: m.week_restored({ title }),
    })
  }

  const list = (meals: PlannedMeal[]) => (
    <ul className="flex flex-col gap-2 empty:hidden">
      {meals.map((meal) => (
        <li key={meal.id}>
          <Meal
            meal={meal}
            week={week}
            format={format}
            canCook={!meal.used && (meal.date === null || meal.date <= today)}
            onCook={(changes) => void cook(meal, changes)}
            onUncook={() => void uncook(meal)}
            open={editing === meal.id}
            busy={busy}
            onToggle={() =>
              setEditing((open) => (open === meal.id ? null : meal.id))
            }
            onSave={(changes) => {
              const day = week.days.find(({ date }) => date === changes.date)
              void run(() => actions.update({ id: meal.id, ...changes }), {
                text: m.week_saved({
                  title: meal.title,
                  day: day?.name ?? m.week_undated(),
                }),
              })
            }}
            onRemove={() =>
              void run(
                async () => {
                  await actions.remove(meal.id)
                  return null
                },
                {
                  text: m.week_removed({ title: meal.title }),
                  undo: () => void restore(meal),
                }
              )
            }
          />
        </li>
      ))}
    </ul>
  )

  return (
    <div className="flex flex-col gap-6 pb-8">
      <div
        ref={status}
        role="status"
        tabIndex={-1}
        className="outline-none empty:hidden"
      >
        {notice && (
          <div
            className={cn(
              "flex items-center gap-2 rounded-2xl bg-secondary px-4 py-1.5",
              notice.failed && "bg-destructive/10 text-destructive"
            )}
          >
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

      <DaySection name={m.week_undated()} date={null} week={week}>
        {undated.length === 0 && (
          <p className="text-sm text-muted-foreground">
            {m.week_undated_empty()}
          </p>
        )}
        {list(undated)}
      </DaySection>
      <div className="grid gap-6 xl:grid-cols-2 xl:gap-x-8">
        {days.map(({ date, name }) => (
          <DaySection
            key={date}
            name={name}
            date={date}
            week={week}
            isToday={date === today}
          >
            {list(week.meals.filter((meal) => meal.date === date))}
          </DaySection>
        ))}
      </div>
    </div>
  )
}

function DaySection({
  name,
  date,
  week,
  isToday = false,
  children,
}: {
  name: string
  date: Day | null
  week: Week
  isToday?: boolean
  children: React.ReactNode
}) {
  const id = useId()
  return (
    <section aria-labelledby={id} className="flex min-w-0 flex-col gap-2">
      <div className="flex items-center justify-between gap-3">
        <h2
          id={id}
          className="flex flex-wrap items-center gap-x-2 text-lg font-semibold"
        >
          {name}
          {isToday && (
            <span className="rounded-full bg-primary-soft px-2.5 py-0.5 text-xs text-primary">
              {m.week_today()}
            </span>
          )}
        </h2>
        <Link
          to="/week/add"
          search={{ week: week.day, date: date ?? undefined }}
          aria-label={m.week_add_on({ day: name })}
          className={cn(
            buttonVariants({ variant: "ghost" }),
            "size-11 bg-primary-soft text-primary"
          )}
        >
          <PlusIcon aria-hidden="true" className="size-5" />
        </Link>
      </div>
      {children}
    </section>
  )
}

function Meal({
  meal,
  week,
  format,
  canCook,
  open,
  busy,
  onToggle,
  onSave,
  onRemove,
  onCook,
  onUncook,
}: {
  meal: PlannedMeal
  week: Week
  format: Formatter
  canCook: boolean
  open: boolean
  busy: boolean
  onToggle: () => void
  onSave: (changes: { date: Day | null; servings: number }) => void
  onRemove: () => void
  onCook: (changes?: Omit<CookMeal, "id">) => void
  onUncook: () => void
}) {
  const id = useId()
  return (
    <div className="rounded-2xl border border-border-soft bg-card">
      <div className="flex items-center gap-1 p-2">
        <Link
          to="/recipes/$recipeId"
          params={{ recipeId: meal.recipeId }}
          className="flex min-w-0 flex-1 items-center gap-3 rounded-xl outline-none focus-visible:ring-3 focus-visible:ring-ring/30"
        >
          <RecipeTile
            id={meal.recipeId}
            title={meal.title}
            photoId={meal.photoId}
            className="size-12 overflow-hidden rounded-xl text-xl"
          />
          <span className="flex min-w-0 flex-col">
            <span className="line-clamp-2 text-[15px] font-semibold wrap-anywhere">
              {meal.title}
            </span>
            <span className="text-[13px] text-muted-foreground">
              {formatServings(meal.servings)}
              {meal.used
                ? ` · ${m.week_is_cooked()}`
                : meal.isShopped && ` · ${m.week_shopped()}`}
            </span>
          </span>
        </Link>
        {canCook && (
          <Button
            variant="ghost"
            className="size-11 text-primary"
            aria-label={m.week_cook_named({ title: meal.title })}
            title={m.week_cook()}
            aria-disabled={busy}
            onClick={() => onCook()}
          >
            <CookingPotIcon aria-hidden="true" className="size-5" />
          </Button>
        )}
        <Button
          variant="ghost"
          className="size-11"
          aria-label={m.week_change({ title: meal.title })}
          aria-expanded={open}
          aria-controls={open ? id : undefined}
          onClick={onToggle}
        >
          <SlidersHorizontalIcon aria-hidden="true" className="size-5" />
        </Button>
      </div>
      {open && meal.used && (
        <CookedForm
          id={id}
          meal={meal}
          format={format}
          busy={busy}
          onSave={onCook}
          onUncook={onUncook}
        />
      )}
      {open && !meal.used && (
        <MealForm
          id={id}
          meal={meal}
          week={week}
          busy={busy}
          onSave={onSave}
          onRemove={onRemove}
        />
      )}
    </div>
  )
}

function MealForm({
  id,
  meal,
  week,
  busy,
  onSave,
  onRemove,
}: {
  id: string
  meal: PlannedMeal
  week: Week
  busy: boolean
  onSave: (changes: { date: Day | null; servings: number }) => void
  onRemove: () => void
}) {
  const [date, setDate] = useState(meal.date)
  const [servings, setServings] = useState(meal.servings)
  const options = (days: NamedDay[]) =>
    days.map((day) => (
      <NativeSelectOption key={day.date} value={day.date}>
        {day.name}
      </NativeSelectOption>
    ))
  return (
    <form
      id={id}
      aria-label={m.week_change({ title: meal.title })}
      className="flex flex-col gap-3 border-t border-border-soft p-3"
      onSubmit={(event) => {
        event.preventDefault()
        onSave({ date, servings })
      }}
    >
      <NativeSelect
        aria-label={m.week_day()}
        className="w-full"
        value={date ?? ""}
        onChange={(event) => setDate(event.target.value || null)}
      >
        <NativeSelectOption value="">{m.week_undated()}</NativeSelectOption>
        <NativeSelectOptGroup label={m.week_this()}>
          {options(week.days.slice(0, 7))}
        </NativeSelectOptGroup>
        <NativeSelectOptGroup label={m.week_following()}>
          {options(week.days.slice(7))}
        </NativeSelectOptGroup>
      </NativeSelect>
      <ServingsStepper servings={servings} onChange={setServings} />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" className="h-11 flex-1" aria-disabled={busy}>
          {m.week_save()}
        </Button>
        <Link
          to="/week/add"
          search={{ week: week.day, replace: meal.id }}
          className={cn(buttonVariants({ variant: "secondary" }), "h-11")}
        >
          {m.week_replace()}
        </Link>
        <Button
          type="button"
          variant="ghost"
          className="h-11 text-destructive"
          aria-disabled={busy}
          onClick={onRemove}
        >
          {m.week_remove()}
        </Button>
      </div>
    </form>
  )
}
