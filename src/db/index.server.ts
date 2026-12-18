import { readEnv } from "@/env"
import { createDb, type Database } from "./client"

let db: Database | undefined

/** The app's database connection, opened on first use. */
export function getDb(): Database {
  db ??= createDb(readEnv().DATABASE_URL).db
  return db
}
