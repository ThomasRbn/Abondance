// Applies pending database migrations: node scripts/migrate.ts
// Runs with plain Node, no build step.
import { drizzle } from "drizzle-orm/node-postgres"
import { migrate } from "drizzle-orm/node-postgres/migrator"
import { createPool } from "../src/db/pool.ts"
import { readEnv } from "../src/env.ts"

export async function migrateDatabase(databaseUrl: string): Promise<void> {
  // No query timeout: a migration may take a while on a large database.
  const pool = createPool(databaseUrl)
  try {
    await migrate(drizzle({ client: pool }), { migrationsFolder: "./drizzle" })
  } finally {
    await pool.end()
  }
}

if (import.meta.main) {
  await migrateDatabase(readEnv().DATABASE_URL)
  console.log("Database migrations applied.")
}
