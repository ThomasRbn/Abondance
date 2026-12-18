import { afterAll, beforeAll, describe, expect, it } from "vitest"
import {
  createStack,
  images,
  imagesBuilt,
  ok,
  run,
  type Stack,
  waitFor,
} from "./stack"

const healthy = (stack: Stack) =>
  waitFor(async () => expect(await stack.health()).toBe(200), {
    timeout: 120_000,
  })

describe.skipIf(!imagesBuilt)("production setup", () => {
  let stack: Stack

  beforeAll(async () => {
    stack = await createStack()
    await stack.up()
    await healthy(stack)
  })

  afterAll(async () => {
    await stack?.destroy()
  })

  describe("a fresh install", () => {
    it("starts every service with a restart policy", async () => {
      for (const service of ["db", "web", "backup"]) {
        expect(await stack.inspect(service, "{{.State.Status}}")).toBe(
          "running"
        )
        expect(
          await stack.inspect(service, "{{.HostConfig.RestartPolicy.Name}}")
        ).toBe("unless-stopped")
      }
      expect(await stack.inspect("web", "{{.State.Health.Status}}")).toBe(
        "healthy"
      )
    })

    it("only listens on the address it is given", async () => {
      const port = ok(await stack.compose(["port", "web", "3000"])).trim()
      expect(port).toBe(`127.0.0.1:${stack.env.ABONDANCE_PORT}`)
      // The database is only reachable from the other containers.
      expect(await stack.inspect("db", "{{json .NetworkSettings.Ports}}")).toBe(
        '{"5432/tcp":null}'
      )
    })

    it("runs the app as an unprivileged user who owns its files", async () => {
      expect(ok(await stack.exec("web", ["id", "-u"])).trim()).toBe("1000")
      ok(await stack.sh("web", "touch /data/probe && rm /data/probe"))
      // The app cannot write anywhere else.
      const result = await stack.sh("web", "touch /app/probe")
      expect(result.code).not.toBe(0)
    })

    it("backs up with the same PostgreSQL version as the database", async () => {
      const client = ok(await stack.exec("backup", ["pg_dump", "--version"]))
      const server = await stack.sql("show server_version")
      expect(client).toMatch(new RegExp(` ${server.split(".")[0]}\\.`))
    })

    it("says when backups will run", async () => {
      const logs = ok(await stack.compose(["logs", "backup"]))
      expect(logs).toMatch(/Backups scheduled: 30 3 \* \* \*, kept 14 days/)
    })
  })

  describe("updates and restarts", () => {
    beforeAll(async () => {
      await stack.sql(
        "insert into settings (region, currency) values ('JP', 'JPY') on conflict (id) do update set region = 'JP', currency = 'JPY'"
      )
      ok(
        await stack.sh(
          "web",
          "mkdir -p /data/photos && echo kept > /data/photos/p.jpg"
        )
      )
    })

    const expectDataKept = async () => {
      expect(await stack.sql("select region || currency from settings")).toBe(
        "JPJPY"
      )
      expect(ok(await stack.exec("web", ["cat", "/data/photos/p.jpg"]))).toBe(
        "kept\n"
      )
    }

    it("keeps the data when the containers are replaced, as on an update", async () => {
      ok(await stack.compose(["up", "-d", "--wait", "--force-recreate"]))
      await healthy(stack)
      await expectDataKept()
    })

    it("keeps the data after down and up", async () => {
      ok(await stack.compose(["down"]))
      await stack.up()
      await healthy(stack)
      await expectDataKept()
    })

    it("stops quickly and cleanly", async () => {
      const started = Date.now()
      ok(await stack.compose(["stop", "web"]))
      expect(Date.now() - started).toBeLessThan(8000)
      expect(await stack.inspect("web", "{{.State.ExitCode}}")).toBe("0")
      await stack.up("web")
    })

    it("keeps running while the database restarts, then recovers", async () => {
      const restarts = await stack.inspect("web", "{{.RestartCount}}")
      const startedAt = await stack.inspect("web", "{{.State.StartedAt}}")
      ok(await stack.compose(["restart", "db"]))
      await healthy(stack)
      expect(await stack.inspect("web", "{{.RestartCount}}")).toBe(restarts)
      expect(await stack.inspect("web", "{{.State.StartedAt}}")).toBe(startedAt)
      await expectDataKept()
    })

    it("keeps running while the database is stopped for a while", async () => {
      const startedAt = await stack.inspect("web", "{{.State.StartedAt}}")
      ok(await stack.compose(["stop", "db"]))
      await waitFor(async () => expect(await stack.health()).toBe(503))
      await new Promise((resolve) => setTimeout(resolve, 5000))
      ok(await stack.compose(["start", "db"]))
      await healthy(stack)
      expect(await stack.inspect("web", "{{.State.StartedAt}}")).toBe(startedAt)
    })

    it("comes back on its own when the app crashes", async () => {
      const restarts = Number(await stack.inspect("web", "{{.RestartCount}}"))
      const pid = await stack.inspect("web", "{{.State.Pid}}")
      // Kill the app from outside its container, as a crash would.
      ok(
        await run("docker", [
          "run",
          "--rm",
          "--privileged",
          "--pid=host",
          "alpine:3",
          "kill",
          "-9",
          pid,
        ])
      )
      await waitFor(async () =>
        expect(
          Number(await stack.inspect("web", "{{.RestartCount}}"))
        ).toBeGreaterThan(restarts)
      )
      await healthy(stack)
      await expectDataKept()
    })

    it("comes back on its own when the database crashes", async () => {
      const pid = await stack.inspect("db", "{{.State.Pid}}")
      ok(
        await run("docker", [
          "run",
          "--rm",
          "--privileged",
          "--pid=host",
          "alpine:3",
          "kill",
          "-9",
          pid,
        ])
      )
      await healthy(stack)
      await expectDataKept()
    })
  })
})

