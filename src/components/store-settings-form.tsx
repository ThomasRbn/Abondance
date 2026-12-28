import { useId, useState } from "react"
import { Button } from "@/components/ui/button"
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select"
import { m } from "@/paraglide/messages"
import { type Priority, priorities } from "@/store/names"
import {
  type StoreSettings,
  storeSettingsSchema,
  tolerances,
} from "@/store/store.schema"

const priorityLabels: Record<Priority, () => string> = {
  price: m.store_priority_price,
  brand: m.store_priority_brand,
  organic: m.store_priority_organic,
}
const rankLabels = [
  m.store_priority_first,
  m.store_priority_second,
  m.store_priority_third,
]

type Status = "idle" | "saving" | "saved" | "invalid" | "failed"

/** Where the household shops online, and how to choose between products. */
export function StoreSettingsForm({
  initial,
  save,
}: {
  initial: StoreSettings
  save: (settings: StoreSettings) => Promise<void>
}) {
  const id = useId()
  const [retailer, setRetailer] = useState(initial.store?.retailer ?? "")
  const [url, setUrl] = useState(initial.store?.url ?? "")
  const [ranking, setRanking] = useState(initial.priorities)
  const [tolerance, setTolerance] = useState<number>(initial.tolerance)
  const [allowLarger, setAllowLarger] = useState(initial.allowLarger)
  const [status, setStatus] = useState<Status>("idle")
  const busy = status === "saving"

  /** The one that was there takes the other's place: each stays once. */
  function rank(place: number, next: Priority | undefined) {
    if (!next) return
    const from = ranking.indexOf(next)
    setRanking(
      ranking.map((priority, index) =>
        index === place
          ? next
          : index === from
            ? (ranking[place] ?? priority)
            : priority
      )
    )
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const hasStore = retailer.trim() !== "" || url.trim() !== ""
    const input = storeSettingsSchema.safeParse({
      store: hasStore ? { retailer, url } : null,
      priorities: ranking,
      tolerance,
      allowLarger,
    })
    if (!input.success) {
      setStatus("invalid")
      return
    }
    setStatus("saving")
    try {
      await save(input.data)
      setRetailer(input.data.store?.retailer ?? "")
      setUrl(input.data.store?.url ?? "")
      setStatus("saved")
    } catch {
      setStatus("failed")
    }
  }

  return (
    <form
      noValidate
      className="pb-12"
      onChange={() => setStatus("idle")}
      onSubmit={(event) => void handleSubmit(event)}
    >
      <fieldset disabled={busy} className="flex min-w-0 flex-col gap-8">
        <FieldSet>
          <FieldLegend className="font-semibold data-[variant=legend]:text-lg">
            {m.store_store_title()}
          </FieldLegend>
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor={`${id}-retailer`}>
                {m.store_retailer_label()}
              </FieldLabel>
              <Input
                id={`${id}-retailer`}
                maxLength={100}
                value={retailer}
                aria-invalid={status === "invalid"}
                aria-describedby={`${id}-status`}
                onChange={(event) => setRetailer(event.target.value)}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor={`${id}-url`}>
                {m.store_url_label()}
              </FieldLabel>
              <Input
                id={`${id}-url`}
                type="url"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                maxLength={2000}
                value={url}
                aria-invalid={status === "invalid"}
                aria-describedby={`${id}-url-hint ${id}-status`}
                onChange={(event) => setUrl(event.target.value)}
              />
              <FieldDescription id={`${id}-url-hint`}>
                {m.store_url_hint()}
              </FieldDescription>
            </Field>
          </FieldGroup>
        </FieldSet>

        <FieldSet>
          <FieldLegend className="font-semibold data-[variant=legend]:text-lg">
            {m.store_priorities_title()}
          </FieldLegend>
          <FieldDescription>{m.store_priorities_hint()}</FieldDescription>
          <FieldGroup className="gap-4">
            {rankLabels.map((label, place) => (
              <Field key={label()}>
                <FieldLabel htmlFor={`${id}-rank-${place}`}>
                  {label()}
                </FieldLabel>
                <NativeSelect
                  id={`${id}-rank-${place}`}
                  className="w-full"
                  value={ranking[place]}
                  onChange={(event) =>
                    rank(place, priorities[event.target.selectedIndex])
                  }
                >
                  {priorities.map((priority) => (
                    <NativeSelectOption key={priority} value={priority}>
                      {priorityLabels[priority]()}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              </Field>
            ))}
          </FieldGroup>
        </FieldSet>

        <FieldSet>
          <FieldLegend className="font-semibold data-[variant=legend]:text-lg">
            {m.store_sizes_title()}
          </FieldLegend>
          <Field>
            <FieldLabel htmlFor={`${id}-tolerance`}>
              {m.store_tolerance_label()}
            </FieldLabel>
            <NativeSelect
              id={`${id}-tolerance`}
              className="w-full"
              value={tolerance}
              aria-describedby={`${id}-tolerance-hint`}
              onChange={(event) => setTolerance(Number(event.target.value))}
            >
              {tolerances.map((percent) => (
                <NativeSelectOption key={percent} value={percent}>
                  {percent === 0
                    ? m.store_tolerance_none()
                    : m.store_tolerance_option({ percent })}
                </NativeSelectOption>
              ))}
            </NativeSelect>
            <FieldDescription id={`${id}-tolerance-hint`}>
              {m.store_tolerance_hint()}
            </FieldDescription>
          </Field>
          <div className="flex flex-col gap-1">
            <label className="flex min-h-11 w-fit items-center gap-3 text-[15px] font-medium">
              <input
                type="checkbox"
                className="size-5 shrink-0 accent-primary"
                checked={allowLarger}
                aria-describedby={`${id}-larger-hint`}
                onChange={(event) => setAllowLarger(event.target.checked)}
              />
              {m.store_larger_label()}
            </label>
            <FieldDescription id={`${id}-larger-hint`}>
              {m.store_larger_hint()}
            </FieldDescription>
          </div>
        </FieldSet>

        <div className="flex flex-col gap-3">
          <Button type="submit" className="h-13 w-full">
            {m.recipe_edit_save()}
          </Button>
          <div
            id={`${id}-status`}
            aria-live="polite"
            className="min-h-5 text-sm text-muted-foreground"
          >
            {status === "saving" && m.settings_saving()}
            {status === "saved" && m.settings_saved()}
            {status === "invalid" && (
              <FieldError>{m.store_error_input()}</FieldError>
            )}
            {status === "failed" && (
              <FieldError>{m.settings_save_failed()}</FieldError>
            )}
          </div>
        </div>
      </fieldset>
    </form>
  )
}
