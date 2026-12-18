import { createDb, type Database } from "./client"

let db: Database | undefined

/** The app's database connection, opened on first use. */
export function getDb(): Database {
  if (!db) {
    const url = process.env.DATABASE_URL
    if (!url) throw new Error("DATABASE_URL is not set")
    db = createDb(url).db
  }
  return db
}
