import { randomBytes } from "node:crypto"
import { Client } from "pg"

/** The test database, from TEST_DATABASE_URL: tests that need it skip without it. */
export const testDatabaseUrl = process.env.TEST_DATABASE_URL

function withDatabase(url: string, name: string): string {
  const next = new URL(url)
  next.pathname = `/${name}`
  return next.toString()
}

async function admin(url: string, statement: string): Promise<void> {
  const client = new Client({ connectionString: withDatabase(url, "postgres") })
  await client.connect()
  try {
    await client.query(statement)
  } finally {
    await client.end()
  }
}

/** Creates an empty database for one test, and drops it afterwards. */
export async function createTemporaryDatabase(url: string) {
  const name = `abondance_test_${randomBytes(6).toString("hex")}`
  await admin(url, `create database "${name}"`)
  return {
    name,
    url: withDatabase(url, name),
    async drop() {
      await admin(url, `drop database if exists "${name}" with (force)`)
    },
  }
}
