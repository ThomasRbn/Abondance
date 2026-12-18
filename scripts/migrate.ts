// Applies pending database migrations: node scripts/migrate.ts
// Runs with plain Node, no build step.
import { drizzle } from "drizzle-orm/node-postgres"
import { migrate } from "drizzle-orm/node-postgres/migrator"
import { Pool } from "pg"
import { readEnv } from "../src/env.ts"

export async function migrateDatabase(databaseUrl: string): Promise<void> {
  const pool = new Pool({ connectionString: databaseUrl })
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
