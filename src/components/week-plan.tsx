import { PlusIcon, SlidersHorizontalIcon } from "@phosphor-icons/react"
import { Link } from "@tanstack/react-router"
import { cn } from "cn"
import { useEffect, useId, useRef, useState } from "react"
import { RecipeTile } from "@/components/recipe-tile"
import { ServingsStepper } from "@/components/servings-stepper"
import { Button, buttonVariants } from "@/components/ui/button"
import {
  NativeSelect,
  NativeSelectOptGroup,
  NativeSelectOption,
} from "@/components/ui/native-select"
import type {
  AddMeal,
  MealResult,
  NamedDay,
  PlannedMeal,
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
  refresh: () => Promise<void>
}

type Notice = { text: string; removed?: PlannedMeal; failed?: boolean }

/** The meals of a week, day by day, after those that have no day yet. */
export function WeekPlan({
  week,
  today,
  actions,
}: {
  week: Week
  today: Day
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
  async function run(action: () => Promise<MealResult | null>, done: Notice) {
    if (busy) return
    setBusy(true)
    try {
      const result = await action()
      const isGone = result !== null && !result.ok
      setEditing(null)
      await actions.refresh()
      setNotice(isGone ? { text: m.week_meal_gone(), failed: true } : done)
    } catch {
      setNotice({ text: m.week_failed(), failed: true })
    }
    setBusy(false)
  }

  const list = (meals: PlannedMeal[]) => (
    <ul className="flex flex-col gap-2 empty:hidden">
      {meals.map((meal) => (
        <li key={meal.id}>
          <Meal
            meal={meal}
            week={week}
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
                { text: m.week_removed({ title: meal.title }), removed: meal }
              )
            }
          />
        </li>
      ))}
    </ul>
  )

  const removed = notice?.removed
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
            {removed && (
              <Button
                variant="ghost"
                className="h-11 font-semibold text-primary"
                aria-disabled={busy}
                onClick={() => {
                  const { recipeId, date, servings, isShopped, title } = removed
                  void run(
                    () => actions.add({ recipeId, date, servings, isShopped }),
                    {
                      text: m.week_restored({ title }),
                    }
                  )
                }}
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
  open,
  busy,
  onToggle,
  onSave,
  onRemove,
}: {
  meal: PlannedMeal
  week: Week
  open: boolean
  busy: boolean
  onToggle: () => void
  onSave: (changes: { date: Day | null; servings: number }) => void
  onRemove: () => void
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
              {meal.isShopped && ` · ${m.week_shopped()}`}
            </span>
          </span>
        </Link>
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
      {open && (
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
