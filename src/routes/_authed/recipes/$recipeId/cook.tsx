import { createFileRoute, notFound, redirect } from "@tanstack/react-router"
import { useServerFn } from "@tanstack/react-start"
import { CookingMode } from "@/components/cooking-mode"
import { useFormatter } from "@/lib/use-formatter"
import {
  cookMealFn,
  cookRecipeFn,
  getMealToCook,
  removeMealFn,
  uncookMealFn,
  updateMealFn,
} from "@/meals/meals.functions"
import { today } from "@/meals/week"
import { m } from "@/paraglide/messages"
import { getRecipe } from "@/recipes/recipes.functions"

export const Route = createFileRoute("/_authed/recipes/$recipeId/cook")({
  // The meal may have been cooked since.
  gcTime: 0,
  // Nothing may move while someone is cooking.
  staleTime: Number.POSITIVE_INFINITY,
  loader: async ({ params }) => {
    const recipe = await getRecipe({ data: { id: params.recipeId } })
    if (!recipe) throw notFound()
    if (recipe.status === "to_review") {
      throw redirect({ to: "/recipes/$recipeId/review", params })
    }
    const toCook = await getMealToCook({
      data: { recipeId: recipe.id, today: today() },
    })
    return { recipe, ...toCook }
  },
  head: ({ loaderData }) => ({
    meta: [
      {
        title: `${m.cooking_start()} · ${loaderData?.recipe.title ?? ""} · Abondance`,
      },
    ],
  }),
  component: CookPage,
})

function CookPage() {
  const { recipe, meal, newId } = Route.useLoaderData()
  const cookMeal = useServerFn(cookMealFn)
  const cookRecipe = useServerFn(cookRecipeFn)
  const uncook = useServerFn(uncookMealFn)
  const remove = useServerFn(removeMealFn)
  const update = useServerFn(updateMealFn)
  // The same when sent again after a cut: it counts once.
  const id = meal?.id ?? newId
  return (
    <CookingMode
      key={recipe.id}
      recipe={recipe}
      initialServings={meal?.servings ?? recipe.servings}
      format={useFormatter()}
      cook={async (servings) => {
        const day = today()
        const result = meal
          ? await cookMeal({ data: { id, servings, today: day } })
          : await cookRecipe({
              data: { id, recipeId: recipe.id, servings, today: day },
            })
        if (!result.ok) throw new Error(result.error)
      }}
      undo={async () => {
        const result = await uncook({
          data: { id, ...(meal && { date: meal.date }) },
        })
        if (!result.ok) throw new Error(result.error)
        // Planned for as many people as before, or not planned at all.
        if (meal) await update({ data: { id, servings: meal.servings } })
        else await remove({ data: { id } })
        return result.isComplete
      }}
    />
  )
}
