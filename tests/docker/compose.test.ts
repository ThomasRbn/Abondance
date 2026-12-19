import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { createStack, imagesBuilt, ok, run, type Stack, waitFor } from "./stack"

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
      for (const service of ["db", "web", "worker", "backup"]) {
        expect(await stack.inspect(service, "{{.State.Status}}")).toBe(
          "running"
        )
        expect(
          await stack.inspect(service, "{{.HostConfig.RestartPolicy.Name}}")
        ).toBe("unless-stopped")
      }
      for (const service of ["web", "worker"]) {
        expect(await stack.inspect(service, "{{.State.Health.Status}}")).toBe(
          "healthy"
        )
      }
    })

    it("leaves the long tasks to the worker, which nothing can reach", async () => {
      const role = async (service: string) =>
        ok(await stack.sh(service, 'printf "$APP_ROLE"'))
      expect(await role("web")).toBe("web")
      expect(await role("worker")).toBe("worker")
      const address = await stack.inspect(
        "worker",
        "{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}"
      )
      const reach = (host: string) =>
        stack.sh(
          host === "127.0.0.1" ? "worker" : "web",
          `node -e "fetch('http://${host}:3000/api/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(7))"`
        )
      expect((await reach("127.0.0.1")).code).toBe(0)
      expect((await reach(address)).code).toBe(7)
      // Both sign and decrypt with the same secret.
      const secret = async (service: string) =>
        ok(await stack.exec(service, ["sha256sum", "/data/.auth-secret"]))
      expect(await secret("worker")).toBe(await secret("web"))
    })

    it("only listens on the address it is given", async () => {
      const port = ok(await stack.compose(["port", "web", "3000"])).trim()
      expect(port).toBe(`127.0.0.1:${stack.env.ABONDANCE_PORT}`)
      // The database is only reachable from the other containers.
      expect(await stack.inspect("db", "{{json .NetworkSettings.Ports}}")).toBe(
        '{"5432/tcp":null}'
      )
    })

    it("can process photos on this architecture", async () => {
      const script = `
        import sharp from "sharp"
        const red = { width: 50, height: 40, channels: 3, background: "red" }
        const jpeg = await sharp({ create: red }).jpeg().toBuffer()
        const { info } = await sharp(jpeg).webp().toBuffer({ resolveWithObject: true })
        console.log(info.format, info.width)
      `
      const result = await stack.exec("web", [
        "node",
        "--input-type=module",
        "-e",
        script,
      ])
      expect(ok(result).trim()).toBe("webp 50")
    })

    it("runs the app as an unprivileged user who owns its files", async () => {
      expect(ok(await stack.exec("web", ["id", "-u"])).trim()).toBe("1000")
      ok(await stack.sh("web", "touch /data/probe && rm /data/probe"))
      // Session signing secret is generated automatically with 0600 owned by node.
      expect(
        ok(
          await stack.exec("web", [
            "stat",
            "-c",
            "%u:%g %a",
            "/data/.auth-secret",
          ])
        ).trim()
      ).toBe("1000:1000 600")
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
      ok(await stack.compose(["stop", "web", "worker"]))
      expect(Date.now() - started).toBeLessThan(8000)
      for (const service of ["web", "worker"]) {
        expect(await stack.inspect(service, "{{.State.ExitCode}}")).toBe("0")
      }
      await stack.up("web", "worker")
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
      const workerStartedAt = await stack.inspect(
        "worker",
        "{{.State.StartedAt}}"
      )
      ok(await stack.compose(["stop", "db"]))
      await waitFor(async () => expect(await stack.health()).toBe(503))
      await new Promise((resolve) => setTimeout(resolve, 5000))
      ok(await stack.compose(["start", "db"]))
      await healthy(stack)
      expect(await stack.inspect("web", "{{.State.StartedAt}}")).toBe(startedAt)
      expect(await stack.inspect("worker", "{{.State.StartedAt}}")).toBe(
        workerStartedAt
      )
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
