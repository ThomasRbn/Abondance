import {
  ArrowClockwiseIcon,
  ArrowDownIcon,
  ArrowUpIcon,
  CameraIcon,
  TrashIcon,
} from "@phosphor-icons/react"
import { useEffect, useRef, useState } from "react"
import type { ReadRecipe } from "@/ai/convert"
import { aiErrorMessage } from "@/components/ai-error"
import { Button } from "@/components/ui/button"
import { m } from "@/paraglide/messages"
import { maxPhotoBytes, photoTypes } from "@/photos/sizes"
import { maxPages, type ReadAnswer, ReadFailed } from "@/recipes/photo-import"

/** A photo chosen, and how many quarters it was turned. */
export type Page = { key: number; file: File; url: string; turns: number }

class BadPhoto extends Error {}

function failureMessage(error: unknown): string {
  if (error instanceof BadPhoto) return m.recipe_photo_error_unreadable()
  switch (error instanceof ReadFailed ? error.status : 0) {
    case 413:
      return m.photo_import_error_too_large({
        max: maxPhotoBytes / 1024 / 1024,
      })
    case 422:
      return m.recipe_photo_error_unreadable()
    default:
      return m.photo_import_error_failed()
  }
}

const isEmpty = ({ title, ingredients, steps }: ReadRecipe) =>
  !title && ingredients.length === 0 && steps.length === 0

