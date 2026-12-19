import {
  ArrowClockwiseIcon,
  ArrowDownIcon,
  ArrowUpIcon,
  CameraIcon,
  CheckCircleIcon,
  CircleIcon,
  FilePdfIcon,
  SpinnerGapIcon,
  TrashIcon,
} from "@phosphor-icons/react"
import { cn } from "cn"
import { useEffect, useEffectEvent, useRef, useState } from "react"
import { importErrorMessage } from "@/components/ai-error"
import { Button } from "@/components/ui/button"
import { m } from "@/paraglide/messages"
import { maxPhotoBytes, photoTypes } from "@/photos/sizes"
import {
  cancelled,
  maxPages,
  PdfLocked,
  type PdfPages,
  type ReadAnswer,
  ReadFailed,
  type ServerStep,
} from "@/recipes/photo-import"

/** A photo chosen, and how many quarters it was turned. */
export type Page = { key: number; file: File; url: string; turns: number }

/** What a reading is doing. */
type Step = { name: "prepare"; page: number } | { name: "send" | ServerStep }

class BadPhoto extends Error {}

const isPhoto = ({ type }: File) => photoTypes.split(",").includes(type)
const isPdf = ({ type }: File) => type === "application/pdf"

/**
 * Takes the files dropped anywhere on the page, and says when some are held
 * over it. While disabled, a drop does nothing: the browser would otherwise
 * leave the page to open the file.
 */
function useFileDrop(enabled: boolean, onDrop: (files: File[]) => void) {
  const [over, setOver] = useState(false)
  const silence = useRef<ReturnType<typeof setTimeout>>(undefined)
  const handle = useEffectEvent((event: DragEvent) => {
    const data = event.dataTransfer
    if (!data?.types.includes("Files")) return
    event.preventDefault()
    clearTimeout(silence.current)
    if (event.type === "drop") {
      setOver(false)
      const files = [...data.files]
      if (enabled && files.length > 0) onDrop(files)
    } else {
      data.dropEffect = enabled ? "copy" : "none"
      setOver(true)
      // Sent several times a second while files are held over the page. A
      // drag given up may end without any other event.
      silence.current = setTimeout(() => setOver(false), 1000)
    }
  })
  useEffect(() => {
    const listener = (event: DragEvent) => handle(event)
    // Only leaving the window has nowhere to go.
    const leave = (event: DragEvent) => {
      if (!event.relatedTarget) setOver(false)
    }
    window.addEventListener("dragover", listener)
    window.addEventListener("drop", listener)
    window.addEventListener("dragleave", leave)
    return () => {
      clearTimeout(silence.current)
      window.removeEventListener("dragover", listener)
      window.removeEventListener("drop", listener)
      window.removeEventListener("dragleave", leave)
    }
  }, [])
  return over && enabled
}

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

