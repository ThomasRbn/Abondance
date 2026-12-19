import { TrashIcon } from "@phosphor-icons/react"
import {
  createFileRoute,
  Link,
  notFound,
  useRouter,
} from "@tanstack/react-router"
import { useServerFn } from "@tanstack/react-start"
import { useState } from "react"
import { BackLabel, backLinkClass, EditPage } from "@/components/edit-page"
import { IngredientForm } from "@/components/ingredient-form"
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
import { Button } from "@/components/ui/button"
import { FieldDescription } from "@/components/ui/field"
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select"
import { draftOf } from "@/ingredients/draft"
import {
  deleteIngredientFn,
  getIngredient,
  getIngredients,
  mergeIngredientsFn,
  updateIngredientFn,
} from "@/ingredients/ingredients.functions"
import type {
  Ingredient,
  IngredientSummary,
} from "@/ingredients/ingredients.schema"
import { useFormatter } from "@/lib/use-formatter"
import { m } from "@/paraglide/messages"

export const Route = createFileRoute("/_authed/ingredients/$ingredientId")({
  // Always start from the latest version, never from one seen earlier.
  gcTime: 0,
  loader: async ({ params }) => {
    const [ingredient, all] = await Promise.all([
      getIngredient({ data: { id: params.ingredientId } }),
      getIngredients(),
    ])
    if (!ingredient) throw notFound()
    return {
      ingredient,
      others: all.filter((other) => other.id !== ingredient.id),
    }
  },
  head: ({ loaderData }) => ({
    meta: [{ title: `${loaderData?.ingredient.name ?? ""} · Abondance` }],
  }),
  component: IngredientPage,
})

