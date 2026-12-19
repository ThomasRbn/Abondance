import { CameraIcon, TrashIcon } from "@phosphor-icons/react"
import { useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import { m } from "@/paraglide/messages"
import { maxPhotoBytes, photoTypes } from "@/photos/sizes"
import type { Recipe } from "@/recipes/recipes.schema"

/** Sends the photo of a recipe's dish. Returns the HTTP status. */
export async function sendRecipePhoto(id: string, file: File): Promise<number> {
  const response = await fetch(`/api/recipes/${id}/photo`, {
    method: "POST",
    headers: { "Content-Type": "application/octet-stream" },
    body: file,
  })
  return response.status
}

function errorMessage(status: number): string {
  switch (status) {
    case 404:
      return m.recipe_photo_error_deleted()
    case 413:
      return m.recipe_photo_error_too_large({
        max: maxPhotoBytes / 1024 / 1024,
      })
    case 422:
      return m.recipe_photo_error_unreadable()
    default:
      return m.recipe_photo_error_failed()
  }
}

/** The photo of the dish, and what changes it. Saved right away. */
export function RecipePhoto({
  recipe,
  send,
  remove,
  onChanged,
}: {
  recipe: Pick<Recipe, "title" | "photoId">
  send: (file: File) => Promise<number>
  remove: () => Promise<unknown>
  onChanged: () => Promise<void>
}) {
  const picker = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState<"sending" | "removing" | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  const { photoId } = recipe

  async function handleFile(file: File) {
    // No need to send it all to be told so.
    if (file.size > maxPhotoBytes) {
      setFailure(errorMessage(413))
      return
    }
    setFailure(null)
    setBusy("sending")
    try {
      const status = await send(file)
      if (status === 204) await onChanged()
      else setFailure(errorMessage(status))
    } catch {
      setFailure(m.recipe_photo_error_failed())
    } finally {
      setBusy(null)
    }
  }

  async function handleRemove() {
    if (!window.confirm(m.recipe_photo_remove_confirm())) return
    setFailure(null)
    setBusy("removing")
    try {
      await remove()
      await onChanged()
    } catch {
      setFailure(m.recipe_photo_error_remove_failed())
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="flex flex-col gap-1">
      {photoId && (
        <img
          key={photoId}
          src={`/api/photos/${photoId}/medium`}
          srcSet={`/api/photos/${photoId}/medium 1x, /api/photos/${photoId}/large 2x`}
          alt={m.recipe_photo_alt({ title: recipe.title })}
          className="aspect-3/2 w-full rounded-2xl bg-secondary object-cover sm:aspect-2/1"
        />
      )}
      <div className="flex flex-wrap items-center gap-x-4">
        <input
          ref={picker}
          type="file"
          accept={photoTypes}
          aria-label={m.recipe_photo_choose()}
          tabIndex={-1}
          className="sr-only"
          disabled={busy !== null}
          onChange={(event) => {
            const file = event.target.files?.[0]
            // The same file can be chosen again after a failure.
            event.target.value = ""
            if (file) void handleFile(file)
          }}
        />
        <Button
          variant="ghost"
          className="-ml-3 h-11 px-3 text-primary aria-disabled:opacity-50"
          disabled={busy !== null}
          focusableWhenDisabled
          onClick={() => picker.current?.click()}
        >
          <CameraIcon aria-hidden="true" />
          {busy === "sending"
            ? m.recipe_photo_sending()
            : photoId
              ? m.recipe_photo_change()
              : m.recipe_photo_add()}
        </Button>
        {photoId && (
          <Button
            variant="ghost"
            className="h-11 px-3 text-muted-foreground aria-disabled:opacity-50"
            disabled={busy !== null}
            focusableWhenDisabled
            onClick={() => void handleRemove()}
          >
            <TrashIcon aria-hidden="true" />
            {m.recipe_photo_remove()}
          </Button>
        )}
      </div>
      <div aria-live="assertive" className="text-sm text-destructive">
        {failure}
      </div>
    </div>
  )
}