/** Chooses the photos or the PDF of a recipe's pages, then has them read. */
export function RecipePhotoImport({
  pages,
  setPages,
  openPdf,
  prepare,
  read,
  onRead,
  onLeave,
}: {
  pages: Page[]
  setPages: React.Dispatch<React.SetStateAction<Page[]>>
  openPdf: (file: File, max: number, signal: AbortSignal) => Promise<PdfPages>
  prepare: (file: File, turns: number) => Promise<Blob>
  read: (
    pages: Blob[],
    onStep: (step: ServerStep) => void,
    signal: AbortSignal
  ) => Promise<ReadAnswer>
  /** Gets the recipe, saved and waiting to be checked. */
  onRead: (recipeId: string) => Promise<void>
  /** Once the pages are sent: the reading goes on alone. */
  onLeave: () => Promise<void>
}) {
  const picker = useRef<HTMLInputElement>(null)
  const pdfPicker = useRef<HTMLInputElement>(null)
  const request = useRef<AbortController | null>(null)
  const lastKey = useRef(Math.max(0, ...pages.map(({ key }) => key)))
  const [step, setStep] = useState<Step | null>(null)
  const reading = step !== null
  const [opening, setOpening] = useState(false)
  const busy = reading || opening
  const [failure, setFailure] = useState<string | null>(null)

  // Leaving the page gives up on the PDF or on sending, not on the reading.
  useEffect(() => () => request.current?.abort(), [])

  const free = maxPages - pages.length

  /** Adds photos and PDFs in the order given, as far as there is room. */
  async function add(files: File[]) {
    const controller = new AbortController()
    request.current = controller
    const added: File[] = []
    let problem: string | null = null
    setFailure(null)
    setOpening(files.some(isPdf))
    for (const file of files) {
      const room = free - added.length
      if (!isPdf(file) && !isPhoto(file)) {
        problem ??= m.photo_import_error_type()
      } else if (room === 0) {
        problem ??= m.photo_import_error_max({ max: maxPages })
      } else if (isPhoto(file)) {
        added.push(file)
      } else {
        try {
          const pdf = await openPdf(file, room, controller.signal)
          added.push(...pdf.pages)
          if (pdf.total > room) {
            problem ??= m.photo_import_error_max({ max: maxPages })
          }
        } catch (error) {
          problem ??=
            error instanceof PdfLocked
              ? m.photo_import_error_pdf_locked()
              : m.photo_import_error_pdf()
        }
        if (controller.signal.aborted) return
      }
    }
    const next = added.map((file) => {
      lastKey.current += 1
      const url = URL.createObjectURL(file)
      return { key: lastKey.current, file, url, turns: 0 }
    })
    setPages((current) => [...current, ...next])
    setFailure(problem)
    setOpening(false)
  }

  const dragging = useFileDrop(!busy && free > 0, (files) => void add(files))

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
    try {
      const sent: Blob[] = []
      // One at a time: several large photos could use up a phone's memory.
      for (const [index, { file, turns }] of pages.entries()) {
        setStep({ name: "prepare", page: index + 1 })
        try {
          sent.push(await prepare(file, turns))
        } catch {
          throw new BadPhoto()
        }
        controller.signal.throwIfAborted()
      }
      setStep({ name: "send" })
      const answer = await read(
        sent,
        (name) => {
          if (!controller.signal.aborted) setStep({ name })
        },
        controller.signal
      )
      if (controller.signal.aborted) return
      if (answer.status === "done") await onRead(answer.recipeId)
      else if (answer.status === "paused") await onLeave()
      else setFailure(importErrorMessage(answer.error))
    } catch (error) {
      if (!controller.signal.aborted) setFailure(failureMessage(error))
    } finally {
      if (request.current === controller) setStep(null)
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
                  // Otherwise it could be dropped as a new page.
                  draggable={false}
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
                  disabled={busy}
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
                    disabled={busy || index === 0}
                    onClick={() => move(index, -1)}
                  >
                    <ArrowUpIcon aria-hidden="true" />
                  </PageButton>
                  <PageButton
                    label={m.recipe_edit_move_down({
                      row: m.photo_import_page({ number }),
                    })}
                    disabled={busy || number === pages.length}
                    onClick={() => move(index, 1)}
                  >
                    <ArrowDownIcon aria-hidden="true" />
                  </PageButton>
                  <PageButton
                    label={m.recipe_edit_remove({
                      row: m.photo_import_page({ number }),
                    })}
                    disabled={busy}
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
        disabled={busy}
        onChange={(event) => {
          const files = [...(event.target.files ?? [])]
          // The same file can be chosen again once removed.
          event.target.value = ""
          if (files.length > 0) void add(files)
        }}
      />
      {/* Apart from the photos: some phones offer their camera only when
          nothing but photos can be chosen. */}
      <input
        ref={pdfPicker}
        type="file"
        accept="application/pdf"
        aria-label={m.photo_import_choose_pdf()}
        tabIndex={-1}
        className="sr-only"
        disabled={busy}
        onChange={(event) => {
          const files = [...(event.target.files ?? [])]
          event.target.value = ""
          if (files.length > 0) void add(files)
        }}
      />
      {free > 0 && (
        <div className="flex flex-col gap-2 sm:flex-row">
          <Button
            type="button"
            variant="secondary"
            className="h-11 bg-primary-soft text-primary sm:flex-1"
            disabled={busy}
            onClick={() => picker.current?.click()}
          >
            <CameraIcon aria-hidden="true" />
            {pages.length === 0
              ? m.photo_import_add()
              : m.photo_import_add_more()}
          </Button>
          <Button
            type="button"
            variant="secondary"
            className="h-11 sm:flex-1"
            disabled={busy}
            onClick={() => pdfPicker.current?.click()}
          >
            <FilePdfIcon aria-hidden="true" />
            {m.photo_import_add_pdf()}
          </Button>
        </div>
      )}
      {free > 0 && (
        <p className="hidden text-center text-sm text-muted-foreground pointer-fine:block">
          {m.photo_import_drop_hint()}
        </p>
      )}
      {dragging && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-3 z-50 flex items-center justify-center rounded-3xl border-2 border-dashed border-primary bg-primary-soft/95 text-lg font-semibold text-primary"
        >
          {m.photo_import_drop()}
        </div>
      )}

      <div className="sticky bottom-0 -mx-5 mt-auto flex flex-col gap-2 border-t border-border bg-background px-5 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <div aria-live="assertive" className="text-sm text-destructive">
          {failure}
        </div>
        <div aria-live="polite" className="sr-only">
          {step && stepLabel(step, pages.length)}
          {opening && m.photo_import_opening_pdf()}
        </div>
        {opening && (
          <p
            aria-hidden="true"
            className="flex items-center gap-2 text-sm text-muted-foreground"
          >
            <Spinner />
            {m.photo_import_opening_pdf()}
          </p>
        )}
        {step && <Steps step={step} total={pages.length} />}
        {(step?.name === "wait" || step?.name === "read") && (
          <Button
            type="button"
            className="h-13 w-full text-base font-semibold"
            onClick={() => void onLeave()}
          >
            {m.import_background()}
          </Button>
        )}
        {reading ? (
          <Button
            type="button"
            variant="secondary"
            className="h-13 w-full text-base font-semibold"
            onClick={() => {
              request.current?.abort(cancelled)
              setStep(null)
            }}
          >
            {m.photo_import_cancel()}
          </Button>
        ) : (
          <Button
            type="button"
            className="h-13 w-full text-base font-semibold"
            disabled={opening || pages.length === 0}
            onClick={() => void handleRead()}
          >
            {m.photo_import_read()}
          </Button>
        )}
      </div>
    </div>
  )
}

