import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from "vitest"
import { createDb } from "@/db/client"
import { createTemporaryDatabase, testDatabaseUrl } from "@/test/database"
import { type Jobs, type Outcome, startJobs } from "./jobs.server"

describe.skipIf(!testDatabaseUrl)("the job queue", () => {
  let database: Awaited<ReturnType<typeof createTemporaryDatabase>>
  let connection: ReturnType<typeof createDb>
  const running: Jobs[] = []

  beforeAll(async () => {
    database = await createTemporaryDatabase(testDatabaseUrl ?? "")
    connection = createDb(database.url)
  })
  afterEach(async () => {
    for (const jobs of running.splice(0)) await jobs.stop()
    await connection.db.execute("delete from pgboss.job")
  })
  afterAll(async () => {
    await connection?.pool.end()
    await database?.drop()
  })

  async function start(outcomes: Outcome[], pauses?: number[]) {
    const readNext = vi.fn(async (_: number) => outcomes.shift() ?? null)
    const jobs = await startJobs(database.url, readNext, pauses)
    running.push(jobs)
    return { jobs, readNext }
  }
  const calls = (readNext: ReturnType<typeof vi.fn>, times: number) =>
    vi.waitFor(() => expect(readNext).toHaveBeenCalledTimes(times), {
      timeout: 15_000,
      interval: 50,
    })
  const quiet = (ms = 2500) => new Promise((resolve) => setTimeout(resolve, ms))

  it("reads what is left at startup, one after the other", async () => {
    const { readNext } = await start(["read", "read"])
    await calls(readNext, 3)
    await quiet()
    expect(readNext).toHaveBeenCalledTimes(3)
  }, 30_000)

  it("only wakes for data that was saved", async () => {
    const { jobs, readNext } = await start([])
    await calls(readNext, 1)
    await connection.db
      .transaction(async (tx) => {
        await jobs.wake(tx)
        throw new Error("rolled back")
      })
      .catch(() => {})
    await quiet()
    expect(readNext).toHaveBeenCalledTimes(1)
    await connection.db.transaction((tx) => jobs.wake(tx))
    await calls(readNext, 2)
  }, 30_000)

  it("pauses longer and longer, then forgets about it", async () => {
    const minutes = [0.01, 0.02, 0.03]
    const { readNext } = await start(
      ["paused", "paused", "paused", "paused", "read", "paused"],
      minutes
    )
    await calls(readNext, 7)
    expect(readNext.mock.calls.map(([pause]) => pause)).toEqual([
      0.01, 0.02, 0.03, 0.03, 0.03, 0.01, 0.02,
    ])
  }, 40_000)

  it("holds back a new import during a pause, unless told otherwise", async () => {
    const { jobs, readNext } = await start(["paused"], [60])
    await calls(readNext, 1)
    await quiet(1000)
    await connection.db.transaction((tx) => jobs.wake(tx))
    await quiet()
    expect(readNext).toHaveBeenCalledTimes(1)
    await connection.db.transaction((tx) => jobs.wakeNow(tx))
    await calls(readNext, 2)
  }, 30_000)

  it("reads one at a time, even with two processes", async () => {
    let active = 0
    let most = 0
    const busy = async (): Promise<Outcome> => {
      active += 1
      most = Math.max(most, active)
      await quiet(300)
      active -= 1
      return "read"
    }
    for (let process = 0; process < 2; process++) {
      running.push(await startJobs(database.url, busy))
    }
    await quiet(4000)
    expect(most).toBe(1)
  }, 30_000)

  it("leaves the work to another process when asked", async () => {
    const web = await startJobs(database.url, null)
    running.push(web)
    await connection.db.transaction((tx) => web.wake(tx))
    await quiet()
    const jobs = await connection.db.execute("select state from pgboss.job")
    expect(jobs.rows).toEqual([{ state: "created" }])
    const { readNext } = await start(["read"])
    await calls(readNext, 2)
    // It can still ask for more, and end a pause.
    await connection.db.transaction((tx) => web.wakeNow(tx))
    await calls(readNext, 3)
  }, 30_000)

  it("hands the current import over when it stops", async () => {
    const first = vi.fn(() => new Promise<Outcome>(() => {}))
    const jobs = await startJobs(database.url, first)
    await calls(first, 1)
    const started = Date.now()
    await jobs.stop()
    expect(Date.now() - started).toBeLessThan(4000)
    const { readNext } = await start([])
    await calls(readNext, 1)
  }, 30_000)

  it("survives an error, and tries again", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {})
    const readNext = vi.fn(async (): Promise<Outcome> => null)
    readNext.mockRejectedValueOnce(new Error("storage down"))
    const jobs = await startJobs(database.url, readNext)
    running.push(jobs)
    await calls(readNext, 1)
    await connection.db.transaction((tx) => jobs.wakeNow(tx))
    await calls(readNext, 2)
    log.mockRestore()
  }, 30_000)
})