describe.skipIf(!imagesBuilt)("first start", () => {
  it("lets the app write its files whichever container starts first", async () => {
    const stack = await createStack()
    try {
      // The backup container mounts the files volume before the app does.
      await stack.up("db", "backup")
      await stack.up("web")
      await healthy(stack)
      ok(await stack.sh("web", "touch /data/probe && rm /data/probe"))
    } finally {
      await stack.destroy()
    }
  })

  it("refuses to start without a database password", async () => {
    const stack = await createStack({ POSTGRES_PASSWORD: "" })
    try {
      const result = await stack.compose(["up", "-d"])
      expect(result.code).not.toBe(0)
      expect(result.stderr).toMatch(/Set POSTGRES_PASSWORD in \.env/)
    } finally {
      await stack.destroy()
    }
  })
})

describe.skipIf(!imagesBuilt)("scheduled backups", () => {
  it("run on time with the database settings, whatever the password", async () => {
    const stack = await createStack({
      POSTGRES_PASSWORD: `it's a "test" $HOME \\ pass`,
      BACKUP_SCHEDULE: "* * * * *",
    })
    try {
      await stack.up("db", "backup")
      const archive = await waitFor(
        async () => {
          const files = ok(await stack.sh("backup", "ls /backups"))
          expect(files).toMatch(/abondance-\d{8}-\d{6}\.tar/)
          return files
        },
        { timeout: 90_000, interval: 2000 }
      )
      expect(archive).not.toMatch(/partial/)
      const logs = ok(await stack.compose(["logs", "backup"]))
      expect(logs).toMatch(/Backup written/)
    } finally {
      await stack.destroy()
    }
  })
})

describe.skipIf(!imagesBuilt)("upgrade from the published version", () => {
  const published = "ghcr.io/thomasrbn/abondance:main"

  it("keeps the data of the version before", async (context) => {
    const pulled = await run("docker", ["pull", "-q", published])
    if (pulled.code !== 0) context.skip()

    const stack = await createStack()
    try {
      // Start on the published image.
      ok(
        await stack.compose(["up", "-d", "--wait", "db", "web"], {
          published: true,
        })
      )
      expect(await stack.inspect("web", "{{.Config.Image}}")).toBe(published)
      await healthy(stack)
      await stack.sql(
        "insert into settings (region, currency) values ('NZ', 'NZD') on conflict (id) do update set region = 'NZ', currency = 'NZD'"
      )
      ok(await stack.sh("web", "echo old > /data/from-old-version"))

      // Then switch to this checkout's image, as an update would.
      await stack.up()
      await healthy(stack)
      expect(await stack.sql("select region || currency from settings")).toBe(
        "NZNZD"
      )
      expect(
        ok(await stack.exec("web", ["cat", "/data/from-old-version"]))
      ).toBe("old\n")
      expect(await stack.inspect("web", "{{.Config.Image}}")).toBe(images.web)
    } finally {
      await stack.destroy()
    }
  })
})
