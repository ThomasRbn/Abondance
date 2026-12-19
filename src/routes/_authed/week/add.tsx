import { createFileRoute, Link, useRouter } from "@tanstack/react-router"
import { useServerFn } from "@tanstack/react-start"
import { useState } from "react"
import { z } from "zod"
import { BackLabel, backLinkClass, EditPage } from "@/components/edit-page"
import { RecipeList } from "@/components/recipe-list"
import { addMealFn, updateMealFn } from "@/meals/meals.functions"
import { type Day, daySchema } from "@/meals/week"
import { m } from "@/paraglide/messages"
import { getRecipes } from "@/recipes/recipes.functions"

type Search = {
  /** The week to come back to. */
  week?: Day
  /** The day to add a meal to. */
  date?: Day
  /** The meal whose recipe changes. */
  replace?: string
}

export const Route = createFileRoute("/_authed/week/add")({
  validateSearch: (search): Search => ({
    week: daySchema.safeParse(search.week).data,
    date: daySchema.safeParse(search.date).data,
    replace: z.uuid().safeParse(search.replace).data,
  }),
  loader: async () =>
    (await getRecipes()).filter(({ status }) => status === "approved"),
  head: () => ({ meta: [{ title: `${m.week_choose()} · Abondance` }] }),
  component: ChooseRecipePage,
})

function ChooseRecipePage() {
  const recipes = Route.useLoaderData()
  const { week, date, replace } = Route.useSearch()
  const router = useRouter()
  const add = useServerFn(addMealFn)
  const update = useServerFn(updateMealFn)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function pick(recipeId: string) {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      const result = replace
        ? await update({ data: { id: replace, recipeId } })
        : await add({ data: { recipeId, date: date ?? null } })
      if (result.ok) {
        router.clearCache()
        await router.navigate({ to: "/week", search: { week }, replace: true })
        return
      }
      setError(
        result.error === "MEAL_GONE" ? m.week_meal_gone() : m.week_recipe_gone()
      )
    } catch {
      setError(m.week_failed())
    }
    setBusy(false)
  }

  return (
    <EditPage
      wide
      title={replace ? m.week_choose_other() : m.week_choose()}
      back={
        <Link to="/week" search={{ week }} className={backLinkClass}>
          <BackLabel>{m.week_title()}</BackLabel>
        </Link>
      }
    >
      <p
        role="alert"
        className="sticky top-0 z-10 bg-background py-2 text-sm text-destructive empty:hidden"
      >
        {error}
      </p>
      {recipes.length > 0 ? (
        <div className="flex flex-col gap-6 pb-8">
          <RecipeList recipes={recipes} onPick={(id) => void pick(id)} />
        </div>
      ) : (
        <p className="text-muted-foreground">{m.week_no_recipes()}</p>
      )}
    </EditPage>
  )
}
