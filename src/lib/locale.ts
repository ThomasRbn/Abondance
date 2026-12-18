import { type Locale, locales } from "@/paraglide/runtime"
import { capitalize } from "./utils"

/** Each language's name in that language, so people can find their own. */
export function languageName(locale: Locale): string {
  const name = new Intl.DisplayNames([locale], { type: "language" }).of(locale)
  return name ? capitalize(name, locale) : locale
}

export function isLocale(value: string): value is Locale {
  return locales.some((locale) => locale === value)
}
