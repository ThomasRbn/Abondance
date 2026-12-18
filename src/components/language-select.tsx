import { useId, useState } from "react"
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from "@/components/ui/field"
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select"
import { isLocale, languageName } from "@/lib/locale"
import { m } from "@/paraglide/messages"
import { getLocale, type Locale, locales, setLocale } from "@/paraglide/runtime"

/**
 * Switches the interface language. When `persist` is supplied (for signed-in
 * users), saves the choice to their account before reloading in the new locale.
 */
export function LanguageSelect({
  persist,
  showDescription = true,
}: {
  persist?: (locale: Locale) => Promise<unknown>
  showDescription?: boolean
}) {
  const id = useId()
  const [value, setValue] = useState<Locale>(getLocale)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)

  async function handleChange(next: string) {
    if (!isLocale(next)) return
    const previous = value
    setValue(next)
    setFailed(false)

    if (!persist) {
      setLocale(next)
      return
    }

    setBusy(true)
    try {
      await persist(next)
      setLocale(next)
    } catch {
      setValue(previous)
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Field>
      <FieldLabel htmlFor={id}>{m.language_label()}</FieldLabel>
      <NativeSelect
        id={id}
        className="w-full"
        value={value}
        disabled={busy}
        onChange={(event) => void handleChange(event.target.value)}
      >
        {locales.map((locale) => (
          <NativeSelectOption key={locale} value={locale} lang={locale}>
            {languageName(locale)}
          </NativeSelectOption>
        ))}
      </NativeSelect>
      {showDescription && (
        <FieldDescription>{m.language_description()}</FieldDescription>
      )}
      {failed && <FieldError>{m.settings_save_failed()}</FieldError>}
    </Field>
  )
}
