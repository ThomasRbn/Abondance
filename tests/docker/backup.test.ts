import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest"
import {
  createStack,
  imagesBuilt,
  ok,
  type Result,
  run,
  type Stack,
  waitFor,
} from "./stack"
import { type TarEntry, tar } from "./tar"

const cleanups: (() => unknown)[] = []
const onCleanup = (cleanup: () => unknown) => cleanups.push(cleanup)
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup()
})

// Files the app could hold, with every awkward name and kind we can think of.
const fixture = String.raw`
set -e
cd /data
mkdir -p photos/2026/12 "dossier avec espaces" empty-dir .cache/thumbs
printf 'image' > photos/2026/12/a.jpg
head -c 3000000 /dev/urandom > photos/big.bin
: > empty-file
printf 'x' > "crème brûlée — été.jpg"
printf 'x' > "dossier avec espaces/fichier avec espaces.txt"
printf 'x' > ./-rf
printf 'x' > "$(printf 'new\nline.txt')"
printf 'x' > "$(printf 'tab\tname.txt')"
printf 'x' > .hidden
printf 'x' > ..double-dot
printf 'x' > "quote'\"\$(touch pwned).txt"
printf 'x' > '*'
printf 'x' > .cache/thumbs/t.webp
ln -s photos/2026/12/a.jpg link.jpg
ln -s /nowhere broken-link
printf 'secret' > private.txt
chmod 600 private.txt
`

// Everything about /data that a restore must bring back: names, owners,
// modes, types, sizes, contents and link targets.
const fingerprintScript = String.raw`
cd /data
find . -mindepth 1 ! -path './.restoring*' ! -path './.before-restore*' ! -path './.restore.lock' \
  -exec stat -c '%n|%u:%g|%a|%F|%s' {} \; | sort
find . -type f ! -path './.restoring*' ! -path './.before-restore*' ! -path './.restore.lock' \
  -exec sha256sum {} \; | sort
find . -type l ! -path './.restoring*' ! -path './.before-restore*' ! -path './.restore.lock' \
  -exec sh -c 'printf "%s -> %s\n" "$1" "$(readlink "$1")"' _ {} \; | sort
`

