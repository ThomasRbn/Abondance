import { describe, expect, it } from "vitest"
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
