import { z } from "zod"
import { capitalize } from "./utils"

/**
 * Countries and regions people can live in: ISO 3166-1 alpha-2 codes, plus
 * Kosovo (XK). Their names come from the browser, in the interface language.
 */
export const regionCodes: readonly string[] = [
  "AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE",
  "BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD",
  "CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM",
  "DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF",
  "GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU",
  "ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN",
  "KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME",
  "MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA",
  "NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM",
  "PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI",
  "SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK",
  "TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI",
  "VN VU WF WS XK YE YT ZA ZM ZW",
]
  .join(" ")
  .split(" ")

/** Currencies in circulation: ISO 4217 codes. */
export const currencyCodes: readonly string[] = [
  "AED AFN ALL AMD AOA ARS AUD AWG AZN BAM BBD BDT BGN BHD BIF BMD",
  "BND BOB BRL BSD BTN BWP BYN BZD CAD CDF CHF CLP CNY COP CRC CUP",
  "CVE CZK DJF DKK DOP DZD EGP ERN ETB EUR FJD FKP GBP GEL GHS GIP",
  "GMD GNF GTQ GYD HKD HNL HTG HUF IDR ILS INR IQD IRR ISK JMD JOD",
  "JPY KES KGS KHR KMF KPW KRW KWD KYD KZT LAK LBP LKR LRD LSL LYD",
  "MAD MDL MGA MKD MMK MNT MOP MRU MUR MVR MWK MXN MYR MZN NAD NGN",
  "NIO NOK NPR NZD OMR PAB PEN PGK PHP PKR PLN PYG QAR RON RSD RUB",
  "RWF SAR SBD SCR SDG SEK SGD SHP SLE SOS SRD SSP STN SVC SYP SZL",
  "THB TJS TMT TND TOP TRY TTD TWD TZS UAH UGX USD UYU UZS VES VND",
  "VUV WST XAF XCD XCG XOF XPF YER ZAR ZMW ZWG",
]
  .join(" ")
  .split(" ")

export const regionalSettingsSchema = z.object({
  region: z.string().refine((code) => regionCodes.includes(code)),
  currency: z.string().refine((code) => currencyCodes.includes(code)),
})

/** Household settings that decide how dates, numbers and prices look. */
export type RegionalSettings = z.infer<typeof regionalSettingsSchema>

/**
 * The locale to format with: the person's language, with the household's
 * region for date order and number style. "en" with "FR" gives "en-FR":
 * English month names, day before month. Where a pair is unknown, the
 * language's own conventions are used.
 */
export function formatLocale(language: string, region: string): string {
  return `${language}-${region}`
}

export type Formatter = ReturnType<typeof createFormatter>

export function createFormatter(language: string, settings: RegionalSettings) {
  const locale = formatLocale(language, settings.region)
  // A value that rounds to zero shows as 0, never -0.
  const signDisplay = "negative"
  const currency = new Intl.NumberFormat(locale, {
    style: "currency",
    currency: settings.currency,
    signDisplay,
  })

  return {
    locale,
    date(
      value: Date,
      style: Intl.DateTimeFormatOptions["dateStyle"] = "medium"
    ): string {
      return new Intl.DateTimeFormat(locale, { dateStyle: style }).format(value)
    },
    number(value: number, options?: Intl.NumberFormatOptions): string {
      return new Intl.NumberFormat(locale, { signDisplay, ...options }).format(
        value
      )
    },
    currency(amount: number): string {
      return currency.format(amount)
    },
  }
}

function sortByName<T extends { name: string }>(items: T[], language: string) {
  return items.sort((a, b) => a.name.localeCompare(b.name, language))
}

/** Regions with their names in the given language, sorted by name. */
export function regionOptions(language: string) {
  const names = new Intl.DisplayNames([language], { type: "region" })
  return sortByName(
    regionCodes.map((code) => ({ code, name: names.of(code) ?? code })),
    language
  )
}

/** Currencies with their names in the given language, sorted by name. */
export function currencyOptions(language: string) {
  const names = new Intl.DisplayNames([language], { type: "currency" })
  return sortByName(
    currencyCodes.map((code) => {
      const name = names.of(code) ?? code
      return { code, name: capitalize(name, language) }
    }),
    language
  )
}
