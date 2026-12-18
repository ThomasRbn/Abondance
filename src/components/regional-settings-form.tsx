import { useRouter } from "@tanstack/react-router"
import { useServerFn } from "@tanstack/react-start"
import { useId, useRef, useState } from "react"
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field"
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select"
import type { RegionalSettings } from "@/lib/regional"
import { m } from "@/paraglide/messages"
import { updateRegionalSettings } from "@/settings/settings.functions"

type Status = "idle" | "saving" | "saved" | "failed"

type Option = { code: string; name: string }

/** Region and currency, shared by the household. Saved as soon as they change. */
export function RegionalSettingsForm({
  initial,
  regions,
  currencies,
  preview,
}: {
  initial: RegionalSettings
  regions: Option[]
  currencies: Option[]
  /** A date and a price in the saved format. */
  preview: string
}) {
  const router = useRouter()
  const save = useServerFn(updateRegionalSettings)
  const [values, setValues] = useState(initial)
  const [status, setStatus] = useState<Status>("idle")
  const regionId = useId()
  const currencyId = useId()

  // The last values the server stored, to go back to when a save fails.
  const saved = useRef(initial)
  // The values the page's data was last loaded with, preview included, or
  // null when a reload failed and the preview may be out of date.
  const loaded = useRef<RegionalSettings | null>(initial)
  // Only the latest change may report its outcome: an older save that ends
  // late must not show "Saved" or "Failed" for a newer one.
  const latest = useRef(0)
  // Saves run one after another, so the server stores them in order.
  const queue = useRef<Promise<unknown>>(Promise.resolve())

  async function change(next: RegionalSettings) {
    const request = ++latest.current
    setValues(next)
    setStatus("saving")

    let ok = true
    try {
      const saving = queue.current.then(() => save({ data: next }))
      queue.current = saving.catch(() => {})
      await saving
      saved.current = next
    } catch {
      ok = false
    }
    if (request !== latest.current) return

    if (!ok) setValues(saved.current)
    // Reload when the server holds something new, even if this save failed
    // after an earlier one succeeded.
    if (saved.current !== loaded.current) {
      loaded.current = saved.current
      try {
        await router.invalidate({ sync: true })
      } catch {
        // The save worked; only the preview is stale. Reload it next time.
        loaded.current = null
      }
    }
    if (request === latest.current) setStatus(ok ? "saved" : "failed")
  }

  return (
    <FieldGroup>
      <Field>
        <FieldLabel htmlFor={regionId}>{m.settings_region_label()}</FieldLabel>
        <NativeSelect
          id={regionId}
          className="w-full"
          value={values.region}
          onChange={(event) =>
            change({ ...values, region: event.target.value })
          }
        >
          {regions.map((region) => (
            <NativeSelectOption key={region.code} value={region.code}>
              {region.name}
            </NativeSelectOption>
          ))}
        </NativeSelect>
        <FieldDescription>{m.settings_region_description()}</FieldDescription>
      </Field>

      <Field>
        <FieldLabel htmlFor={currencyId}>
          {m.settings_currency_label()}
        </FieldLabel>
        <NativeSelect
          id={currencyId}
          className="w-full"
          value={values.currency}
          onChange={(event) =>
            change({ ...values, currency: event.target.value })
          }
        >
          {currencies.map((currency) => (
            <NativeSelectOption key={currency.code} value={currency.code}>
              {m.settings_currency_option({
                name: currency.name,
                code: currency.code,
              })}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      </Field>

      <div className="flex flex-col gap-1 rounded-2xl bg-muted p-4 text-sm">
        <span className="text-muted-foreground">{m.settings_example()}</span>
        <span className="font-medium">{preview}</span>
      </div>

      <div aria-live="polite" className="min-h-5 text-sm">
        {status === "saving" && (
          <span className="text-muted-foreground">{m.settings_saving()}</span>
        )}
        {status === "saved" && (
          <span className="text-muted-foreground">{m.settings_saved()}</span>
        )}
        {status === "failed" && (
          <FieldError>{m.settings_save_failed()}</FieldError>
        )}
      </div>
    </FieldGroup>
  )
}
