import {
  CaretDownIcon,
  DownloadSimpleIcon,
  PencilSimpleIcon,
} from "@phosphor-icons/react"
import {
  createFileRoute,
  Link,
  notFound,
  redirect,
  useRouter,
} from "@tanstack/react-router"
import { useServerFn } from "@tanstack/react-start"
import { cn } from "cn"
import { useState } from "react"
import { AddToWeek } from "@/components/add-to-week"
import { DeleteRecipe } from "@/components/delete-recipe"
import { BackLabel, backLinkClass } from "@/components/edit-page"
import { FavoriteButton } from "@/components/favorite-button"
import { PagePhotos } from "@/components/page-photos"
import { exportAction } from "@/components/recipe-export"
import { RecipeIngredients } from "@/components/recipe-ingredients"
import { RecipePhoto, sendRecipePhoto } from "@/components/recipe-photo"
import { Button, buttonVariants } from "@/components/ui/button"
import { useFormatter } from "@/lib/use-formatter"
import { addMealFn, removeMealFn } from "@/meals/meals.functions"
import { m } from "@/paraglide/messages"
import {
  formatDuration,
  formatServings,
  sourceLink,
  stepSettings,
} from "@/recipes/format"
import {
  getRecipe,
  removeRecipePhotoFn,
  setFavoriteFn,
} from "@/recipes/recipes.functions"

export const Route = createFileRoute("/_authed/recipes/$recipeId/")({
  loader: async ({ params }) => {
    const recipe = await getRecipe({ data: { id: params.recipeId } })
    if (!recipe) throw notFound()
    if (recipe.status === "to_review") {
      throw redirect({ to: "/recipes/$recipeId/review", params })
    }
    return recipe
  },
  head: ({ loaderData }) => ({
    meta: [{ title: `${loaderData?.title ?? ""} · Abondance` }],
  }),
  component: RecipePage,
})

