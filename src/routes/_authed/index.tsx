import { GearSixIcon, PlusIcon } from "@phosphor-icons/react"
import { createFileRoute, Link } from "@tanstack/react-router"
import { cn } from "cn"
import { RecipeList } from "@/components/recipe-list"
import { buttonVariants } from "@/components/ui/button"
import { m } from "@/paraglide/messages"
import { getRecipes } from "@/recipes/recipes.functions"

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
        <RecipeList recipes={recipes} />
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
