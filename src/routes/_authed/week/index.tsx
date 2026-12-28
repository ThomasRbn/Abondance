import { CaretLeftIcon, CaretRightIcon } from "@phosphor-icons/react"
import { createFileRoute, Link, useRouter } from "@tanstack/react-router"
import { useServerFn } from "@tanstack/react-start"
import { cn } from "cn"
import { useCallback, useEffect } from "react"
import { MainPage } from "@/components/main-page"
import { buttonVariants } from "@/components/ui/button"
import { WeekPlan } from "@/components/week-plan"
import { useFormatter } from "@/lib/use-formatter"
import {
  addMealFn,
  cookMealFn,
  getWeek,
  removeMealFn,
  uncookMealFn,
  updateMealFn,
} from "@/meals/meals.functions"
import { useToday } from "@/meals/use-today"
import { addDays, type Day, daySchema, today } from "@/meals/week"
import { m } from "@/paraglide/messages"

export const Route = createFileRoute("/_authed/week/")({
  /** Any day of the week to show. This week when left out. */
  validateSearch: (search): { week?: Day } => {
    const { data } = daySchema.safeParse(search.week)
    return data ? { week: data } : {}
  },
  loaderDeps: ({ search }) => search,
  // Others in the household change it too.
  gcTime: 0,
  loader: ({ deps }) => getWeek({ data: { day: deps.week ?? today() } }),
  head: () => ({ meta: [{ title: `${m.week_title()} · Abondance` }] }),
  component: WeekPage,
})

function WeekPage() {
  const week = Route.useLoaderData()
  const { week: asked } = Route.useSearch()
  const router = useRouter()
  const add = useServerFn(addMealFn)
  const update = useServerFn(updateMealFn)
  const remove = useServerFn(removeMealFn)
  const cook = useServerFn(cookMealFn)
  const uncook = useServerFn(uncookMealFn)
  const format = useFormatter()
  const refresh = useCallback(() => router.invalidate(), [router])
  const now = useToday(asked ? "" : week.day)
  useEffect(() => {
    if (!asked && now !== week.day) void refresh()
  }, [asked, now, week.day, refresh])

  const isThisWeek = week.days.slice(0, 7).some(({ date }) => date === now)
  const arrow = cn(buttonVariants({ variant: "outline" }), "size-11")
  return (
    <MainPage title={m.week_title()} className="max-w-3xl xl:max-w-5xl">
      <div className="flex flex-col gap-1">
        <div className="flex items-center justify-between gap-2">
          <Link
            to="/week"
            search={{ week: addDays(week.day, -7) }}
            aria-label={m.week_previous()}
            className={arrow}
          >
            <CaretLeftIcon aria-hidden="true" />
          </Link>
          <p aria-live="polite" className="text-center font-semibold">
            {week.name}
          </p>
          <Link
            to="/week"
            search={{ week: addDays(week.day, 7) }}
            aria-label={m.week_next()}
            className={arrow}
          >
            <CaretRightIcon aria-hidden="true" />
          </Link>
        </div>
        {!isThisWeek && (
          <Link
            to="/week"
            search={{}}
            className={cn(
              buttonVariants({ variant: "link" }),
              "h-11 self-center"
            )}
          >
            {m.week_back_to_this()}
          </Link>
        )}
      </div>
      <WeekPlan
        key={week.days[0]?.date}
        week={week}
        today={now}
        format={format}
        actions={{
          add: (data) => add({ data }),
          update: (data) => update({ data }),
          remove: (id) => remove({ data: { id } }),
          cook: (data) => cook({ data: { ...data, today: now } }),
          uncook: (id, date) => uncook({ data: { id, date } }),
          refresh,
        }}
      />
    </MainPage>
  )
}
