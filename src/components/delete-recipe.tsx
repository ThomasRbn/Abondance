import { TrashIcon } from "@phosphor-icons/react"
import { useRouter } from "@tanstack/react-router"
import { useServerFn } from "@tanstack/react-start"
import { useState } from "react"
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
import { m } from "@/paraglide/messages"
import { deleteRecipeFn } from "@/recipes/recipes.functions"
import type { Recipe } from "@/recipes/recipes.schema"

/** Deletes a recipe for the whole household, after asking. */
export function DeleteRecipe({
  recipe,
}: {
  recipe: Pick<Recipe, "id" | "title">
}) {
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
      await router.navigate({ to: "/", replace: true, ignoreBlocker: true })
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
