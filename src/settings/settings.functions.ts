import { createServerFn } from "@tanstack/react-start"
import { requireCurrentSession } from "@/auth/session.server"
import { getDb } from "@/db/index.server"
import { readVersion } from "@/env"
import {
  createFormatter,
  currencyOptions,
  regionalSettingsSchema,
  regionOptions,
} from "@/lib/regional"
import { getLocale } from "@/paraglide/runtime"
import { formatAbout } from "./about"
import { readSettings, writeRegionalSettings } from "./settings.server"

export const getSettings = createServerFn({ method: "GET" }).handler(
  async () => {
    await requireCurrentSession()
    return readSettings(getDb())
  }
)

// A fixed date, so the preview does not change from one day to the next.
const previewDate = new Date(2026, 11, 24)
const previewPrice = 1234.5

/**
 * What the settings screen shows, named and sorted on the server: browsers
 * name and sort countries slightly differently from Node, which would break
 * hydration.
 */
export const getRegionalChoices = createServerFn({ method: "GET" }).handler(
  async () => {
    await requireCurrentSession()
    const language = getLocale()
    const { region, currency } = await readSettings(getDb())
    const format = createFormatter(language, { region, currency })
    return {
      regions: regionOptions(language),
      currencies: currencyOptions(language),
      preview: `${format.date(previewDate, "full")} · ${format.currency(previewPrice)}`,
      about: formatAbout(readVersion(), format.date),
    }
  }
)

export const updateRegionalSettings = createServerFn({ method: "POST" })
  .validator(regionalSettingsSchema)
  .handler(async ({ data }) => {
    await requireCurrentSession()
    return writeRegionalSettings(getDb(), data)
  })
