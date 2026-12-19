import { sql } from "drizzle-orm"
import { fromDrizzle, PgBoss } from "pg-boss"
import type { Transaction } from "@/db/client"

/**
 * The job queue, kept in the database. The rest of the app only knows what is
 * exported here, so that it can be replaced.
 *
 * A job says "there may be an import to read", never which one: the imports
 * themselves are in their table. One is active at a time, and at most one
 * waits behind it, so a pause holds back every import.
 */
const queue = "recipe-imports"
const only = { singletonKey: "next" }

/** How many times in a row a limit or an outage has stopped the queue. */
type Wake = { pauses: number }

/** Null when there is nothing left to read. */
export type Outcome = "read" | "paused" | null

/** Minutes between two tries, longer and longer. */
const defaultPauses = [1, 5, 15, 30, 60]

/** Without `readNext`, only asks for work: another process does it. */
export async function startJobs(
  connectionString: string,
  readNext: ((pauseMinutes: number) => Promise<Outcome>) | null,
  pauses = defaultPauses
) {
  const boss = new PgBoss({
    connectionString,
    max: 3,
    schedule: false,
    superviseIntervalSeconds: 30,
    monitorIntervalSeconds: 30,
  })
  // Without a listener, an error such as a lost connection would stop the app.
  boss.on("error", (error) => {
    console.error(`Job queue: ${error.message}`)
  })
  await boss.start()
  await boss.createQueue(queue, {
    policy: "stately",
    // After a crash, another process takes over once the heartbeat stops.
    heartbeatSeconds: 30,
    retryLimit: 1000,
    retryDelay: 15,
    retryBackoff: true,
    retryDelayMax: 15 * 60,
    deleteAfterSeconds: 24 * 60 * 60,
  })

  if (readNext) {
    const polling = { pollingIntervalSeconds: 1 }
    await boss.work<Wake>(queue, polling, async ([job]) => {
      const past = job?.data?.pauses ?? 0
      const minutes = pauses[Math.min(past, pauses.length - 1)] ?? 60
      const outcome = await readNext(minutes)
      if (outcome === "read") await boss.send(queue, { pauses: 0 }, only)
      if (outcome === "paused") {
        // Also holds back the job of an import added in the meantime.
        await boss.upsert(
          queue,
          { pauses: past + 1 },
          { ...only, startAfter: new Date(Date.now() + minutes * 60_000) }
        )
      }
    })
  }

  const jobs = {
    /** Has waiting imports read, unless the queue is paused. */
    async wake(tx?: Transaction) {
      const db = tx && { db: fromDrizzle(tx, sql) }
      await boss.send(queue, { pauses: 0 }, { ...only, ...db })
    },
    /** Same, and ends a pause. */
    async wakeNow(tx: Transaction) {
      await boss.upsert(
        queue,
        { pauses: 0 },
        { ...only, startAfter: new Date(), db: fromDrizzle(tx, sql) }
      )
    },
    /** Gives up on the current job at once: the next start takes it over. */
    stop: () => boss.stop({ graceful: false, timeout: 1000 }),
  }
  // What was left when the app stopped.
  await jobs.wake()
  return jobs
}

export type Jobs = Awaited<ReturnType<typeof startJobs>>
