import { useRouter } from "@tanstack/react-router"
import { useServerFn } from "@tanstack/react-start"
import { useId, useState } from "react"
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

/** Region and currency, shared by the household. Saved as soon as they change. */
type Option = { code: string; name: string }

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

  async function change(next: RegionalSettings) {
    setValues(next)
    setStatus("saving")
    try {
      await save({ data: next })
      await router.invalidate({ sync: true })
      setStatus("saved")
    } catch {
      setStatus("failed")
    }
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