function stepLabel(step: Step, total: number): string {
  switch (step.name) {
    case "prepare":
      return m.photo_import_step_prepare_page({ page: step.page, total })
    case "send":
      return m.photo_import_step_send()
    case "read":
      return m.photo_import_step_read()
    case "wait":
      return m.import_step_wait()
  }
}

const Spinner = () => (
  <SpinnerGapIcon
    aria-hidden="true"
    className="size-5 shrink-0 animate-spin text-primary motion-reduce:animate-none"
  />
)

/** The steps of a reading: those done, the current one, and those to come. */
function Steps({ step, total }: { step: Step; total: number }) {
  const current = { prepare: 0, send: 1, wait: 2, read: 2 }[step.name]
  const labels = [
    m.photo_import_step_prepare(),
    m.photo_import_step_send(),
    m.photo_import_step_read(),
  ]
  return (
    <ol
      aria-label={m.photo_import_steps()}
      className="flex flex-col gap-1.5 pb-1 text-sm"
    >
      {labels.map((label, index) => (
        <li
          key={label}
          aria-current={index === current ? "step" : undefined}
          className={cn(
            "flex items-start gap-2",
            index !== current && "text-muted-foreground"
          )}
        >
          {index < current ? (
            <CheckCircleIcon
              weight="fill"
              aria-hidden="true"
              className="size-5 shrink-0 text-primary"
            />
          ) : index === current ? (
            <Spinner />
          ) : (
            <CircleIcon aria-hidden="true" className="size-5 shrink-0" />
          )}
          <span>
            <span className={cn(index === current && "font-semibold")}>
              {index === current ? stepLabel(step, total) : label}
            </span>
            {index === 2 && (
              <span className="block text-muted-foreground">
                {m.photo_import_reading_hint()}
              </span>
            )}
          </span>
        </li>
      ))}
    </ol>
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