function IngredientPage() {
  const router = useRouter()
  const update = useServerFn(updateIngredientFn)
  const { ingredient, others } = Route.useLoaderData()
  const { id, version, recipes } = ingredient
  const [dirty, setDirty] = useState(false)
  const decimalSeparator = useFormatter().number(0.5).includes(",") ? "," : "."

  async function backToList() {
    router.clearCache()
    await router.navigate({
      to: "/ingredients",
      replace: true,
      ignoreBlocker: true,
    })
  }

  return (
    <EditPage
      title={<span className="wrap-anywhere">{ingredient.name}</span>}
      back={
        <Link to="/ingredients" className={backLinkClass}>
          <BackLabel>{m.ingredients_title()}</BackLabel>
        </Link>
      }
    >
      <IngredientForm
        key={`${id}-${version}`}
        initial={draftOf(ingredient, decimalSeparator)}
        save={(changed) =>
          update({ data: { id, version, ingredient: changed } })
        }
        onSaved={backToList}
        onDirtyChange={setDirty}
      />
      <div className="flex flex-col gap-8 pt-4 pb-12">
        {others.length > 0 && (
          <Merge
            // Once merged, the duplicate is no longer there to choose.
            key={version}
            ingredient={ingredient}
            others={others}
            unsaved={dirty}
          />
        )}
        {recipes.length > 0 ? (
          <section
            aria-labelledby="ingredient-recipes-title"
            className="flex flex-col gap-3"
          >
            <h2 id="ingredient-recipes-title" className="text-lg font-semibold">
              {m.ingredient_recipes_title()}
            </h2>
            <ul className="divide-y divide-border-soft overflow-hidden rounded-2xl border border-border-soft bg-card">
              {recipes.map((recipe) => (
                <li key={recipe.id}>
                  <Link
                    to="/recipes/$recipeId"
                    params={{ recipeId: recipe.id }}
                    className="flex min-h-12 items-center px-4 py-2.5 text-[15px] wrap-anywhere outline-none focus-visible:bg-secondary"
                  >
                    {recipe.title}
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ) : (
          <DeleteIngredient ingredient={ingredient} onDeleted={backToList} />
        )}
      </div>
    </EditPage>
  )
}

function Merge({
  ingredient,
  others,
  unsaved,
}: {
  ingredient: Ingredient
  others: IngredientSummary[]
  unsaved: boolean
}) {
  const router = useRouter()
  const merge = useServerFn(mergeIngredientsFn)
  const [duplicateId, setDuplicateId] = useState("")
  const [open, setOpen] = useState(false)
  const [merging, setMerging] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const { name } = ingredient
  const duplicate = others.find((other) => other.id === duplicateId)

  async function handleMerge() {
    if (!duplicate) return
    setMerging(true)
    setFailure(null)
    try {
      const answer = await merge({
        data: { id: ingredient.id, duplicateId: duplicate.id },
      })
      if (!answer.ok) {
        setFailure(m.ingredient_error_deleted())
        return
      }
      setOpen(false)
      router.clearCache()
      await router.invalidate()
    } catch {
      setFailure(m.ingredient_merge_failed())
    } finally {
      setMerging(false)
    }
  }

  return (
    <section
      aria-labelledby="ingredient-merge-title"
      className="flex flex-col gap-3"
    >
      <h2 id="ingredient-merge-title" className="text-lg font-semibold">
        {m.ingredient_merge_title()}
      </h2>
      <FieldDescription className="wrap-anywhere">
        {unsaved
          ? m.ingredient_merge_unsaved()
          : m.ingredient_merge_description({ name })}
      </FieldDescription>
      <div className="flex gap-2">
        <NativeSelect
          aria-label={m.ingredient_merge_label()}
          className="min-w-0 flex-1"
          value={duplicateId}
          disabled={unsaved}
          onChange={(event) => setDuplicateId(event.target.value)}
        >
          <NativeSelectOption value="">
            {m.ingredient_merge_choose()}
          </NativeSelectOption>
          {others.map((other) => (
            <NativeSelectOption key={other.id} value={other.id}>
              {other.name}
            </NativeSelectOption>
          ))}
        </NativeSelect>
        <AlertDialog
          open={open}
          onOpenChange={(next) => {
            setOpen(next)
            setFailure(null)
          }}
        >
          <AlertDialogTrigger
            disabled={unsaved || !duplicate}
            render={<Button variant="outline" className="h-11 px-4" />}
          >
            {m.ingredient_merge_submit()}
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle className="wrap-anywhere">
                {m.ingredient_merge_confirm_title({
                  duplicate: duplicate?.name ?? "",
                  name,
                })}
              </AlertDialogTitle>
              <AlertDialogDescription className="wrap-anywhere">
                {m.ingredient_merge_confirm_description({ name })}
              </AlertDialogDescription>
              <div aria-live="assertive" className="text-sm text-destructive">
                {failure}
              </div>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel className="h-11" disabled={merging}>
                {m.recipe_delete_cancel()}
              </AlertDialogCancel>
              <Button
                className="h-11"
                disabled={merging}
                onClick={() => void handleMerge()}
              >
                {m.ingredient_merge_submit()}
              </Button>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    </section>
  )
}

function DeleteIngredient({
  ingredient,
  onDeleted,
}: {
  ingredient: Ingredient
  onDeleted: () => Promise<void>
}) {
  const remove = useServerFn(deleteIngredientFn)
  const [deleting, setDeleting] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)

  async function handleDelete() {
    setDeleting(true)
    setFailure(null)
    try {
      const answer = await remove({ data: { id: ingredient.id } })
      if (answer.ok) await onDeleted()
      else setFailure(m.ingredient_delete_used())
    } catch {
      setFailure(m.recipe_delete_failed())
    } finally {
      setDeleting(false)
    }
  }

  return (
    <AlertDialog onOpenChange={() => setFailure(null)}>
      <AlertDialogTrigger
        render={
          <Button
            variant="ghost"
            className="-ml-3 h-11 self-start px-3 text-destructive"
          />
        }
      >
        <TrashIcon aria-hidden="true" />
        {m.ingredient_delete()}
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle className="wrap-anywhere">
            {m.recipe_delete_title({ title: ingredient.name })}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {m.ingredient_delete_description()}
          </AlertDialogDescription>
          <div aria-live="assertive" className="text-sm text-destructive">
            {failure}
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
