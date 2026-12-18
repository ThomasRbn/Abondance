import type { readVersion } from "@/env"

export type AboutInfo = {
  version: string
  commit: string | null
  builtAt: string | null
}

/** Formats build metadata for display, dropping invalid timestamps cleanly. */
export function formatAbout(
  raw: ReturnType<typeof readVersion>,
  formatDate: (
    value: Date,
    style?: Intl.DateTimeFormatOptions["dateStyle"]
  ) => string
): AboutInfo {
  let builtAt: string | null = null
  if (raw.builtAt) {
    const parsed = new Date(raw.builtAt)
    if (!Number.isNaN(parsed.getTime())) {
      builtAt = formatDate(parsed, "medium")
    }
  }
  return {
    version: raw.version,
    commit: raw.commit,
    builtAt,
  }
}
