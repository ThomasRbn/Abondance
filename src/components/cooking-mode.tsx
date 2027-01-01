import {
  ArrowLeftIcon,
  ArrowRightIcon,
  BellRingingIcon,
  CookingPotIcon,
  TimerIcon,
  XIcon,
} from "@phosphor-icons/react"
import { Link, useBlocker } from "@tanstack/react-router"
import { cn } from "cn"
import { useEffect, useRef, useState } from "react"
import { Ingredients } from "@/components/recipe-ingredients"
import { StepSettings } from "@/components/step-settings"
import { Button, buttonVariants } from "@/components/ui/button"
import type { Formatter } from "@/lib/regional"
import { m } from "@/paraglide/messages"
import { formatDuration, stepSettings } from "@/recipes/format"
import type { Recipe } from "@/recipes/recipes.schema"
import { formatCountdown, useScreenOn, useTimers } from "@/recipes/use-timers"

type End = "cooking" | "saving" | "cooked" | "undone" | "undone_partly"

/** The ingredients, then one step at a time, in large text. */
export function CookingMode({
  recipe,
  initialServings,
  format,
  cook,
  undo,
}: {
  recipe: Pick<Recipe, "id" | "title" | "servings" | "ingredients" | "steps">
  initialServings: number
  format: Formatter
  /** Takes what was used out of the pantry. Throws when it is not saved. */
  cook: (servings: number) => Promise<void>
  /** False when the pantry has changed too much to put everything back. */
  undo: () => Promise<boolean>
}) {
  const { steps } = recipe
  // Zero for the ingredients.
  const [position, setPosition] = useState(0)
  const [servings, setServings] = useState(initialServings)
  const [end, setEnd] = useState<End>("cooking")
  const [failed, setFailed] = useState(false)
  const { timers, start, stop } = useTimers()
  useScreenOn()
  // Something may be in the oven.
  const isTiming = () => timers.some(({ left }) => left > 0)
  useBlocker({
    shouldBlockFn: () =>
      isTiming() && !window.confirm(m.cooking_leave_timers()),
    enableBeforeUnload: isTiming,
  })
  const title = useRef<HTMLHeadingElement>(null)
  const shown = useRef(position)
  const step = steps[position - 1]
  const timer = timers.find((one) => one.step === position)

  // The next step is read out, and starts from its top.
  useEffect(() => {
    if (shown.current === position) return
    shown.current = position
    window.scrollTo({ top: 0 })
    title.current?.focus({ preventScroll: true })
  }, [position])

  async function save(action: () => Promise<End>) {
    if (end === "saving") return
    const before = end
    setEnd("saving")
    setFailed(false)
    try {
      setEnd(await action())
    } catch {
      setEnd(before)
      setFailed(true)
    }
  }

  return (
    <main className="mx-auto flex min-h-svh max-w-3xl flex-col gap-6 px-5 pt-5">
      <div className="flex items-center justify-between gap-3">
        <h1 className="min-w-0 truncate text-[15px] font-semibold">
          {recipe.title}
        </h1>
        <Link
          to="/recipes/$recipeId"
          params={{ recipeId: recipe.id }}
          className={cn(
            buttonVariants({ variant: "outline" }),
            "h-11 shrink-0 px-4"
          )}
        >
          <XIcon aria-hidden="true" />
          {m.cooking_leave()}
        </Link>
      </div>

      {timers.length > 0 && (
        <ul aria-label={m.cooking_timers()} className="flex flex-col gap-2">
          {timers.map(({ step: of, left }) => (
            <li
              key={of}
              className={cn(
                "flex items-center gap-2 rounded-2xl bg-info-soft py-1 pr-1 pl-2 text-info-ink",
                left === 0 && "bg-warning-soft text-warning-ink"
              )}
            >
              <button
                type="button"
                className="flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-xl px-2 text-left font-semibold outline-none focus-visible:ring-3 focus-visible:ring-ring/30"
                onClick={() => setPosition(of)}
              >
                {left === 0 ? (
                  <BellRingingIcon
                    aria-hidden="true"
                    className="size-5 shrink-0"
                  />
                ) : (
                  <TimerIcon aria-hidden="true" className="size-5 shrink-0" />
                )}
                <span>{m.cooking_step({ step: of })}</span>
                {left > 0 && (
                  <span className="ml-auto text-lg tabular-nums">
                    {formatCountdown(left)}
                  </span>
                )}
                <span role="alert" className="ml-auto empty:hidden">
                  {left === 0 && m.cooking_timer_over()}
                </span>
              </button>
              <Button
                variant="ghost"
                className="h-11 px-3"
                aria-label={m.cooking_timer_stop_named({ step: of })}
                onClick={() => stop(of)}
              >
                {m.cooking_timer_stop()}
              </Button>
            </li>
          ))}
        </ul>
      )}

      <div className="flex flex-1 flex-col gap-5">
        {step ? (
          <>
            <h2
              ref={title}
              tabIndex={-1}
              className="text-[15px] font-semibold text-muted-foreground outline-none"
            >
              {m.cooking_step_of({ step: position, total: steps.length })}
            </h2>
            <p className="text-2xl leading-relaxed font-medium wrap-anywhere whitespace-pre-line md:text-[32px]">
              {step.text}
            </p>
            <StepSettings settings={stepSettings(step)} large />
            {step.duration !== null && !timer && (
              <Button
                variant="outline"
                className="h-13 self-start px-5"
                onClick={() => {
                  if (step.duration) start(position, step.duration)
                }}
              >
                <TimerIcon aria-hidden="true" />
                {m.cooking_timer_start({
                  duration: formatDuration(step.duration),
                })}
              </Button>
            )}
          </>
        ) : (
          <Ingredients
            titleRef={title}
            recipe={recipe}
            format={format}
            servings={servings}
            setServings={setServings}
          />
        )}
      </div>

      <div className="sticky bottom-0 -mx-5 flex flex-col gap-3 border-t border-border bg-background px-5 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
        <p role="alert" className="text-sm text-destructive empty:hidden">
          {failed && m.week_failed()}
        </p>
        <div
          role="status"
          className="flex items-center justify-between gap-3 empty:hidden"
        >
          {end === "cooked" && (
            <>
              <p className="min-w-0 wrap-anywhere">
                {m.week_cooked({ title: recipe.title })}
              </p>
              <Button
                variant="ghost"
                className="h-11 font-semibold text-primary"
                onClick={() =>
                  void save(async () =>
                    (await undo()) ? "undone" : "undone_partly"
                  )
                }
              >
                {m.week_undo()}
              </Button>
            </>
          )}
          {end === "undone" && m.week_uncooked({ title: recipe.title })}
          {end === "undone_partly" && m.week_uncooked_partly()}
        </div>
        <div className="flex gap-3">
          <Button
            variant="outline"
            className="h-14 flex-1"
            disabled={position === 0}
            focusableWhenDisabled
            onClick={() => setPosition(position - 1)}
          >
            <ArrowLeftIcon aria-hidden="true" />
            {m.cooking_previous()}
          </Button>
          {position < steps.length ? (
            <Button
              className="h-14 flex-1"
              onClick={() => setPosition(position + 1)}
            >
              {m.cooking_next()}
              <ArrowRightIcon aria-hidden="true" />
            </Button>
          ) : (
            <Button
              className="h-14 flex-1"
              disabled={end === "saving" || end === "cooked"}
              focusableWhenDisabled
              onClick={() =>
                void save(async () => {
                  await cook(servings)
                  return "cooked"
                })
              }
            >
              <CookingPotIcon aria-hidden="true" />
              {m.week_cook()}
            </Button>
          )}
        </div>
      </div>
    </main>
  )
}
