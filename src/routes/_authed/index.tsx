import { GearSixIcon, PlusIcon } from "@phosphor-icons/react"
import { createFileRoute, Link, useRouter } from "@tanstack/react-router"
import { useServerFn } from "@tanstack/react-start"
import { cn } from "cn"
import { useCallback } from "react"
import { PendingImports } from "@/components/pending-imports"
import { RecipeList } from "@/components/recipe-list"
import { RecipesToReview } from "@/components/recipes-to-review"
import { buttonVariants } from "@/components/ui/button"
import { m } from "@/paraglide/messages"
import {
  deleteImportFn,
  getImports,
  retryImportFn,
} from "@/recipes/imports.functions"
import { getRecipes } from "@/recipes/recipes.functions"

export const Route = createFileRoute("/_authed/")({
  loader: async () => {
    const [recipes, imports] = await Promise.all([getRecipes(), getImports()])
    return { recipes, imports }
  },
  head: () => ({ meta: [{ title: `${m.recipes_title()} · Abondance` }] }),
  component: RecipesPage,
})

function RecipesPage() {
  const router = useRouter()
  const { recipes: all, imports } = Route.useLoaderData()
  const retry = useServerFn(retryImportFn)
  const remove = useServerFn(deleteImportFn)
  const refresh = useCallback(() => router.invalidate(), [router])
  const recipes = all.filter(({ status }) => status === "approved")
  const toReview = all.filter(({ status }) => status === "to_review")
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

      {imports.length > 0 && (
        <PendingImports
          imports={imports}
          refresh={refresh}
          retry={(id) => retry({ data: { id } })}
          remove={(id) => remove({ data: { id } })}
        />
      )}
      {toReview.length > 0 && <RecipesToReview recipes={toReview} />}

      {recipes.length > 0 ? (
        <RecipeList recipes={recipes} />
      ) : toReview.length + imports.length > 0 ? null : (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 text-center">
          <h2 className="text-lg font-semibold">{m.recipes_empty_title()}</h2>
          <p className="max-w-xs text-sm text-muted-foreground">
            {m.recipes_empty_description()}
          </p>
        </div>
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
