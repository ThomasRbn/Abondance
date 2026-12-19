import { z } from "zod"

/** A day without a time or a time zone, such as "2026-12-24". */
export type Day = string

/** Wide enough for any plan, and always a date that PostgreSQL accepts. */
export const daySchema = z.iso
  .date()
  .refine((day) => day >= "2000-01-01" && day <= "2999-12-31")

/** The day it is here, for the server or the device that asks. */
export function today(now = new Date()): Day {
  const part = (value: number) => String(value).padStart(2, "0")
  return `${now.getFullYear()}-${part(now.getMonth() + 1)}-${part(now.getDate())}`
}

/** Midnight in UTC: no clock change can turn it into another day. */
export const dateOf = (day: Day) => new Date(`${day}T00:00:00Z`)

export function addDays(day: Day, count: number): Day {
  const date = dateOf(day)
  date.setUTCDate(date.getUTCDate() + count)
  return date.toISOString().slice(0, 10)
}

/** The first day of the week of a day. Days go from 1, Monday, to 7. */
export function weekStart(day: Day, firstDay: number): Day {
  return addDays(day, -((dateOf(day).getUTCDay() - firstDay + 7) % 7))
}

/** Monday in France, Sunday in the United States. Only asked on the server. */
export function firstDayOf(region: string): number {
  const locale: Intl.Locale & {
    getWeekInfo?: () => { firstDay: number }
    weekInfo?: { firstDay: number }
  } = new Intl.Locale(`und-${region}`)
  return (locale.getWeekInfo?.() ?? locale.weekInfo)?.firstDay ?? 1
}
