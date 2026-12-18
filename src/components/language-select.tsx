import { useId } from "react"
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field"
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select"
import { isLocale, languageName } from "@/lib/locale"
import { m } from "@/paraglide/messages"
import { getLocale, locales, setLocale } from "@/paraglide/runtime"

/** Stores the chosen language in a cookie and reloads the page in it. */
export function LanguageSelect() {
  const id = useId()

  return (
    <Field>
      <FieldLabel htmlFor={id}>{m.language_label()}</FieldLabel>
      <NativeSelect
        id={id}
        className="w-full"
        defaultValue={getLocale()}
        onChange={(event) => {
          const locale = event.target.value
          if (isLocale(locale)) setLocale(locale)
        }}
      >
        {locales.map((locale) => (
          <NativeSelectOption key={locale} value={locale} lang={locale}>
            {languageName(locale)}
          </NativeSelectOption>
        ))}
      </NativeSelect>
      <FieldDescription>{m.language_description()}</FieldDescription>
    </Field>
  )
}
