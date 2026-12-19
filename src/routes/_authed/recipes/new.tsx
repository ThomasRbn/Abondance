import {
  createFileRoute,
  getRouteApi,
  Link,
  useRouter,
} from "@tanstack/react-router"
import { useServerFn } from "@tanstack/react-start"
import { BackLabel, backLinkClass, EditPage } from "@/components/edit-page"
import { RecipeForm } from "@/components/recipe-form"
import { getIngredients } from "@/ingredients/ingredients.functions"
import { m } from "@/paraglide/messages"
import { emptyDraft } from "@/recipes/draft"
import { createRecipeFn, getAppliances } from "@/recipes/recipes.functions"

export const Route = createFileRoute("/_authed/recipes/new")({
  loader: async () => {
    const [appliances, ingredients] = await Promise.all([
      getAppliances(),
      getIngredients(),
    ])
    return { appliances, ingredients }
  },
  head: () => ({
    meta: [{ title: `${m.recipe_edit_new_title()} · Abondance` }],
  }),
  component: NewRecipePage,
})

const authedRoute = getRouteApi("/_authed")

function NewRecipePage() {
  const router = useRouter()
  const create = useServerFn(createRecipeFn)
  const { appliances, ingredients } = Route.useLoaderData()
  const { defaultServings } = authedRoute.useLoaderData()
  return (
    <EditPage
      title={m.recipe_edit_new_title()}
      back={
        <Link to="/" className={backLinkClass}>
          <BackLabel />
        </Link>
      }
    >
      <RecipeForm
        initial={emptyDraft(defaultServings)}
        appliances={appliances}
        ingredients={ingredients}
        save={(recipe) => create({ data: recipe })}
        onSaved={async (id) => {
          // Pages seen earlier would show the recipes as they were.
          router.clearCache()
          await router.navigate({
            to: "/recipes/$recipeId",
            params: { recipeId: id },
            // Going back should lead to the list, not to the form.
            replace: true,
            ignoreBlocker: true,
          })
        }}
      />
    </EditPage>
  )
}
