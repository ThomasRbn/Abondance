import { PencilSimpleIcon, TrashIcon } from "@phosphor-icons/react"
import {
  createFileRoute,
  Link,
  notFound,
  useRouter,
} from "@tanstack/react-router"
import { useServerFn } from "@tanstack/react-start"
import { cn } from "cn"
import { useState } from "react"
import { BackLabel, backLinkClass } from "@/components/recipe-edit-page"
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog"
import { Button, buttonVariants } from "@/components/ui/button"
import { useFormatter } from "@/lib/use-formatter"
import { m } from "@/paraglide/messages"
import {
  formatDuration,
  formatQuantity,
  formatServings,
  sourceLink,
  stepSettings,
} from "@/recipes/format"
import { deleteRecipeFn, getRecipe } from "@/recipes/recipes.functions"
import type { Recipe } from "@/recipes/recipes.schema"

export const Route = createFileRoute("/_authed/recipes/$recipeId/")({
  loader: async ({ params }) => {
    const recipe = await getRecipe({ data: { id: params.recipeId } })
    if (!recipe) throw notFound()
    return recipe
  },
  head: ({ loaderData }) => ({
    meta: [{ title: `${loaderData?.title ?? ""} · Abondance` }],
  }),
  component: RecipePage,
})

function RecipePage() {
  const recipe = Route.useLoaderData()
  const format = useFormatter()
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
          <Link
            to="/recipes/$recipeId/edit"
            params={{ recipeId: recipe.id }}
            className={cn(buttonVariants({ variant: "outline" }), "h-11 px-4")}
          >
            <PencilSimpleIcon aria-hidden="true" />
            {m.recipe_edit()}
          </Link>
        </div>
        <h1 className="text-[28px] leading-tight font-bold wrap-anywhere">
          {recipe.title}
        </h1>
        <p className="text-sm wrap-anywhere text-muted-foreground">
          {details.join(" · ")}
        </p>
        {recipe.source && <Source source={recipe.source} />}
      </div>

      <div className="grid gap-8 md:grid-cols-[300px_1fr]">
        <section
          aria-labelledby="ingredients-title"
          className="flex min-w-0 flex-col gap-3"
        >
          <h2 id="ingredients-title" className="text-lg font-semibold">
            {m.recipe_ingredients_title()}
          </h2>
          {recipe.ingredients.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {m.recipe_ingredients_empty()}
            </p>
          ) : (
            <ul className="divide-y divide-border-soft rounded-2xl border border-border-soft bg-card px-4">
              {recipe.ingredients.map((item, index) => (
                <li
                  // biome-ignore lint/suspicious/noArrayIndexKey: the list never changes in place
                  key={index}
                  className="flex justify-between gap-4 py-3 text-[15px]"
                >
                  <span className="min-w-0 wrap-anywhere">{item.name}</span>
                  <span className="shrink-0 font-semibold">
                    {formatQuantity(item, format)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>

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

      <DeleteRecipe recipe={recipe} />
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

function DeleteRecipe({ recipe }: { recipe: Recipe }) {
  const router = useRouter()
  const remove = useServerFn(deleteRecipeFn)
  const [open, setOpen] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [failed, setFailed] = useState(false)

  async function handleDelete() {
    setDeleting(true)
    setFailed(false)
    try {
      await remove({ data: { id: recipe.id } })
      router.clearCache()
      await router.navigate({ to: "/", replace: true })
    } catch {
      setFailed(true)
    } finally {
      setDeleting(false)
    }
  }

  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        setFailed(false)
      }}
    >
      <AlertDialogTrigger
        render={
          <Button
            variant="ghost"
            className="-ml-3 h-11 self-start px-3 text-destructive"
          />
        }
      >
        <TrashIcon aria-hidden="true" />
        {m.recipe_delete()}
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle className="wrap-anywhere">
            {m.recipe_delete_title({ title: recipe.title })}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {m.recipe_delete_description()}
          </AlertDialogDescription>
          <div aria-live="assertive" className="text-sm text-destructive">
            {failed && m.recipe_delete_failed()}
          </div>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel className="h-11" disabled={deleting}>
            {m.recipe_delete_cancel()}
          </AlertDialogCancel>
          <Button
            variant="destructive"
            className="h-11"
            disabled={deleting}
            onClick={() => void handleDelete()}
          >
            {m.recipe_delete_confirm()}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