function RecipePage() {
  const recipe = Route.useLoaderData()
  const router = useRouter()
  const format = useFormatter()
  const saveFavorite = useServerFn(setFavoriteFn)
  const removePhoto = useServerFn(removeRecipePhotoFn)
  const plan = useServerFn(addMealFn)
  const unplan = useServerFn(removeMealFn)
  const [favoriteFailed, setFavoriteFailed] = useState(false)

  async function refresh() {
    router.clearCache()
    await router.invalidate()
  }

  const details = [
    recipe.duration && formatDuration(recipe.duration * 60),
    formatServings(recipe.servings),
    recipe.appliance,
  ].filter(Boolean)

  return (
    <main className="mx-auto flex min-h-svh max-w-4xl flex-col gap-8 p-5 pb-12">
      <div className="flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <Link to="/" className={backLinkClass}>
            <BackLabel />
          </Link>
          <div className="flex gap-2">
            <FavoriteButton
              key={recipe.id}
              favorite={recipe.favorite}
              save={async (favorite) => {
                const result = await saveFavorite({
                  data: { id: recipe.id, favorite },
                })
                if (!result.ok) throw new Error("The recipe is gone")
                await refresh()
              }}
              onFailed={setFavoriteFailed}
            />
            <Link
              to="/recipes/$recipeId/edit"
              params={{ recipeId: recipe.id }}
              className={cn(
                buttonVariants({ variant: "outline" }),
                "h-11 px-4"
              )}
            >
              <PencilSimpleIcon aria-hidden="true" />
              {m.recipe_edit()}
            </Link>
          </div>
        </div>
        <div
          aria-live="assertive"
          className="text-sm text-destructive empty:-mt-3"
        >
          {favoriteFailed && m.recipe_favorite_failed()}
        </div>
        <h1 className="text-[28px] leading-tight font-bold wrap-anywhere">
          {recipe.title}
        </h1>
        <p className="text-sm wrap-anywhere text-muted-foreground">
          {details.join(" · ")}
        </p>
        {recipe.source && <Source source={recipe.source} />}
        <AddToWeek
          key={`week-${recipe.id}`}
          add={() => plan({ data: { recipeId: recipe.id, date: null } })}
          remove={(id) => unplan({ data: { id } })}
        />
        <RecipePhoto
          key={recipe.id}
          recipe={recipe}
          send={(file) => sendRecipePhoto(recipe.id, file)}
          remove={() => removePhoto({ data: { id: recipe.id } })}
          onChanged={refresh}
        />
      </div>

      <div className="grid gap-8 md:grid-cols-[300px_1fr]">
        <RecipeIngredients
          // Another recipe, or a new version, starts from its own servings.
          key={`${recipe.id}:${recipe.version}`}
          recipe={recipe}
          format={format}
        />

        <section
          aria-labelledby="steps-title"
          className="flex min-w-0 flex-col gap-3"
        >
          <h2 id="steps-title" className="text-lg font-semibold">
            {m.recipe_steps_title()}
          </h2>
          {recipe.steps.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {m.recipe_steps_empty()}
            </p>
          ) : (
            <ol className="flex flex-col gap-5">
              {recipe.steps.map((step, index) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: the list never changes in place
                <li key={index} className="flex gap-3">
                  <span
                    aria-hidden="true"
                    className="flex size-7 shrink-0 items-center justify-center rounded-full bg-secondary text-[13px] font-semibold"
                  >
                    {index + 1}
                  </span>
                  <div className="flex min-w-0 flex-col gap-2 pt-0.5">
                    <p className="text-[15px] leading-relaxed wrap-anywhere whitespace-pre-line">
                      {step.text}
                    </p>
                    <StepSettings settings={stepSettings(step)} />
                  </div>
                </li>
              ))}
            </ol>
          )}
        </section>
      </div>

      {recipe.notes && (
        <section
          aria-labelledby="notes-title"
          className="flex min-w-0 flex-col gap-3"
        >
          <h2 id="notes-title" className="text-lg font-semibold">
            {m.recipe_notes_title()}
          </h2>
          <p className="text-[15px] leading-relaxed wrap-anywhere whitespace-pre-line">
            {recipe.notes}
          </p>
        </section>
      )}

      {recipe.pageIds.length > 0 && (
        <details className="group flex min-w-0 flex-col">
          <summary className="flex min-h-11 cursor-pointer items-center gap-2 text-lg font-semibold">
            {m.review_pages_title()}
            <CaretDownIcon
              aria-hidden="true"
              className="size-4 text-muted-foreground group-open:rotate-180"
            />
          </summary>
          <div className="pt-3">
            <PagePhotos ids={recipe.pageIds} />
          </div>
        </details>
      )}

      <div className="flex flex-col items-start gap-1">
        <form method="post" action={exportAction}>
          <input type="hidden" name="id" value={recipe.id} />
          <Button
            type="submit"
            variant="ghost"
            className="-ml-3 h-11 px-3 text-muted-foreground"
          >
            <DownloadSimpleIcon aria-hidden="true" />
            {m.recipe_export()}
          </Button>
        </form>
        <DeleteRecipe recipe={recipe} />
      </div>
    </main>
  )
}

function Source({ source }: { source: string }) {
  const link = sourceLink(source)
  return (
    <p className="text-sm wrap-anywhere text-muted-foreground">
      {m.recipe_source({ source: link ? "" : source }).trimEnd()}
      {link && (
        <>
          {" "}
          <a
            href={link.href}
            target="_blank"
            rel="noreferrer"
            className="text-primary underline underline-offset-4"
          >
            {link.host}
          </a>
        </>
      )}
    </p>
  )
}

function StepSettings({ settings }: { settings: string[] }) {
  if (settings.length === 0) return null
  return (
    <ul
      aria-label={m.recipe_step_settings()}
      className="flex flex-wrap gap-1.5"
    >
      {settings.map((setting, index) => (
        <li
          // biome-ignore lint/suspicious/noArrayIndexKey: the list never changes in place
          key={index}
          className="rounded-full bg-info-soft px-3 py-1 text-[13px] font-semibold wrap-anywhere text-info-ink"
        >
          {setting}
        </li>
      ))}
    </ul>
  )
}
