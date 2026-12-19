import { CameraIcon, CaretRightIcon, LinkIcon } from "@phosphor-icons/react"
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

const importLinkClass =
  "flex min-h-14 items-center gap-3 rounded-2xl border border-border-soft bg-card px-4 py-3 text-[15px] font-medium outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30"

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
      <div className="flex flex-col gap-2">
        <Link to="/recipes/import" className={importLinkClass}>
          <CameraIcon aria-hidden="true" className="size-5 text-primary" />
          <span className="flex-1">{m.photo_import_title()}</span>
          <CaretRightIcon
            aria-hidden="true"
            className="size-5 text-muted-foreground"
          />
        </Link>
        <Link to="/recipes/link" className={importLinkClass}>
          <LinkIcon aria-hidden="true" className="size-5 text-primary" />
          <span className="flex-1">{m.link_import_title()}</span>
          <CaretRightIcon
            aria-hidden="true"
            className="size-5 text-muted-foreground"
          />
        </Link>
      </div>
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
