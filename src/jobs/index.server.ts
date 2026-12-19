import { getDb } from "@/db/index.server"
import { readEnv } from "@/env"
import { getStorage } from "@/photos/storage.server"
import { readNextImport } from "@/recipes/imports.server"
import { type Jobs, startJobs } from "./jobs.server"

let jobs: Promise<Jobs> | undefined

/** The app's job queue, started on first use: when the server starts. */
export function getJobs(): Promise<Jobs> {
  const { DATABASE_URL, APP_ROLE } = readEnv()
  jobs ??= startJobs(
    DATABASE_URL,
    APP_ROLE === "web"
      ? null
      : (pauseMinutes) => readNextImport(getDb(), getStorage(), pauseMinutes)
  )
  return jobs
}

export async function stopJobs(): Promise<void> {
  await (await jobs)?.stop()
}
