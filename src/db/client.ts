import { drizzle } from "drizzle-orm/node-postgres"
import { migrate } from "drizzle-orm/node-postgres/migrator"
import { createPool } from "./pool"
import * as schema from "./schema"

export function createDb(connectionString: string) {
  // No page should wait on the database for more than 30 seconds.
  const pool = createPool(connectionString, { queryTimeout: 30_000 })
  const db = drizzle({ client: pool, schema, casing: "snake_case" })
  return { db, pool }
}

export type Database = ReturnType<typeof createDb>["db"]

export type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0]

export function runMigrations(db: Database) {
  return migrate(db, { migrationsFolder: "./drizzle" })
}