describe.skipIf(!imagesBuilt)("backup and restore", () => {
  let stack: Stack

  beforeAll(async () => {
    stack = await createStack({ BACKUP_KEEP_DAYS: "14" })
    await stack.up()
    await waitFor(async () => expect(await stack.health()).toBe(200))
    ok(await stack.sh("web", fixture))
    await stack.sql(
      "insert into settings (region, currency, default_servings) values ('CH', 'CHF', 4) on conflict (id) do update set region = 'CH', currency = 'CHF', default_servings = 4"
    )
  })

  afterAll(async () => {
    await stack?.destroy()
  })

  const fingerprint = async () =>
    ok(await stack.sh("backup", fingerprintScript))
  const settings = () =>
    stack.sql("select region, currency, default_servings from settings")
  const databases = () =>
    stack.sql("select datname from pg_database order by datname")

  async function backupNow(): Promise<string> {
    const output = ok(await stack.exec("backup", ["backup"]))
    const path = /Backup written: (\S+)/.exec(output)?.[1]
    if (!path) throw new Error(output)
    return path
  }

  async function restore(archive: string): Promise<Result> {
    ok(await stack.compose(["stop", "web", "worker"]))
    const result = await stack.exec("backup", ["restore", archive])
    await stack.up("web", "worker")
    return result
  }

  /** What must not change when a restore fails. */
  async function liveState() {
    return {
      files: await fingerprint(),
      settings: await settings(),
      databases: await databases(),
      leftovers: ok(
        await stack.sh(
          "backup",
          "ls -A /data | grep -E '^\\.(restoring|before-restore)$' || true"
        )
      ),
    }
  }

  describe("backup", () => {
    it("writes a complete archive", async () => {
      const archive = await backupNow()
      expect(archive).toMatch(/^\/backups\/abondance-\d{8}-\d{6}\.tar$/)
      const listing = ok(await stack.exec("backup", ["tar", "-tf", archive]))
      expect(listing.split("\n").filter(Boolean).sort()).toEqual([
        "database.dump",
        "files.tar",
        "info.txt",
      ])
      const info = ok(await stack.sh("backup", `tar -xOf ${archive} info.txt`))
      expect(info).toMatch(/^created=\d{4}-\d\d-\d\dT/m)
      expect(info).toMatch(/^postgres=18\./m)
    })

    it("lets only root read the archive, which holds password hashes", async () => {
      const archive = await backupNow()
      const access = await stack.sh("backup", `stat -c '%u %a' ${archive}`)
      expect(ok(access).trim()).toBe("0 600")
    })

    it("leaves no temporary files behind", async () => {
      await backupNow()
      const files = ok(await stack.sh("backup", "ls -A /backups"))
      expect(files).not.toMatch(/partial/)
      const work = ok(await stack.sh("backup", "ls -A /tmp"))
      expect(work.trim()).toBe("")
    })

    it("runs while the app is in use", async () => {
      const load = Promise.all(
        Array.from({ length: 50 }, () => fetch(`${stack.url}/settings`))
      )
      await backupNow()
      for (const response of await load) expect(response.status).toBe(200)
    })

    it("does not mix up two backups made at the same moment", async () => {
      const results = await Promise.all([
        stack.exec("backup", ["backup"]),
        stack.exec("backup", ["backup"]),
        stack.exec("backup", ["backup"]),
      ])
      for (const result of results) expect(ok(result)).toMatch(/Backup written/)
      const names = results.map(
        (r) => /Backup written: (\S+)/.exec(r.stdout)?.[1]
      )
      for (const name of new Set(names)) {
        ok(await stack.exec("backup", ["tar", "-tf", name ?? ""]))
      }
      const files = ok(await stack.sh("backup", "ls -A /backups"))
      expect(files).not.toMatch(/partial/)
    })

    it("fails cleanly when the disk is full, keeping older archives", async () => {
      // A 1 MB disk for the archives: the files alone take 3 MB.
      const small = `${stack.project}-small`
      ok(
        await run("docker", [
          "volume",
          "create",
          "--opt",
          "type=tmpfs",
          "--opt",
          "device=tmpfs",
          "--opt",
          "o=size=1m",
          small,
        ])
      )
      onCleanup(() => run("docker", ["volume", "rm", "-f", small]))
      const result = await stack.compose([
        "run",
        "--rm",
        "--no-deps",
        "-v",
        `${small}:/backups`,
        "backup",
        "sh",
        "-c",
        "echo keep > /backups/abondance-20260101-000000.tar; backup; echo exit=$?; ls -A /backups",
      ])
      expect(result.stdout).toMatch(/exit=[1-9]/)
      expect(result.stdout).not.toMatch(/partial/)
      expect(result.stdout).toMatch(/abondance-20260101-000000\.tar/)
      expect(result.stdout).not.toMatch(/Backup written/)
    })

    it("fails cleanly when the database is down", async () => {
      ok(await stack.compose(["stop", "db"]))
      try {
        const result = await stack.exec("backup", ["backup"])
        expect(result.code).not.toBe(0)
        const files = ok(await stack.sh("backup", "ls -A /backups"))
        expect(files).not.toMatch(/partial/)
      } finally {
        await stack.up("db", "web")
      }
    })

    it("refuses a retention that is not a number of days", async () => {
      for (const value of ["abc", "-1", "7d", " "]) {
        const before = ok(await stack.sh("backup", "ls /backups | wc -l"))
        const result = await stack.exec("backup", [
          "env",
          `BACKUP_KEEP_DAYS=${value}`,
          "backup",
        ])
        expect(result.code, value).not.toBe(0)
        expect(result.stderr).toMatch(/BACKUP_KEEP_DAYS/)
        expect(ok(await stack.sh("backup", "ls /backups | wc -l"))).toBe(before)
      }
    })

    it("removes old archives and old leftovers, and nothing else", async () => {
      ok(
        await stack.sh(
          "backup",
          String.raw`
          cd /backups
          for name in abondance-20200101-000000.tar abondance-20200102-000000.tar \
              .abondance-20200101-000000.tar.partial.Ab12Cd notes.txt other-20200101.tar; do
            echo old > "$name"; touch -d '2020-01-02 00:00:00' "$name"
          done
          echo recent > abondance-29990101-000000.tar
          touch -d "$(date -d @$(( $(date +%s) - 3 * 86400 )) '+%Y-%m-%d %H:%M:%S')" abondance-29990101-000000.tar
          `
        )
      )
      const output = await backupNow()
      expect(output).toBeTruthy()
      const files = ok(await stack.sh("backup", "ls -A /backups"))
      expect(files).not.toMatch(/abondance-20200101-000000\.tar\n/)
      expect(files).not.toMatch(/abondance-20200102/)
      expect(files).not.toMatch(/\.partial/)
      expect(files).toMatch(/notes\.txt/)
      expect(files).toMatch(/other-20200101\.tar/)
      expect(files).toMatch(/abondance-29990101-000000\.tar/)
      ok(
        await stack.sh(
          "backup",
          "rm -f /backups/notes.txt /backups/other-20200101.tar /backups/abondance-29990101-000000.tar"
        )
      )
    })

    it("leaves out the folders of a restore in progress", async () => {
      ok(
        await stack.sh(
          "backup",
          "mkdir -p /data/.restoring /data/.before-restore && echo x > /data/.restoring/x && echo y > /data/.before-restore/y && : > /data/.restore.lock"
        )
      )
      try {
        const archive = await backupNow()
        const listing = ok(
          await stack.sh("backup", `tar -xOf ${archive} files.tar | tar -t`)
        )
        expect(listing).not.toMatch(
          /\.restoring|\.before-restore|\.restore\.lock/
        )
      } finally {
        ok(
          await stack.sh(
            "backup",
            "rm -rf /data/.restoring /data/.before-restore /data/.restore.lock"
          )
        )
      }
    })
  })

  describe("restore", () => {
    let archive: string
    let original: Awaited<ReturnType<typeof liveState>>

    beforeAll(async () => {
      original = await liveState()
      archive = await backupNow()
    })

    it("brings back the database and every file exactly", async () => {
      // Change everything after the backup.
      await stack.sql("update settings set region = 'US', currency = 'USD'")
      ok(
        await stack.sh(
          "web",
          "rm -rf /data/photos /data/link.jpg && echo new > /data/after-backup.txt && chmod 777 /data/private.txt"
        )
      )
      expect(await fingerprint()).not.toEqual(original.files)

      const result = await restore(archive)
      expect(ok(result)).toMatch(/Restored: \d+ tables, \d+ files/)
      expect(await settings()).toBe("CH|CHF|4")
      expect(await fingerprint()).toEqual(original.files)
      expect(await liveState()).toEqual(original)
    })

    it("brings photos back, and reports those that do not match", async () => {
      const id = (digit: number) =>
        `${digit}0000000-0000-4000-8000-000000000000`
      const [whole, lost] = [id(1), id(2)]
      await stack.sql(
        `insert into photo (id, kind, width, height) values ('${whole}', 'dish', 9, 9), ('${lost}', 'dish', 9, 9)`
      )
      ok(
        await stack.sh(
          "web",
          `cd /data/photos && mkdir ${whole} ${id(3)} && touch ${whole}/small.webp ${whole}/medium.webp ${whole}/large.webp ${id(3)}/large.webp`
        )
      )
      const withPhotos = await backupNow()
      await stack.sql("delete from photo")
      ok(await stack.sh("web", `rm -r /data/photos/${whole}`))

      ok(await restore(withPhotos))
      ok(await stack.sh("web", `test -f /data/photos/${whole}/large.webp`))
      await waitFor(async () => {
        const log = ok(await stack.compose(["logs", "web"]))
        expect(log).toContain(`Photos without their files (1): "${lost}"`)
        expect(log).toContain(`photos/${id(3)}/large.webp`)
      })
      const log = ok(await stack.compose(["logs", "web"]))
      expect(log).not.toContain(whole)

      ok(await restore(archive))
      expect(await liveState()).toEqual(original)
    })

    it("hands the files back to the app, which can change them", async () => {
      const owners = ok(
        await stack.sh("backup", "find /data -mindepth 1 ! -user 1000 -print")
      )
      expect(owners.trim()).toBe("")
      ok(
        await stack.sh(
          "web",
          "echo more >> /data/photos/2026/12/a.jpg && rm /data/empty-file && : > /data/empty-file"
        )
      )
    })

    it("lets the app work again at once without exposing household data", async () => {
      await waitFor(async () => expect(await stack.health()).toBe(200))
      const page = await fetch(`${stack.url}/settings`, { redirect: "manual" })
      expect([302, 307]).toContain(page.status)
      expect(page.headers.get("location")).toMatch(/\/setup$/)
      expect(await page.text()).not.toContain("Suisse")
      const setup = await fetch(`${stack.url}/setup`)
      expect(setup.status).toBe(200)
      expect(await setup.text()).toContain("Créer le premier compte")
    })

    it("refuses to run while the app is connected", async () => {
      const before = await liveState()
      const result = await stack.exec("backup", ["restore", archive])
      expect(result.code).not.toBe(0)
      expect(result.stderr).toMatch(/in use/)
      expect(await liveState()).toEqual(before)
    })

    describe("with the app stopped", () => {
      const restoreStopped = (path: string) =>
        stack.exec("backup", ["restore", path])

      async function expectRestoreRefused(path: string, message: RegExp) {
        const before = await liveState()
        const result = await restoreStopped(path)
        expect(result.code).not.toBe(0)
        expect(result.stderr + result.stdout).toMatch(message)
        expect(await liveState()).toEqual(before)
      }

      beforeAll(async () => {
        ok(await stack.compose(["stop", "web", "worker"]))
        // Reset any changes made by earlier tests while the app was running.
        ok(await restoreStopped(archive))
      })

      afterAll(async () => {
        await stack.up("web", "worker")
      })

      it("explains how to call it", async () => {
        const result = await stack.exec("backup", ["restore"])
        expect(result.code).not.toBe(0)
        expect(result.stderr).toMatch(/Usage: restore/)
      })

      it("refuses an archive that does not exist", async () => {
        await expectRestoreRefused("/backups/nope.tar", /No such archive/)
      })

      it("refuses a folder", async () => {
        await expectRestoreRefused("/backups", /No such archive/)
      })

      it("refuses a file that is not an archive", async () => {
        ok(
          await stack.sh(
            "backup",
            "head -c 100000 /dev/urandom > /backups/garbage.tar"
          )
        )
        await expectRestoreRefused("/backups/garbage.tar", /./)
      })

      it("refuses an empty file", async () => {
        ok(await stack.sh("backup", ": > /backups/empty.tar"))
        await expectRestoreRefused("/backups/empty.tar", /./)
      })

      it("refuses a truncated archive", async () => {
        ok(
          await stack.sh(
            "backup",
            `size=$(stat -c %s ${archive}); head -c $((size / 2)) ${archive} > /backups/truncated.tar`
          )
        )
        await expectRestoreRefused("/backups/truncated.tar", /./)
      })

      it.each([
        ["database.dump", "files.tar info.txt"],
        ["files.tar", "database.dump info.txt"],
      ])("refuses an archive without %s", async (missing, kept) => {
        ok(
          await stack.sh(
            "backup",
            `rm -rf /tmp/craft && mkdir /tmp/craft && tar -C /tmp/craft -xf ${archive} && tar -C /tmp/craft -cf /backups/without.tar ${kept} && rm -rf /tmp/craft`
          )
        )
        await expectRestoreRefused(
          "/backups/without.tar",
          new RegExp(
            `Incomplete archive: ${missing.replace(".", "\\.")} is missing`
          )
        )
      })

      it("refuses an archive whose database dump is cut off", async () => {
        ok(
          await stack.sh(
            "backup",
            `
          rm -rf /tmp/craft && mkdir /tmp/craft && tar -C /tmp/craft -xf ${archive}
          size=$(stat -c %s /tmp/craft/database.dump)
          head -c $((size * 3 / 4)) /tmp/craft/database.dump > /tmp/craft/cut && mv /tmp/craft/cut /tmp/craft/database.dump
          tar -C /tmp/craft -cf /backups/cut-dump.tar database.dump files.tar info.txt && rm -rf /tmp/craft
          `
          )
        )
        await expectRestoreRefused("/backups/cut-dump.tar", /./)
      })

      it("refuses an archive whose files are cut off", async () => {
        ok(
          await stack.sh(
            "backup",
            `
          rm -rf /tmp/craft && mkdir /tmp/craft && tar -C /tmp/craft -xf ${archive}
          size=$(stat -c %s /tmp/craft/files.tar)
          head -c $((size / 3)) /tmp/craft/files.tar > /tmp/craft/cut && mv /tmp/craft/cut /tmp/craft/files.tar
          tar -C /tmp/craft -cf /backups/cut-files.tar database.dump files.tar info.txt && rm -rf /tmp/craft
          `
          )
        )
        await expectRestoreRefused("/backups/cut-files.tar", /./)
      })

      it("refuses a dump that is not a PostgreSQL dump", async () => {
        ok(
          await stack.sh(
            "backup",
            `
          rm -rf /tmp/craft && mkdir /tmp/craft && tar -C /tmp/craft -xf ${archive}
          echo "drop table settings;" > /tmp/craft/database.dump
          tar -C /tmp/craft -cf /backups/sql-dump.tar database.dump files.tar info.txt && rm -rf /tmp/craft
          `
          )
        )
        await expectRestoreRefused("/backups/sql-dump.tar", /./)
      })

      // Archives a normal tar would refuse to write, built byte by byte.
      describe.each([
        {
          attack: "a path that climbs out with ..",
          entries: [
            { type: "file", name: "../../tmp/evil-dotdot", content: "evil" },
            {
              type: "file",
              name: "../../backups/evil-dotdot",
              content: "evil",
            },
          ],
          // BusyBox tar strips the "../" and keeps the files in /data.
          landsIn: ["tmp/evil-dotdot", "backups/evil-dotdot"],
        },
        {
          attack: "an absolute path",
          entries: [
            { type: "file", name: "/tmp/evil-absolute", content: "evil" },
            { type: "file", name: "/backups/evil-absolute", content: "evil" },
          ],
          landsIn: ["tmp/evil-absolute", "backups/evil-absolute"],
        },
        {
          attack: "a link to a folder outside, then a file through it",
          entries: [
            { type: "symlink", name: "escape", target: "/backups" },
            { type: "file", name: "escape/evil-link", content: "evil" },
          ],
          // BusyBox tar refuses to create the link: the restore stops.
          refused: /can't create symlink 'escape'/,
        },
        {
          attack: "a relative link that climbs out, then a file through it",
          entries: [
            { type: "symlink", name: "up", target: "../.." },
            { type: "file", name: "up/tmp/evil-up", content: "evil" },
          ],
          refused: /can't create symlink 'up'/,
        },
      ] satisfies {
        attack: string
        entries: TarEntry[]
        landsIn?: string[]
        refused?: RegExp
      }[])("an archive with $attack", ({ entries, landsIn, refused }) => {
        // Every evil-* file outside the app's data, /backups included: it is
        // a folder of the host.
        const outside =
          "find / \\( -path /proc -o -path /sys -o -path /data \\) -prune -o -name 'evil-*' -print"

        it("writes nothing outside the data folder", async () => {
          // The check finds a file in /backups, the host's folder.
          ok(await stack.sh("backup", ": > /backups/evil-probe"))
          expect(ok(await stack.sh("backup", outside)).trim()).toBe(
            "/backups/evil-probe"
          )
          ok(await stack.sh("backup", "rm /backups/evil-probe"))
          expect(ok(await stack.sh("backup", outside)).trim()).toBe("")
          ok(
            await stack.sh(
              "backup",
              `rm -rf /tmp/craft && mkdir /tmp/craft && tar -C /tmp/craft -xf ${archive}`
            )
          )
          ok(
            await stack.compose(
              [
                "exec",
                "-T",
                "backup",
                "sh",
                "-c",
                "cat > /tmp/craft/files.tar",
              ],
              { input: tar(entries) }
            )
          )
          ok(
            await stack.sh(
              "backup",
              "tar -C /tmp/craft -cf /backups/hostile.tar database.dump files.tar info.txt"
            )
          )
          // The archive is well formed: tar reads every entry. Otherwise the
          // restore would refuse it for that reason, and test nothing.
          const listing = ok(
            await stack.sh("backup", "tar -tf /tmp/craft/files.tar")
          )
          expect(listing.trim().split("\n")).toHaveLength(entries.length)
          ok(await stack.sh("backup", "rm -rf /tmp/craft"))
          const before = await liveState()

          const result = await restoreStopped("/backups/hostile.tar")

          expect(ok(await stack.sh("backup", outside)).trim()).toBe("")
          if (refused) {
            expect(result.code).not.toBe(0)
            expect(result.stderr).toMatch(refused)
            expect(await liveState()).toEqual(before)
          } else {
            expect(ok(result)).toMatch(/Restored/)
            for (const path of landsIn ?? []) {
              ok(await stack.exec("backup", ["test", "-f", `/data/${path}`]))
            }
            // Put the real data back for the next tests.
            ok(await restoreStopped(archive))
            expect(await liveState()).toEqual(original)
          }
        })
      })

      it("cleans up what an interrupted restore left behind", async () => {
        await stack.sql('create database "abondance_restoring"')
        ok(
          await stack.sh(
            "backup",
            "mkdir -p /data/.restoring/junk /data/.before-restore && echo x > /data/.restoring/junk/x"
          )
        )
        const result = await restoreStopped(archive)
        expect(ok(result)).toMatch(/Restored/)
        expect(await liveState()).toEqual(original)
      })

      it("clears a lingering connection on the staging database", async () => {
        await stack.sql('create database "abondance_restoring"')
        const lingering = stack.exec("backup", [
          "psql",
          "--dbname=abondance_restoring",
          "-c",
          "select pg_sleep(60)",
        ])
        try {
          await waitFor(
            async () =>
              expect(
                await stack.sql(
                  "select count(*) from pg_stat_activity where datname = 'abondance_restoring'"
                )
              ).toBe("1"),
            { interval: 50 }
          )
          const result = await restoreStopped(archive)
          expect(ok(result)).toMatch(/Restored/)
          expect(await liveState()).toEqual(original)
          const ended = await lingering
          expect(ended.code).not.toBe(0)
        } finally {
          await stack
            .sql(
              "select pg_terminate_backend(pid) from pg_stat_activity where datname = 'abondance_restoring'"
            )
            .catch(() => {})
          await lingering
        }
      })

      it("waits for a session that is about to end", async () => {
        const ending = stack.sql("select pg_sleep(3)")
        await waitFor(
          async () =>
            expect(
              await stack.sql(
                "select count(*) from pg_stat_activity where query = 'select pg_sleep(3)'"
              )
            ).toBe("1"),
          { interval: 50 }
        )
        expect(ok(await restoreStopped(archive))).toMatch(/Restored/)
        await ending
        expect(await liveState()).toEqual(original)
      })

      it("restores the same archive twice in a row", async () => {
        ok(await restoreStopped(archive))
        ok(await restoreStopped(archive))
        expect(await liveState()).toEqual(original)
      })

      it("refuses a symlink at the restore lock path without changing its target", async () => {
        ok(
          await stack.sh(
            "backup",
            "rm -f /data/.restore.lock && : > /tmp/root-lock-target && ln -s /tmp/root-lock-target /data/.restore.lock"
          )
        )
        try {
          const before = await liveState()
          const result = await restoreStopped(archive)
          expect(result.code).not.toBe(0)
          expect(result.stderr).toMatch(/Refusing to use invalid lock path/)
          expect(
            ok(
              await stack.sh("backup", "stat -c %u:%g /tmp/root-lock-target")
            ).trim()
          ).toBe("0:0")
          expect(await liveState()).toEqual(before)
        } finally {
          ok(
            await stack.sh(
              "backup",
              "rm -f /data/.restore.lock /tmp/root-lock-target"
            )
          )
        }
      })

      it("refuses to run while another restore is in progress", async () => {
        await stack.sql(
          "create table ballast as select g as id, md5(g::text) as a, md5((g * 7)::text) as b from generate_series(1, 500000) g; create index on ballast (a); create index on ballast (b)"
        )
        const slow = await backupNow()
        await stack.sql("drop table ballast")

        const first = restoreStopped(slow)
        try {
          await waitFor(
            async () =>
              expect(await databases()).toMatch(/abondance_restoring/),
            { interval: 50 }
          )
          const second = await restoreStopped(archive)
          expect(second.code).not.toBe(0)
          expect(second.stderr).toMatch(/Another restore is already running/)
          expect(ok(await first)).toMatch(/Restored/)
        } finally {
          await first
        }
        expect(
          await stack.sql(
            "select count(*) from pg_tables where tablename = 'ballast'"
          )
        ).toBe("1")
        // Put the original archive back for the next tests.
        ok(await restoreStopped(archive))
        expect(await liveState()).toEqual(original)
      })

      it("keeps the live data when killed while restoring aside", async () => {
        // A bigger database with indexes to rebuild, so the restore takes long
        // enough to be killed before it switches.
        await stack.sql(
          "create table ballast as select g as id, md5(g::text) as a, md5((g * 7)::text) as b from generate_series(1, 1500000) g; create index on ballast (a); create index on ballast (b); create index on ballast (a, b)"
        )
        const big = await backupNow()
        await stack.sql("drop table ballast")
        const before = await liveState()

        const restoring = restoreStopped(big)
        await waitFor(
          async () => expect(await databases()).toMatch(/abondance_restoring/),
          { interval: 50 }
        )
        ok(await stack.compose(["kill", "backup"]))
        const result = await restoring
        expect(result.stdout, "killed too late").not.toMatch(/Switching/)
        // Docker may still call it running for a moment: it would not start it.
        await waitFor(async () =>
          expect(await stack.inspect("backup", "{{.State.Running}}")).toBe(
            "false"
          )
        )
        await stack.up("backup")

        const after = await liveState()
        expect(after.files).toEqual(before.files)
        expect(after.settings).toEqual(before.settings)
        expect(
          await stack.sql(
            "select count(*) from pg_tables where tablename = 'ballast'"
          )
        ).toBe("0")
        // The next restore goes through despite the leftovers.
        ok(await restoreStopped(archive))
        expect(await liveState()).toEqual(original)
      })

      it("deletes nothing and says where everything is when the switch fails", async () => {
        // A mount point inside /data cannot be moved: the switch fails half way.
        const stuck = `${stack.project}-stuck`
        onCleanup(() => run("docker", ["volume", "rm", "-f", stuck]))
        const result = await stack.compose([
          "run",
          "--rm",
          "--no-deps",
          "-v",
          `${stuck}:/data/stuck`,
          "backup",
          "restore",
          archive,
        ])
        expect(result.code).not.toBe(0)
        const output = result.stdout + result.stderr
        expect(output).toMatch(
          /Restore interrupted while switching. Nothing was deleted/
        )
        expect(output).toMatch(/\/data\/\.before-restore/)
        expect(output).toMatch(/abondance_before_restore/)
        // Both copies of the database are still there.
        expect(await databases()).toMatch(/abondance_before_restore/)
        // Recover by hand as the message says, then check a new restore works.
        await stack.sql('drop database "abondance_before_restore"')
        await stack.compose([
          "run",
          "--rm",
          "--no-deps",
          "backup",
          "sh",
          "-c",
          "rm -rf /data/.restoring /data/.before-restore",
        ])
        await run("docker", ["volume", "rm", "-f", stuck])
        ok(await restoreStopped(archive))
        expect(await liveState()).toEqual(original)
      })
    })
  })
})
