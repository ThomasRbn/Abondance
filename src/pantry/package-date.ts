import type { AiError } from "@/ai/ai.schema"
import type { CopiedDate } from "@/ai/tasks"
import { addDays, type Day, daySchema } from "@/meals/week"
import { sentHeader } from "@/photos/sizes"
import { preparePage } from "@/recipes/photo-import"

/** What a photo says. Someone checks the day before it is saved. */
export type DateAnswer =
  | { status: "read"; day: Day; printed: string }
  /** The model saw none, or not enough of it. */
  | { status: "none" }
  | { status: "failed"; error: AiError }

const pad = (value: number) => String(value).padStart(2, "0")

/** The day copied from a package, or null rather than a guess. */
export function dayOfCopy(
  { day, month, year }: CopiedDate,
  today: Day
): Day | null {
  if (month === null) return null
  const isWhole = [day ?? 1, month, year ?? 0].every(
    (value) => Number.isInteger(value) && value >= 0
  )
  if (!isWhole) return null
  const inYear = (full: number): Day | null => {
    // "End of March 2027" is its last day.
    const last = new Date(Date.UTC(full, month, 0)).getUTCDate()
    const text = `${full}-${pad(month)}-${pad(day ?? last)}`
    return daySchema.safeParse(text).data ?? null
  }
  if (year !== null) return inYear(year < 100 ? 2000 + year : year)
  // Without a year, only a whole day near today is clear enough.
  if (day === null) return null
  const now = Number(today.slice(0, 4))
  const near = [now - 1, now, now + 1].map(inYear)
  return (
    near.find(
      (date) =>
        date !== null &&
        date >= addDays(today, -60) &&
        date <= addDays(today, 120)
    ) ?? null
  )
}

/** Sends a photo of the date on a package. It is not kept. */
export async function readPackageDate(
  photo: File,
  signal: AbortSignal
): Promise<DateAnswer> {
  const body = new FormData()
  body.append("photo", await preparePage(photo, 0))
  const response = await fetch("/api/pantry/date", {
    method: "POST",
    headers: { [sentHeader]: "1" },
    body,
    signal,
  })
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  return response.json()
}
