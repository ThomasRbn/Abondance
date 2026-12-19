import { GearSixIcon, PlusIcon } from "@phosphor-icons/react"
import { createFileRoute, Link } from "@tanstack/react-router"
import { cn } from "cn"
import { RecipeTile } from "@/components/recipe-tile"
import { buttonVariants } from "@/components/ui/button"
import { m } from "@/paraglide/messages"
import { formatDuration, formatServings } from "@/recipes/format"
import { getRecipes } from "@/recipes/recipes.functions"
import type { RecipeSummary } from "@/recipes/recipes.schema"

export const Route = createFileRoute("/_authed/")({
  loader: () => getRecipes(),
  head: () => ({ meta: [{ title: `${m.recipes_title()} · Abondance` }] }),
  component: RecipesPage,
})

function RecipesPage() {
  const recipes = Route.useLoaderData()
  return (
    <main className="mx-auto flex min-h-svh max-w-5xl flex-col gap-6 px-5 pt-5">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-[32px] font-bold tracking-[-0.02em]">
          {m.recipes_title()}
        </h1>
        <Link
          to="/settings"
          aria-label={m.settings_title()}
          className={cn(
            buttonVariants({ variant: "ghost" }),
            "size-11 [&_svg]:size-6"
          )}
        >
          <GearSixIcon aria-hidden="true" className="size-6" />
        </Link>
      </div>

      {recipes.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 text-center">
          <h2 className="text-lg font-semibold">{m.recipes_empty_title()}</h2>
          <p className="max-w-xs text-sm text-muted-foreground">
            {m.recipes_empty_description()}
          </p>
        </div>
      ) : (
        <ul className="grid gap-2 sm:grid-cols-[repeat(auto-fill,minmax(190px,1fr))] sm:gap-4">
          {recipes.map((recipe) => (
            <li key={recipe.id}>
              <RecipeCard recipe={recipe} />
            </li>
          ))}
        </ul>
      )}

      <div className="sticky bottom-0 -mx-5 mt-auto bg-background px-5 pt-3 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
        <Link
          to="/recipes/new"
          className={cn(
            buttonVariants(),
            "h-13 w-full text-base font-semibold sm:w-auto sm:px-8"
          )}
        >
          <PlusIcon aria-hidden="true" className="size-5" />
          {m.recipes_add()}
        </Link>
      </div>
    </main>
  )
}

/** A row on a phone, a card with a large tile on wider screens. */
function RecipeCard({ recipe }: { recipe: RecipeSummary }) {
  const details = [
    recipe.duration && formatDuration(recipe.duration * 60),
    formatServings(recipe.servings),
    recipe.appliance,
  ].filter(Boolean)
  return (
    <Link
      to="/recipes/$recipeId"
      params={{ recipeId: recipe.id }}
      className="flex h-full items-center gap-3 overflow-hidden rounded-2xl border border-border-soft bg-card p-2 outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30 sm:flex-col sm:items-stretch sm:p-0"
    >
      <RecipeTile
        id={recipe.id}
        title={recipe.title}
        className="size-16 rounded-xl text-2xl sm:h-28 sm:w-full sm:rounded-none sm:text-4xl"
      />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5 sm:px-3 sm:pb-3">
        <span className="line-clamp-2 text-[15px] font-semibold wrap-anywhere">
          {recipe.title}
        </span>
        <span className="line-clamp-2 text-[13px] wrap-anywhere text-muted-foreground">
          {details.join(" · ")}
        </span>
      </span>
    </Link>
  )
}
