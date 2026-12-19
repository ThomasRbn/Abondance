import {
  createFileRoute,
  Link,
  notFound,
  redirect,
  useRouter,
} from "@tanstack/react-router"
import { useServerFn } from "@tanstack/react-start"
import { cn } from "cn"
import { useCallback, useMemo, useState } from "react"
import { DeleteRecipe } from "@/components/delete-recipe"
import { BackLabel, backLinkClass, EditPage } from "@/components/edit-page"
import { PagePhotos } from "@/components/page-photos"
import { ReadAgain } from "@/components/read-again"
import { RecipeForm } from "@/components/recipe-form"
import { getIngredients } from "@/ingredients/ingredients.functions"
import { useFormatter } from "@/lib/use-formatter"
import { m } from "@/paraglide/messages"
import { draftOf } from "@/recipes/draft"
import { sourceLink } from "@/recipes/format"
import {
  deleteImportFn,
  getReadingModels,
  getSecondReading,
  readAgainFn,
  retryImportFn,
} from "@/recipes/imports.functions"
import {
  getAppliances,
  getRecipe,
  updateRecipeFn,
} from "@/recipes/recipes.functions"

export const Route = createFileRoute("/_authed/recipes/$recipeId/review")({
  // Always start from the latest version, never from one seen earlier.
  gcTime: 0,
  // The page keeps what it follows: never from one recipe to another.
  remountDeps: ({ params }) => params,
  loader: async ({ params }) => {
    const data = { id: params.recipeId }
    const [recipe, second, appliances, ingredients, models] = await Promise.all(
      [
        getRecipe({ data }),
        getSecondReading({ data }),
        getAppliances(),
        getIngredients(),
        getReadingModels(),
      ]
    )
    if (!recipe) throw notFound()
    if (recipe.status === "approved") {
      throw redirect({ to: "/recipes/$recipeId", params, replace: true })
    }
    return { recipe, appliances, ingredients, models, second }
  },
  head: () => ({
    meta: [{ title: `${m.review_title()} · Abondance` }],
  }),
  component: ReviewPage,
})

function ReviewPage() {
  const router = useRouter()
  const update = useServerFn(updateRecipeFn)
  const getSecond = useServerFn(getSecondReading)
  const readAgain = useServerFn(readAgainFn)
  const retry = useServerFn(retryImportFn)
  const remove = useServerFn(deleteImportFn)
  const { recipe, appliances, ingredients, models, ...loaded } =
    Route.useLoaderData()
  const { id, version, toCheck, pageIds } = recipe
  // Without photos, the page to compare with is the one it comes from.
  const original =
    pageIds.length === 0 && recipe.source ? sourceLink(recipe.source) : null
  const decimalSeparator = useFormatter().number(0.5).includes(",") ? "," : "."
  // Followed apart from the page: loading it again would lose what was typed.
  const [second, setSecond] = useState(loaded.second)
  const refresh = useCallback(
    async () => setSecond(await getSecond({ data: { id } })),
    [getSecond, id]
  )
  const reading = second?.reading
  const compared = useMemo(
    () => reading && draftOf(reading.recipe, decimalSeparator),
    [reading, decimalSeparator]
  )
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
            <p>
              {original
                ? m.review_to_check_link_description()
                : m.review_to_check_description()}
            </p>
            {original && (
              <a
                href={original.href}
                target="_blank"
                rel="noreferrer"
                className="flex min-h-11 w-fit items-center font-medium wrap-anywhere underline underline-offset-4"
              >
                {m.review_open_page({ site: original.host })}
              </a>
            )}
            {toCheck.length > 0 && (
              <ul className="list-disc pl-5 wrap-anywhere">
                {toCheck.map((item, index) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: the list never changes, and two items can be the same.
                  <li key={index}>{item}</li>
                ))}
              </ul>
            )}
          </section>
          {pageIds.length > 0 && (
            <ReadAgain
              models={models}
              second={second}
              start={async (model) => {
                const { ok } = await readAgain({ data: { id, model } })
                if (!ok) throw new Error("Nothing to read again")
              }}
              retry={(importId) => retry({ data: { id: importId } })}
              cancel={(importId) => remove({ data: { id: importId } })}
              refresh={refresh}
            />
          )}
          <RecipeForm
            key={`${id}-${version}`}
            review={{ toCheck }}
            comparison={
              second && reading && compared
                ? {
                    reading: compared,
                    model: second.model ?? "",
                    toCheck: reading.toCheck,
                    close: () => {
                      setSecond(null)
                      // Otherwise it comes back with the page.
                      remove({ data: { id: second.id } }).catch(() => {})
                    },
                  }
                : null
            }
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