/** Chooses the photos of a recipe's pages, then has them read. */
export function RecipePhotoImport({
  pages,
  setPages,
  prepare,
  read,
  onRead,
}: {
  pages: Page[]
  setPages: React.Dispatch<React.SetStateAction<Page[]>>
  prepare: (file: File, turns: number) => Promise<Blob>
  read: (pages: Blob[], signal: AbortSignal) => Promise<ReadAnswer>
  /** Gets the photos as they were sent: turned the right way up. */
  onRead: (recipe: ReadRecipe, sent: Blob[]) => void
}) {
  const picker = useRef<HTMLInputElement>(null)
  const request = useRef<AbortController | null>(null)
  const lastKey = useRef(Math.max(0, ...pages.map(({ key }) => key)))
  const [reading, setReading] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)

  // Leaving the page gives up on the reading.
  useEffect(() => () => request.current?.abort(), [])

  function add(files: File[]) {
    const free = maxPages - pages.length
    setFailure(
      files.length > free ? m.photo_import_error_max({ max: maxPages }) : null
    )
    const added = files.slice(0, free).map((file) => {
      lastKey.current += 1
      const url = URL.createObjectURL(file)
      return { key: lastKey.current, file, url, turns: 0 }
    })
    setPages((current) => [...current, ...added])
  }

  function move(index: number, offset: number) {
    setPages((current) => {
      const next = [...current]
      next.splice(index + offset, 0, ...next.splice(index, 1))
      return next
    })
  }

  function remove(page: Page) {
    URL.revokeObjectURL(page.url)
    setPages((current) => current.filter(({ key }) => key !== page.key))
    setFailure(null)
  }

  async function handleRead() {
    const controller = new AbortController()
    request.current = controller
    setFailure(null)
    setReading(true)
    try {
      const sent: Blob[] = []
      // One at a time: several large photos could use up a phone's memory.
      for (const { file, turns } of pages) {
        try {
          sent.push(await prepare(file, turns))
        } catch {
          throw new BadPhoto()
        }
        controller.signal.throwIfAborted()
      }
      const answer = await read(sent, controller.signal)
      if (controller.signal.aborted) return
      if (!answer.ok) setFailure(aiErrorMessage(answer.error))
      else if (isEmpty(answer.data)) setFailure(m.photo_import_error_empty())
      else onRead(answer.data, sent)
    } catch (error) {
      if (!controller.signal.aborted) setFailure(failureMessage(error))
    } finally {
      if (request.current === controller) setReading(false)
    }
  }

  return (
    <div className="flex flex-1 flex-col gap-4">
      <p className="text-sm text-muted-foreground">
        {m.photo_import_description({ max: maxPages })}
      </p>
      <ol className="flex flex-col gap-3 empty:hidden">
        {pages.map((page, index) => {
          const number = index + 1
          return (
            <li
              key={page.key}
              className="flex items-center gap-3 rounded-2xl border border-border-soft bg-card p-3"
            >
              <div className="flex size-32 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-secondary">
                <img
                  src={page.url}
                  alt={m.photo_import_page({ number })}
                  className="max-h-full max-w-full object-contain"
                  style={{ rotate: `${page.turns * 90}deg` }}
                />
              </div>
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <span aria-hidden="true" className="font-semibold">
                  {m.photo_import_page({ number })}
                </span>
                <Button
                  type="button"
                  variant="secondary"
                  className="h-11 w-fit"
                  aria-label={m.photo_import_turn_page({ number })}
                  disabled={reading}
                  onClick={() =>
                    setPages((current) =>
                      current.map((item) =>
                        item.key === page.key
                          ? { ...item, turns: (item.turns + 1) % 4 }
                          : item
                      )
                    )
                  }
                >
                  <ArrowClockwiseIcon aria-hidden="true" />
                  {m.photo_import_turn()}
                </Button>
                <div className="-ml-2 flex">
                  <PageButton
                    label={m.recipe_edit_move_up({
                      row: m.photo_import_page({ number }),
                    })}
                    disabled={reading || index === 0}
                    onClick={() => move(index, -1)}
                  >
                    <ArrowUpIcon aria-hidden="true" />
                  </PageButton>
                  <PageButton
                    label={m.recipe_edit_move_down({
                      row: m.photo_import_page({ number }),
                    })}
                    disabled={reading || number === pages.length}
                    onClick={() => move(index, 1)}
                  >
                    <ArrowDownIcon aria-hidden="true" />
                  </PageButton>
                  <PageButton
                    label={m.recipe_edit_remove({
                      row: m.photo_import_page({ number }),
                    })}
                    disabled={reading}
                    onClick={() => remove(page)}
                  >
                    <TrashIcon aria-hidden="true" />
                  </PageButton>
                </div>
              </div>
            </li>
          )
        })}
      </ol>

      <input
        ref={picker}
        type="file"
        accept={photoTypes}
        multiple
        aria-label={m.photo_import_choose()}
        tabIndex={-1}
        className="sr-only"
        disabled={reading}
        onChange={(event) => {
          const files = [...(event.target.files ?? [])]
          // The same file can be chosen again once removed.
          event.target.value = ""
          if (files.length > 0) add(files)
        }}
      />
      {pages.length < maxPages && (
        <Button
          type="button"
          variant="secondary"
          className="h-11 bg-primary-soft text-primary"
          disabled={reading}
          onClick={() => picker.current?.click()}
        >
          <CameraIcon aria-hidden="true" />
          {pages.length === 0
            ? m.photo_import_add()
            : m.photo_import_add_more()}
        </Button>
      )}

      <div className="sticky bottom-0 -mx-5 mt-auto flex flex-col gap-2 border-t border-border bg-background px-5 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <div aria-live="assertive" className="text-sm text-destructive">
          {failure}
        </div>
        <div aria-live="polite" className="text-sm text-muted-foreground">
          {reading && m.photo_import_reading_hint()}
        </div>
        {reading ? (
          <Button
            type="button"
            variant="secondary"
            className="h-13 w-full text-base font-semibold"
            onClick={() => {
              request.current?.abort()
              setReading(false)
            }}
          >
            {m.photo_import_cancel()}
          </Button>
        ) : (
          <Button
            type="button"
            className="h-13 w-full text-base font-semibold"
            disabled={pages.length === 0}
            onClick={() => void handleRead()}
          >
            {m.photo_import_read()}
          </Button>
        )}
      </div>
    </div>
  )
}

function PageButton({
  label,
  ...props
}: React.ComponentProps<typeof Button> & { label: string }) {
  return (
    <Button
      type="button"
      variant="ghost"
      className="size-11 text-muted-foreground [&_svg]:size-5"
      aria-label={label}
      {...props}
    />
  )
}
