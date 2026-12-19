import {
  createFileRoute,
  Link,
  notFound,
  redirect,
  useRouter,
} from "@tanstack/react-router"
import { useServerFn } from "@tanstack/react-start"
import { BackLabel, backLinkClass, EditPage } from "@/components/edit-page"
import { RecipeForm } from "@/components/recipe-form"
import { getIngredients } from "@/ingredients/ingredients.functions"
import { useFormatter } from "@/lib/use-formatter"
import { m } from "@/paraglide/messages"
import { draftOf } from "@/recipes/draft"
import {
  getAppliances,
  getRecipe,
  updateRecipeFn,
} from "@/recipes/recipes.functions"

export const Route = createFileRoute("/_authed/recipes/$recipeId/edit")({
  // Always start from the latest version, never from one seen earlier.
  gcTime: 0,
  loader: async ({ params }) => {
    const [recipe, appliances, ingredients] = await Promise.all([
      getRecipe({ data: { id: params.recipeId } }),
      getAppliances(),
      getIngredients(),
    ])
    if (!recipe) throw notFound()
    if (recipe.status === "to_review") {
      throw redirect({ to: "/recipes/$recipeId/review", params })
    }
    return { recipe, appliances, ingredients }
  },
  head: () => ({
    meta: [{ title: `${m.recipe_edit_title()} · Abondance` }],
  }),
  component: EditRecipePage,
})

function EditRecipePage() {
  const router = useRouter()
  const update = useServerFn(updateRecipeFn)
  const { recipe, appliances, ingredients } = Route.useLoaderData()
  const { id, version } = recipe
  const decimalSeparator = useFormatter().number(0.5).includes(",") ? "," : "."
  return (
    <EditPage
      title={m.recipe_edit_title()}
      back={
        <Link
          to="/recipes/$recipeId"
          params={{ recipeId: id }}
          className={backLinkClass}
        >
          <BackLabel>{m.recipe_edit_back()}</BackLabel>
        </Link>
      }
    >
      <RecipeForm
        key={`${id}-${version}`}
        initial={draftOf(recipe, decimalSeparator)}
        appliances={appliances}
        ingredients={ingredients}
        save={(changed) => update({ data: { id, version, recipe: changed } })}
        onSaved={async () => {
          router.clearCache()
          await router.navigate({
            to: "/recipes/$recipeId",
            params: { recipeId: id },
            replace: true,
            ignoreBlocker: true,
          })
        }}
      />
    </EditPage>
  )
}
