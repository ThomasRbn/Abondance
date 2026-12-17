import { drizzle } from "drizzle-orm/node-postgres"
import { migrate } from "drizzle-orm/node-postgres/migrator"
import { Pool } from "pg"
import * as schema from "./schema"

export function createDb(connectionString: string) {
  const pool = new Pool({ connectionString })
  const db = drizzle({ client: pool, schema, casing: "snake_case" })
  return { db, pool }
}

export type Database = ReturnType<typeof createDb>["db"]

export function runMigrations(db: Database) {
  return migrate(db, { migrationsFolder: "./drizzle" })
}
