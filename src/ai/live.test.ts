import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { createDb } from "@/db/client"
import { createTemporaryDatabase, testDatabaseUrl } from "@/test/database"
import { migrateDatabase } from "../../scripts/migrate"
import { saveProvider, saveTask, testTask } from "./ai.server"
import { aiTasks } from "./names"

// Checks a real service, which may cost money: only when asked to.
const { TEST_AI_URL: url, TEST_AI_KEY: key, TEST_AI_MODEL: model } = process.env

describe.skipIf(!testDatabaseUrl || !url || !model)("a real AI", () => {
  let database: Awaited<ReturnType<typeof createTemporaryDatabase>>
  let connection: ReturnType<typeof createDb>

  beforeAll(async () => {
    process.env.AUTH_SECRET ??= "a".repeat(40)
    database = await createTemporaryDatabase(testDatabaseUrl ?? "")
    await migrateDatabase(database.url)
    connection = createDb(database.url)
  })
  afterAll(async () => {
    await connection.pool.end()
    await database.drop()
  })

  it.each(aiTasks)(
    "passes the test of %s",
    { timeout: 200_000 },
    async (task) => {
      const { db } = connection
      const provider = await saveProvider(db, {
        id: null,
        name: "Live",
        url: url ?? "",
        key: key || null,
      })
      if (!provider.ok) throw new Error(provider.error)
      const choice = {
        providerId: provider.id,
        model: model ?? "",
        fallbackModel: null,
      }
      await saveTask(db, { task, choice })
      expect(await testTask(db, task)).toEqual({
        ok: true,
        results: [{ model, error: null, detail: null }],
      })
    }
  )
})
