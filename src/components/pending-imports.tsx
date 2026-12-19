import {
  ArrowClockwiseIcon,
  SpinnerGapIcon,
  TrashIcon,
} from "@phosphor-icons/react"
import { useEffect, useState } from "react"
import { importErrorMessage } from "@/components/ai-error"
import { Button } from "@/components/ui/button"
import { m } from "@/paraglide/messages"
import type { PendingImport } from "@/recipes/import-status"

export function statusText({
  status,
  error,
  retryInMinutes,
}: Pick<PendingImport, "status" | "error" | "retryInMinutes">): string {
  if (status === "reading") return m.import_reading()
  if (error && retryInMinutes !== null) {
    const retry =
      retryInMinutes === 1
        ? m.import_retry_one()
        : m.import_retry_other({ count: retryInMinutes })
    return `${importErrorMessage(error)} ${retry}`
  }
  if (status === "failed") return importErrorMessage(error ?? "FAILED")
  return m.import_waiting()
}

/** Pages still to be read, or that could not be. */
export function PendingImports({
  imports,
  refresh,
  retry,
  remove,
  interval = 4000,
}: {
  imports: PendingImport[]
  refresh: () => Promise<void>
  retry: (id: string) => Promise<unknown>
  remove: (id: string) => Promise<unknown>
  interval?: number
}) {
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const active = imports.some(({ status }) => status !== "failed")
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

  return (
    <section
      aria-labelledby="imports-title"
      className="flex flex-col rounded-2xl border border-border-soft bg-card px-4 pt-3 pb-1"
    >
      <h2 id="imports-title" className="font-semibold">
        {m.import_list_title()}
      </h2>
      <ul>
        {imports.map((item, index) => {
          const { id, status, retryInMinutes, firstPageId } = item
          const row = m.import_name({ number: index + 1 })
          const stopped = status === "failed" || retryInMinutes !== null
          return (
            <li
              key={id}
              className="flex items-center gap-3 border-border-soft py-2 not-first:border-t"
            >
              <div className="size-11 shrink-0 overflow-hidden rounded-lg bg-secondary">
                {firstPageId && (
                  <img
                    src={`/api/photos/${firstPageId}/small`}
                    alt=""
                    className="size-full object-cover"
                  />
                )}
              </div>
              <div className="min-w-0 flex-1 text-sm">
                <p className="font-medium">{row}</p>
                <p className="flex items-center gap-1.5 text-muted-foreground">
                  {status === "reading" && (
                    <SpinnerGapIcon
                      aria-hidden="true"
                      className="size-4 shrink-0 animate-spin text-primary motion-reduce:animate-none"
                    />
                  )}
                  <span>{statusText(item)}</span>
                </p>
              </div>
              {stopped && (
                <Button
                  type="button"
                  variant="ghost"
                  className="size-11 text-primary [&_svg]:size-5"
                  aria-label={m.import_retry({ row })}
                  disabled={busy}
                  onClick={() => void run(() => retry(id))}
                >
                  <ArrowClockwiseIcon aria-hidden="true" />
                </Button>
              )}
              <Button
                type="button"
                variant="ghost"
                className="size-11 text-muted-foreground [&_svg]:size-5"
                aria-label={m.recipe_edit_remove({ row })}
                disabled={busy}
                onClick={() => {
                  if (window.confirm(m.import_remove_confirm())) {
                    void run(() => remove(id))
                  }
                }}
              >
                <TrashIcon aria-hidden="true" />
              </Button>
            </li>
          )
        })}
      </ul>
      <p
        aria-live="polite"
        className="pb-2 text-sm text-destructive empty:hidden"
      >
        {failed && m.import_action_failed()}
      </p>
    </section>
  )
}
