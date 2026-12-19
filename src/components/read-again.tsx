import { SpinnerGapIcon } from "@phosphor-icons/react"
import { useEffect, useId, useState } from "react"
import { statusText } from "@/components/pending-imports"
import { Button } from "@/components/ui/button"
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select"
import { m } from "@/paraglide/messages"
import type { SecondReading } from "@/recipes/import-status"

/** Asks for a second reading of a recipe's pages, and follows it. */
export function ReadAgain({
  models,
  second,
  start,
  retry,
  cancel,
  refresh,
  interval = 2000,
}: {
  /** The one to suggest first. */
  models: string[]
  second: SecondReading | null
  start: (model: string) => Promise<unknown>
  retry: (id: string) => Promise<unknown>
  cancel: (id: string) => Promise<unknown>
  refresh: () => Promise<unknown>
  interval?: number
}) {
  const modelId = useId()
  const titleId = useId()
  const [model, setModel] = useState(models[0] ?? "")
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const status = second?.status
  const active = status === "waiting" || status === "reading"
  useEffect(() => {
    if (!active) return
    const timer = setInterval(() => {
      // The next one will do if this one is lost.
      if (document.visibilityState === "visible") refresh().catch(() => {})
    }, interval)
    return () => clearInterval(timer)
  }, [active, refresh, interval])

  async function run(action: () => Promise<unknown>) {
    setBusy(true)
    setFailed(false)
    try {
      await action()
      await refresh()
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }

  // Once read, the form compares.
  if (status === "done" || (!second && models.length === 0)) return null
  return (
    <section
      aria-labelledby={titleId}
      className="flex flex-col gap-3 rounded-2xl border border-border-soft bg-card px-4 py-3 text-sm"
    >
      <h2 id={titleId} className="font-semibold">
        {m.second_reading_title()}
      </h2>
      <div aria-live="polite" className="contents">
        {second && (
          <p className="flex items-center gap-1.5 text-muted-foreground">
            {status === "reading" && (
              <SpinnerGapIcon
                aria-hidden="true"
                className="size-4 shrink-0 animate-spin text-primary motion-reduce:animate-none"
              />
            )}
            <span>{statusText(second)}</span>
          </p>
        )}
      </div>
      {second ? (
        <div className="flex flex-wrap gap-2">
          {(status === "failed" || second.retryInMinutes !== null) && (
            <Button
              type="button"
              variant="secondary"
              className="h-11 bg-primary-soft text-primary"
              disabled={busy}
              onClick={() => void run(() => retry(second.id))}
            >
              {m.second_reading_retry()}
            </Button>
          )}
          <Button
            type="button"
            variant="secondary"
            className="h-11"
            disabled={busy}
            onClick={() => void run(() => cancel(second.id))}
          >
            {m.photo_import_cancel()}
          </Button>
        </div>
      ) : (
        <>
          <p className="text-muted-foreground">
            {m.second_reading_description()}
          </p>
          <div className="flex items-end gap-2">
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <label
                htmlFor={modelId}
                className="text-xs text-muted-foreground"
              >
                {m.second_reading_model()}
              </label>
              <NativeSelect
                id={modelId}
                className="w-full"
                value={model}
                disabled={busy}
                onChange={(event) => setModel(event.target.value)}
              >
                {models.map((name) => (
                  <NativeSelectOption key={name} value={name}>
                    {name}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </div>
            <Button
              type="button"
              variant="secondary"
              className="h-11 bg-primary-soft text-primary"
              disabled={busy}
              onClick={() => void run(() => start(model))}
            >
              {m.second_reading_start()}
            </Button>
          </div>
        </>
      )}
      <p aria-live="polite" className="text-destructive empty:hidden">
        {failed && m.recipe_edit_error_failed()}
      </p>
    </section>
  )
}
