// Imported by the database schema: keep it free of path aliases.
import type { AiError } from "../ai/ai.schema"

/** A paused import is waiting too: it has a time to try again. */
export const importStatuses = ["waiting", "reading", "done", "failed"] as const

export type ImportStatus = (typeof importStatuses)[number]

export type ImportError =
  | AiError
  /** The pages were read, and show no recipe. */
  | "NO_RECIPE"
  /** The app failed, or was stopped several times in the middle. */
  | "FAILED"

/** What someone following an import needs to know. */
export type ImportState = {
  status: ImportStatus
  error: ImportError | null
  /** When a limit or an outage has paused it. */
  retryInMinutes: number | null
  /** Once done. */
  recipeId: string | null
}

/** An import that has not given a recipe yet. */
export type PendingImport = Omit<ImportState, "recipeId"> & {
  id: string
  firstPageId: string | null
}
