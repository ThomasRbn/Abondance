import { CalendarPlusIcon, CheckIcon } from "@phosphor-icons/react"
import { Link } from "@tanstack/react-router"
import { cn } from "cn"
import { useRef, useState } from "react"
import { Button, buttonVariants } from "@/components/ui/button"
import type { MealResult } from "@/meals/meals.schema"
import { m } from "@/paraglide/messages"

/** Adds a recipe to the week in one tap. Its day can be chosen later. */
export function AddToWeek({
  add,
  remove,
}: {
  add: () => Promise<MealResult>
  remove: (mealId: string) => Promise<unknown>
}) {
  const [mealId, setMealId] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  const added = useRef<HTMLParagraphElement>(null)

  async function run(action: () => Promise<string | null>) {
    if (busy) return
    setBusy(true)
    setFailed(false)
    try {
      const next = await action()
      setMealId(next)
      // What was pressed is gone: keep the keyboard's place.
      setTimeout(() => (next ? added : button).current?.focus())
    } catch {
      setFailed(true)
    }
    setBusy(false)
  }

  return (
    <div className="flex flex-col gap-2">
      {mealId ? (
        <div className="flex flex-wrap items-center gap-x-2 rounded-2xl bg-primary-soft px-4 py-1.5 text-primary">
          <p
            ref={added}
            tabIndex={-1}
            className="flex min-h-11 flex-1 items-center gap-2 font-semibold outline-none"
          >
            <CheckIcon aria-hidden="true" className="size-5" />
            {m.week_added()}
          </p>
          <Button
            variant="ghost"
            className="h-11"
            aria-disabled={busy}
            onClick={() =>
              void run(async () => {
                await remove(mealId)
                return null
              })
            }
          >
            {m.week_undo()}
          </Button>
          <Link
            to="/week"
            className={cn(buttonVariants({ variant: "ghost" }), "h-11")}
          >
            {m.week_open()}
          </Link>
        </div>
      ) : (
        <Button
          ref={button}
          className="h-13 w-full text-base font-semibold sm:w-fit sm:px-8"
          aria-disabled={busy}
          onClick={() =>
            void run(async () => {
              const result = await add()
              if (!result.ok) throw new Error(result.error)
              return result.id
            })
          }
        >
          <CalendarPlusIcon aria-hidden="true" className="size-5" />
          {m.week_add_recipe()}
        </Button>
      )}
      <p role="alert" className="text-sm text-destructive empty:hidden">
        {failed && m.week_failed()}
      </p>
    </div>
  )
}
