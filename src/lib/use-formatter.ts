import { getRouteApi } from "@tanstack/react-router"
import { useMemo } from "react"
import { getLocale } from "@/paraglide/runtime"
import { createFormatter, type Formatter } from "./regional"

const authedRoute = getRouteApi("/_authed")

/** Formats dates, numbers and prices for the person and their household. */
export function useFormatter(): Formatter {
  const { region, currency } = authedRoute.useLoaderData()
  const language = getLocale()
  return useMemo(
    () => createFormatter(language, { region, currency }),
    [language, region, currency]
  )
}
