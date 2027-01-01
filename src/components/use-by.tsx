import { CameraIcon } from "@phosphor-icons/react"
import { cn } from "cn"
import { useEffect, useId, useRef, useState } from "react"
import { aiErrorMessage } from "@/components/ai-error"
import { Button } from "@/components/ui/button"
import { FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import type { Formatter } from "@/lib/regional"
import { addDays, type Day, dateOf, daySchema } from "@/meals/week"
import type { DateAnswer } from "@/pantry/package-date"
import type { UseBy } from "@/pantry/use-by"
import { m } from "@/paraglide/messages"
import { photoTypes } from "@/photos/sizes"

export type ReadDate = (photo: File, signal: AbortSignal) => Promise<DateAnswer>

/** What is risky rarely keeps longer: its date is two taps away. */
const nearDays = Array.from({ length: 14 }, (_, index) => index)

const dayText = (
  day: Day,
  format: Formatter,
  options: Intl.DateTimeFormatOptions
) =>
  new Intl.DateTimeFormat(format.locale, {
    ...options,
    timeZone: "UTC",
  }).format(dateOf(day))

function textOf(useBy: UseBy | null, today: Day, format: Formatter): string {
  if (!useBy) return m.use_by_none()
  if (useBy.source === "unknown") return m.use_by_unknown()
  const isNear = useBy.day.slice(0, 4) === today.slice(0, 4)
  const day = dayText(useBy.day, format, {
    day: "numeric",
    month: "short",
    ...(!isNear && { year: "numeric" }),
  })
  const isPassed = useBy.day < today
  if (useBy.source === "estimated") {
    return isPassed
      ? m.use_by_estimated_passed({ day })
      : m.use_by_estimated({ day })
  }
  return isPassed ? m.use_by_passed({ day }) : m.use_by_entered({ day })
}

/** The date, and how it is known: an estimate never looks certain. */
export function UseByBadge({
  useBy,
  today,
  format,
}: {
  useBy: UseBy | null
  today: Day
  format: Formatter
}) {
  const isPassed =
    useBy !== null && useBy.source !== "unknown" && useBy.day < today
  return (
    <p
      className={cn(
        "min-w-0 text-sm text-muted-foreground",
        useBy && "rounded-lg border border-transparent px-2 py-0.5",
        useBy?.source === "estimated" && "border-dashed border-current",
        useBy?.source === "unknown" && "px-0 font-medium text-warning-ink",
        useBy?.source === "entered" &&
          "bg-secondary font-medium text-foreground",
        isPassed && "bg-warning-soft font-medium text-warning-ink"
      )}
    >
      {textOf(useBy, today, format)}
    </p>
  )
}

/** The use-by date, how it is known, and a way to say what the package says. */
export function UseByLine({
  name,
  useBy,
  today,
  readDate,
  format,
  busy,
  onSave,
}: {
  name: string
  /** Null when it does not matter. */
  useBy: UseBy | null
  today: Day
  /** Null without an AI that reads photos. */
  readDate: ReadDate | null
  format: Formatter
  busy: boolean
  /** Whether it was saved. */
  onSave: (useBy: Day | null) => Promise<boolean>
}) {
  const id = useId()
  const toggle = useRef<HTMLButtonElement>(null)
  const other = useRef<HTMLInputElement>(null)
  const [isAsking, setIsAsking] = useState(false)
  const [isInvalid, setIsInvalid] = useState(false)
  const picker = useRef<HTMLInputElement>(null)
  const reading = useRef<AbortController | null>(null)
  const [isReading, setIsReading] = useState(false)
  /** What the photo says, or why it says nothing. */
  const [photoNote, setPhotoNote] = useState<string | null>(null)
  useEffect(() => () => reading.current?.abort(), [])
  const entered = useBy?.source === "entered" ? useBy.day : null

  function forgetPhoto() {
    reading.current?.abort()
    setIsReading(false)
    setPhotoNote(null)
  }

  async function save(day: Day | null) {
    if (busy) return
    setIsInvalid(false)
    forgetPhoto()
    if (await onSave(day)) setIsAsking(false)
  }

  /** Fills the field, and leaves it to people to check and save. */
  async function read(photo: File) {
    if (!readDate) return
    forgetPhoto()
    setIsInvalid(false)
    setIsReading(true)
    const controller = new AbortController()
    reading.current = controller
    let note: string
    try {
      const answer = await readDate(photo, controller.signal)
      if (controller.signal.aborted) return
      setIsInvalid(false)
      if (answer.status === "read") {
        note = m.use_by_photo_read({ text: answer.printed })
        if (other.current) {
          other.current.value = answer.day
          other.current.focus()
        }
      } else {
        note =
          answer.status === "none"
            ? m.use_by_photo_none()
            : aiErrorMessage(answer.error)
      }
    } catch {
      if (controller.signal.aborted) return
      note = m.use_by_photo_failed()
    }
    setPhotoNote(note)
    setIsReading(false)
  }

  return (
    <div className="flex flex-col">
      <div className="flex items-center justify-between gap-3">
        <UseByBadge useBy={useBy} today={today} format={format} />
        <Button
          ref={toggle}
          variant="ghost"
          className="h-11 shrink-0 px-3 text-primary"
          aria-label={
            entered
              ? m.use_by_change_named({ name })
              : m.use_by_enter_named({ name })
          }
          aria-expanded={isAsking}
          aria-controls={isAsking ? `${id}-form` : undefined}
          onClick={() => {
            setIsInvalid(false)
            forgetPhoto()
            setIsAsking(!isAsking)
          }}
        >
          {entered ? m.use_by_change() : m.use_by_enter()}
        </Button>
      </div>
      {isAsking && (
        <form
          id={`${id}-form`}
          noValidate
          aria-label={`${m.use_by_question()} (${name})`}
          className="flex flex-col gap-3 pt-1 pb-3"
          onSubmit={(event) => {
            event.preventDefault()
            // Read from the field: a date half typed has no value.
            const day = daySchema.safeParse(other.current?.value)
            if (day.success) {
              void save(day.data)
              return
            }
            setIsInvalid(true)
            other.current?.focus()
          }}
        >
          <div className="grid grid-cols-7 gap-1">
            {nearDays.map((count) => {
              const day = addDays(today, count)
              return (
                <Button
                  key={day}
                  type="button"
                  variant={day === entered ? "default" : "outline"}
                  className="h-13 min-w-0 flex-col gap-0 px-0"
                  aria-label={dayText(day, format, { dateStyle: "full" })}
                  aria-pressed={day === entered}
                  aria-disabled={busy}
                  onClick={() => void save(day)}
                >
                  <span className="text-xs font-normal">
                    {dayText(day, format, { weekday: "short" })}
                  </span>
                  <span>{dateOf(day).getUTCDate()}</span>
                </Button>
              )
            })}
          </div>
          {readDate && (
            <>
              <input
                ref={picker}
                type="file"
                accept={photoTypes}
                capture="environment"
                hidden
                aria-label={m.use_by_photo()}
                onChange={({ target }) => {
                  const [photo] = target.files ?? []
                  // The same photo can be chosen again.
                  target.value = ""
                  if (photo) void read(photo)
                }}
              />
              <Button
                type="button"
                variant="outline"
                className="h-11"
                aria-disabled={busy || isReading}
                onClick={() => {
                  if (!busy && !isReading) picker.current?.click()
                }}
              >
                <CameraIcon aria-hidden="true" />
                {isReading ? m.use_by_photo_reading() : m.use_by_photo()}
              </Button>
            </>
          )}
          {/* Always there: what appears with its text may not be read out. */}
          <p
            id={`${id}-photo`}
            role="status"
            className="text-sm wrap-anywhere empty:-mt-3"
          >
            {photoNote}
          </p>
          <div className="flex flex-col gap-1">
            <FieldLabel
              htmlFor={`${id}-other`}
              className="text-xs text-muted-foreground"
            >
              {m.use_by_other()}
            </FieldLabel>
            <div className="flex gap-2">
              <Input
                // Another date, after an undo, replaces the old one.
                key={entered}
                ref={other}
                id={`${id}-other`}
                type="date"
                className="min-w-0 flex-1"
                min="2000-01-01"
                max="2999-12-31"
                defaultValue={entered ?? ""}
                aria-invalid={isInvalid ? true : undefined}
                aria-describedby={
                  isInvalid
                    ? `${id}-problem`
                    : photoNote
                      ? `${id}-photo`
                      : undefined
                }
              />
              <Button
                type="submit"
                variant="outline"
                className="h-11 px-5"
                aria-disabled={busy}
              >
                {m.week_save()}
              </Button>
            </div>
          </div>
          <p
            id={`${id}-problem`}
            aria-live="polite"
            className="text-sm text-destructive empty:hidden"
          >
            {isInvalid && m.use_by_invalid()}
          </p>
          <div className="flex gap-2">
            {entered && (
              <Button
                type="button"
                variant="ghost"
                className="h-11"
                aria-disabled={busy}
                onClick={() => void save(null)}
              >
                {m.use_by_remove()}
              </Button>
            )}
            <Button
              type="button"
              variant="ghost"
              className="h-11"
              onClick={() => {
                forgetPhoto()
                setIsAsking(false)
                toggle.current?.focus()
              }}
            >
              {m.shopping_cancel()}
            </Button>
          </div>
        </form>
      )}
    </div>
  )
}
