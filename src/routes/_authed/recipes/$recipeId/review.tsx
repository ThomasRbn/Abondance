import {
  createFileRoute,
  Link,
  notFound,
  redirect,
  useRouter,
} from "@tanstack/react-router"
import { useServerFn } from "@tanstack/react-start"
import { cn } from "cn"
import { DeleteRecipe } from "@/components/delete-recipe"
import { BackLabel, backLinkClass, EditPage } from "@/components/edit-page"
import { PagePhotos } from "@/components/page-photos"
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

export const Route = createFileRoute("/_authed/recipes/$recipeId/review")({
  // Always start from the latest version, never from one seen earlier.
  gcTime: 0,
  loader: async ({ params }) => {
    const [recipe, appliances, ingredients] = await Promise.all([
      getRecipe({ data: { id: params.recipeId } }),
      getAppliances(),
      getIngredients(),
    ])
    if (!recipe) throw notFound()
    if (recipe.status === "approved") {
      throw redirect({ to: "/recipes/$recipeId", params, replace: true })
    }
    return { recipe, appliances, ingredients }
  },
  head: () => ({
    meta: [{ title: `${m.review_title()} · Abondance` }],
  }),
  component: ReviewPage,
})

function ReviewPage() {
  const router = useRouter()
  const update = useServerFn(updateRecipeFn)
  const { recipe, appliances, ingredients } = Route.useLoaderData()
  const { id, version, toCheck, pageIds } = recipe
  const decimalSeparator = useFormatter().number(0.5).includes(",") ? "," : "."
  return (
    <EditPage
      wide={pageIds.length > 0}
      title={m.review_title()}
      back={
        <Link to="/" className={backLinkClass}>
          <BackLabel />
        </Link>
      }
    >
      <div
        className={cn(
          "flex flex-1 flex-col gap-6",
          pageIds.length > 0 && "lg:grid lg:grid-cols-2 lg:items-start lg:gap-8"
        )}
      >
        {pageIds.length > 0 && (
          <div className="min-w-0 lg:sticky lg:top-5 lg:max-h-[calc(100svh-2.5rem)] lg:overflow-y-auto">
            <PagePhotos ids={pageIds} stacked />
          </div>
        )}
        <div className="flex min-w-0 flex-1 flex-col gap-6">
          <section
            aria-labelledby="check-title"
            className="flex flex-col gap-2 rounded-2xl bg-warning-soft px-4 py-3 text-sm text-warning-ink"
          >
            <h2 id="check-title" className="font-semibold">
              {m.review_to_check_title()}
            </h2>
            <p>{m.review_to_check_description()}</p>
            {toCheck.length > 0 && (
              <ul className="list-disc pl-5 wrap-anywhere">
                {toCheck.map((item, index) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: the list never changes, and two items can be the same.
                  <li key={index}>{item}</li>
                ))}
              </ul>
            )}
          </section>
          <RecipeForm
            key={`${id}-${version}`}
            review={{ toCheck }}
            initial={draftOf(recipe, decimalSeparator)}
            appliances={appliances}
            ingredients={ingredients}
            save={(changed, approve) =>
              update({ data: { id, version, recipe: changed, approve } })
            }
            onSaved={async (_, approve) => {
              router.clearCache()
              await router.navigate({
                ...(approve
                  ? { to: "/recipes/$recipeId", params: { recipeId: id } }
                  : { to: "/" }),
                replace: true,
                ignoreBlocker: true,
              })
            }}
          />
          <DeleteRecipe recipe={recipe} />
        </div>
      </div>
    </EditPage>
  )
}
