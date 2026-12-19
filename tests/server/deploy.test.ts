import { execFile, spawn } from "node:child_process"
import { createHash } from "node:crypto"
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { afterEach, describe, expect, it } from "vitest"

const promoteScript = resolve("scripts/promote-tag.sh")
const agentScript = resolve("deploy/agent/abondance-deploy")

type ExecResult = { code: number; stdout: string; stderr: string }

function runScript(
  script: string,
  args: string[],
  env: NodeJS.ProcessEnv
): Promise<ExecResult> {
  return new Promise((resolvePromise) => {
    execFile(
      "bash",
      [script, ...args],
      { env: { ...process.env, ...env }, timeout: 30_000 },
      (error, stdout, stderr) => {
        const code =
          error && typeof error.code === "number" ? error.code : error ? 1 : 0
        resolvePromise({ code, stdout, stderr })
      }
    )
  })
}

function sha256(buf: Buffer | string) {
  return `sha256:${createHash("sha256").update(buf).digest("hex")}`
}

async function readBody(req: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = []
  for await (const chunk of req) chunks.push(Buffer.from(chunk))
  return Buffer.concat(chunks)
}

type StoredManifest = { contentType: string; body: Buffer; digest: string }

/** Local HTTP server faking GHCR OCI v2, GitHub Deployments API, ntfy and /api/health. */
async function createMockServices() {
  const manifests = new Map<string, StoredManifest>()
  const blobs = new Map<string, Buffer>()
  const putRequests: { repo: string; tag: string; digest: string }[] = []
  const deployments: {
    id: number
    ref: string
    environment: string
    description: string
    statuses: { state: string; description: string; environment_url?: string }[]
  }[] = []
  const notifications: {
    title: string
    priority: string
    tags: string
    click: string
    body: string
  }[] = []
  let healthState: {
    status: number
    body: Record<string, unknown>
  } = {
    status: 200,
    body: { status: "ok", database: "ok", version: "dev", commit: null },
  }
  let corruptDigestFor: string | null = null
  const failPutFor = new Set<string>()
  const corruptPutDigestOnce = new Set<string>()
  const streamClients: ServerResponse[] = []

  function publishRelease(opts: {
    repo: string
    tags: string[]
    version: string
    commit: string
    arch?: string
  }) {
    const arch = opts.arch ?? "amd64"
    const config = Buffer.from(
      JSON.stringify({
        config: {
          Labels: {
            "org.opencontainers.image.version": opts.version,
            "org.opencontainers.image.revision": opts.commit,
          },
        },
      })
    )
    const configDigest = sha256(config)
    blobs.set(`${opts.repo}:${configDigest}`, config)

    const platManifest = Buffer.from(
      JSON.stringify({
        schemaVersion: 2,
        mediaType: "application/vnd.oci.image.manifest.v1+json",
        config: { digest: configDigest },
      })
    )
    const platDigest = sha256(platManifest)
    manifests.set(`${opts.repo}:${platDigest}`, {
      contentType: "application/vnd.oci.image.manifest.v1+json",
      body: platManifest,
      digest: platDigest,
    })

    const index = Buffer.from(
      JSON.stringify({
        schemaVersion: 2,
        mediaType: "application/vnd.oci.image.index.v1+json",
        manifests: [
          {
            platform: { os: "linux", architecture: arch },
            digest: platDigest,
          },
          {
            platform: { os: "unknown", architecture: "unknown" },
            digest: sha256("attestation"),
            annotations: {
              "vnd.docker.reference.type": "attestation-manifest",
            },
          },
        ],
      })
    )
    const indexDigest = sha256(index)
    const stored: StoredManifest = {
      contentType: "application/vnd.oci.image.index.v1+json",
      body: index,
      digest: indexDigest,
    }
    manifests.set(`${opts.repo}:${indexDigest}`, stored)
    for (const tag of opts.tags) {
      manifests.set(`${opts.repo}:${tag}`, stored)
    }
    return indexDigest
  }

  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1")
    const path = url.pathname

    // OCI token endpoint
    if (path === "/token") {
      res.writeHead(200, { "Content-Type": "application/json" })
      res.end(JSON.stringify({ token: "mock-registry-token" }))
      return
    }

    // OCI manifests GET / PUT
    const manifestMatch = /^\/v2\/(.+)\/manifests\/([^/]+)$/.exec(path)
    if (manifestMatch) {
      const [, repo, ref] = manifestMatch
      if (req.method === "GET") {
        const entry = manifests.get(`${repo}:${ref}`)
        if (!entry) {
          res.writeHead(404)
          res.end("not found")
          return
        }
        const reported =
          corruptDigestFor === `${repo}:${ref}`
            ? `sha256:${"0".repeat(64)}`
            : entry.digest
        res.writeHead(200, {
          "Content-Type": entry.contentType,
          "Docker-Content-Digest": reported,
        })
        res.end(entry.body)
        return
      }
      if (req.method === "PUT") {
        const body = await readBody(req)
        if (failPutFor.has(`${repo}:${ref}`)) {
          res.writeHead(500)
          res.end("simulated registry failure")
          return
        }
        const digest = sha256(body)
        const contentType =
          req.headers["content-type"] ??
          "application/vnd.oci.image.index.v1+json"
        manifests.set(`${repo}:${ref}`, { contentType, body, digest })
        putRequests.push({ repo, tag: ref, digest })
        const reported = corruptPutDigestOnce.delete(`${repo}:${ref}`)
          ? `sha256:${"9".repeat(64)}`
          : digest
        res.writeHead(201, { "Docker-Content-Digest": reported })
        res.end()
        return
      }
    }

    // OCI blobs GET
    const blobMatch = /^\/v2\/(.+)\/blobs\/([^/]+)$/.exec(path)
    if (blobMatch && req.method === "GET") {
      const [, repo, digest] = blobMatch
      const blob = blobs.get(`${repo}:${digest}`)
      if (!blob) {
        res.writeHead(404)
        res.end("not found")
        return
      }
      res.writeHead(200, { "Content-Type": "application/json" })
      res.end(blob)
      return
    }

    // GitHub Deployments API
    const deployMatch = /^\/repos\/[^/]+\/[^/]+\/deployments$/.exec(path)
    if (deployMatch && req.method === "POST") {
      const data = JSON.parse((await readBody(req)).toString())
      const id = deployments.length + 1
      deployments.push({
        id,
        ref: data.ref,
        environment: data.environment,
        description: data.description,
        statuses: [],
      })
      res.writeHead(201, { "Content-Type": "application/json" })
      res.end(JSON.stringify({ id }))
      return
    }

    const statusMatch =
      /^\/repos\/[^/]+\/[^/]+\/deployments\/(\d+)\/statuses$/.exec(path)
    if (statusMatch && req.method === "POST") {
      const id = Number(statusMatch[1])
      const data = JSON.parse((await readBody(req)).toString())
      const dep = deployments.find((d) => d.id === id)
      dep?.statuses.push({
        state: data.state,
        description: data.description,
        environment_url: data.environment_url,
      })
      res.writeHead(201, { "Content-Type": "application/json" })
      res.end(JSON.stringify({ id: 1 }))
      return
    }

    // ntfy notifications
    if (path === "/notify" && req.method === "POST") {
      const body = (await readBody(req)).toString()
      notifications.push({
        title: String(req.headers.title ?? ""),
        priority: String(req.headers.priority ?? ""),
        tags: String(req.headers.tags ?? ""),
        click: String(req.headers.click ?? ""),
        body,
      })
      res.writeHead(200)
      res.end("ok")
      return
    }

    // ntfy wake-up JSON stream
    if (path === "/wake/json" && req.method === "GET") {
      res.writeHead(200, { "Content-Type": "application/x-ndjson" })
      res.write(`${JSON.stringify({ event: "open" })}\n`)
      streamClients.push(res)
      return
    }

    // /api/health
    if (path === "/api/health" && req.method === "GET") {
      res.writeHead(healthState.status, { "Content-Type": "application/json" })
      res.end(JSON.stringify(healthState.body))
      return
    }

    res.writeHead(404)
    res.end("not found")
  })

  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r))
  const addr = server.address()
  if (!addr || typeof addr === "string") throw new Error("no addr")
  const baseUrl = `http://127.0.0.1:${addr.port}`

  return {
    baseUrl,
    manifests,
    putRequests,
    deployments,
    notifications,
    publishRelease,
    setHealth(status: number, body: Record<string, unknown>) {
      healthState = { status, body }
    },
    setCorruptDigest(key: string | null) {
      corruptDigestFor = key
    },
    failPutFor,
    corruptPutDigestOnce,
    pushWakeMessage(message: string) {
      for (const client of streamClients) {
        client.write(`${JSON.stringify({ event: "message", message })}\n`)
      }
    },
    async close() {
      for (const client of streamClients) client.end()
      await new Promise<void>((r) => server.close(() => r()))
    },
  }
}

const cleanups: (() => Promise<void> | void)[] = []
afterEach(async () => {
  for (const fn of cleanups.splice(0).reverse()) await fn()
})

describe("promote-tag.sh", () => {
  it("promotes exact manifest bytes across multiple repositories", async () => {
    const mock = await createMockServices()
    cleanups.push(() => mock.close())

    const commit = "a".repeat(40)
    const webDigest = mock.publishRelease({
      repo: "thomasrbn/abondance",
      tags: ["sha-aaaaaaa"],
      version: "sha-aaaaaaa",
      commit,
    })
    const backupDigest = mock.publishRelease({
      repo: "thomasrbn/abondance-backup",
      tags: ["sha-aaaaaaa"],
      version: "sha-aaaaaaa",
      commit,
    })

    const res = await runScript(
      promoteScript,
      [
        "sha-aaaaaaa",
        "production",
        "thomasrbn/abondance",
        "thomasrbn/abondance-backup",
      ],
      {
        REGISTRY_URL: mock.baseUrl,
        REGISTRY_USER: "actor",
        REGISTRY_TOKEN: "secret",
      }
    )

    expect(res.code).toBe(0)
    expect(res.stdout).toContain(
      `thomasrbn/abondance:sha-aaaaaaa -> production (${webDigest})`
    )
    expect(res.stdout).toContain(
      `thomasrbn/abondance-backup:sha-aaaaaaa -> production (${backupDigest})`
    )
    expect(mock.manifests.get("thomasrbn/abondance:production")?.digest).toBe(
      webDigest
    )
    expect(
      mock.manifests.get("thomasrbn/abondance-backup:production")?.digest
    ).toBe(backupDigest)
  })

  it("moves nothing when one repository is missing the source tag", async () => {
    const mock = await createMockServices()
    cleanups.push(() => mock.close())

    mock.publishRelease({
      repo: "thomasrbn/abondance",
      tags: ["sha-aaaaaaa"],
      version: "sha-aaaaaaa",
      commit: "a".repeat(40),
    })

    const res = await runScript(
      promoteScript,
      [
        "sha-aaaaaaa",
        "production",
        "thomasrbn/abondance",
        "thomasrbn/abondance-backup",
      ],
      {
        REGISTRY_URL: mock.baseUrl,
        REGISTRY_USER: "actor",
        REGISTRY_TOKEN: "secret",
      }
    )

    expect(res.code).not.toBe(0)
    expect(res.stderr).toMatch(/thomasrbn\/abondance-backup:sha-aaaaaaa/)
    expect(mock.putRequests).toEqual([])
  })

  it("refuses invalid tags, repo names, and mismatched digests", async () => {
    const mock = await createMockServices()
    cleanups.push(() => mock.close())

    for (const args of [
      ["../evil", "production", "thomasrbn/abondance"],
      ["sha-aaaaaaa", "bad tag", "thomasrbn/abondance"],
      ["sha-aaaaaaa", "production", "BadRepo"],
    ]) {
      const res = await runScript(promoteScript, args, {
        REGISTRY_URL: mock.baseUrl,
        REGISTRY_USER: "actor",
        REGISTRY_TOKEN: "secret",
      })
      expect(res.code).not.toBe(0)
    }

    mock.publishRelease({
      repo: "thomasrbn/abondance",
      tags: ["sha-aaaaaaa"],
      version: "sha-aaaaaaa",
      commit: "a".repeat(40),
    })
    mock.setCorruptDigest("thomasrbn/abondance:sha-aaaaaaa")
    const res = await runScript(
      promoteScript,
      ["sha-aaaaaaa", "production", "thomasrbn/abondance"],
      {
        REGISTRY_URL: mock.baseUrl,
        REGISTRY_USER: "actor",
        REGISTRY_TOKEN: "secret",
      }
    )
    expect(res.code).not.toBe(0)
    expect(res.stderr).toMatch(/Digest mismatch/)
    expect(mock.putRequests).toEqual([])
  })

  it("rolls back earlier repos and names split repos when a second PUT fails", async () => {
    const mock = await createMockServices()
    cleanups.push(() => mock.close())

    const oldCommit = "1".repeat(40)
    const oldWeb = mock.publishRelease({
      repo: "thomasrbn/abondance",
      tags: ["sha-1111111", "production"],
      version: "sha-1111111",
      commit: oldCommit,
    })
    const oldBackup = mock.publishRelease({
      repo: "thomasrbn/abondance-backup",
      tags: ["sha-1111111", "production"],
      version: "sha-1111111",
      commit: oldCommit,
    })

    const newCommit = "2".repeat(40)
    mock.publishRelease({
      repo: "thomasrbn/abondance",
      tags: ["sha-2222222"],
      version: "sha-2222222",
      commit: newCommit,
    })
    mock.publishRelease({
      repo: "thomasrbn/abondance-backup",
      tags: ["sha-2222222"],
      version: "sha-2222222",
      commit: newCommit,
    })

    // Fail the second repo's PUT: the first repo should be rolled back to oldWeb.
    mock.failPutFor.add("thomasrbn/abondance-backup:production")
    const res = await runScript(
      promoteScript,
      [
        "sha-2222222",
        "production",
        "thomasrbn/abondance",
        "thomasrbn/abondance-backup",
      ],
      {
        REGISTRY_URL: mock.baseUrl,
        REGISTRY_USER: "actor",
        REGISTRY_TOKEN: "secret",
      }
    )

    expect(res.code).not.toBe(0)
    expect(res.stderr).toMatch(/Rolled back thomasrbn\/abondance:production/)
    expect(res.stderr).toMatch(/Re-run Deploy with version sha-2222222/)
    expect(mock.manifests.get("thomasrbn/abondance:production")?.digest).toBe(
      oldWeb
    )
    expect(
      mock.manifests.get("thomasrbn/abondance-backup:production")?.digest
    ).toBe(oldBackup)

    // When no previous tag existed, report the split repos and re-run command.
    mock.manifests.delete("thomasrbn/abondance:production")
    mock.manifests.delete("thomasrbn/abondance-backup:production")
    const res2 = await runScript(
      promoteScript,
      [
        "sha-2222222",
        "production",
        "thomasrbn/abondance",
        "thomasrbn/abondance-backup",
      ],
      {
        REGISTRY_URL: mock.baseUrl,
        REGISTRY_USER: "actor",
        REGISTRY_TOKEN: "secret",
      }
    )
    expect(res2.code).not.toBe(0)
    expect(res2.stderr).toMatch(
      /left split across:.*thomasrbn\/abondance.*thomasrbn\/abondance-backup/
    )
    expect(res2.stderr).toMatch(/Re-run Deploy with version sha-2222222/)
  })

  it("rolls back both repos when the second PUT returns a mismatched digest", async () => {
    const mock = await createMockServices()
    cleanups.push(() => mock.close())

    const oldCommit = "1".repeat(40)
    const oldWeb = mock.publishRelease({
      repo: "thomasrbn/abondance",
      tags: ["sha-1111111", "production"],
      version: "sha-1111111",
      commit: oldCommit,
    })
    const oldBackup = mock.publishRelease({
      repo: "thomasrbn/abondance-backup",
      tags: ["sha-1111111", "production"],
      version: "sha-1111111",
      commit: oldCommit,
    })

    const newCommit = "2".repeat(40)
    mock.publishRelease({
      repo: "thomasrbn/abondance",
      tags: ["sha-2222222"],
      version: "sha-2222222",
      commit: newCommit,
    })
    mock.publishRelease({
      repo: "thomasrbn/abondance-backup",
      tags: ["sha-2222222"],
      version: "sha-2222222",
      commit: newCommit,
    })

    mock.corruptPutDigestOnce.add("thomasrbn/abondance-backup:production")
    const res = await runScript(
      promoteScript,
      [
        "sha-2222222",
        "production",
        "thomasrbn/abondance",
        "thomasrbn/abondance-backup",
      ],
      {
        REGISTRY_URL: mock.baseUrl,
        REGISTRY_USER: "actor",
        REGISTRY_TOKEN: "secret",
      }
    )

    expect(res.code).not.toBe(0)
    expect(res.stderr).toMatch(/Promoted digest changed unexpectedly/)
    expect(mock.manifests.get("thomasrbn/abondance:production")?.digest).toBe(
      oldWeb
    )
    expect(
      mock.manifests.get("thomasrbn/abondance-backup:production")?.digest
    ).toBe(oldBackup)
  })
})

/** Creates a sandbox with fake `docker` and `gh` binaries to exercise the agent end-to-end. */
function createAgentSandbox(
  mock: Awaited<ReturnType<typeof createMockServices>>,
  opts: {
    failAttestation?: boolean
    failBackup?: boolean
    failUp?: boolean
    /** The Compose file has a worker. */
    worker?: boolean
    slowPullSeconds?: number
    onComposeUp?: (overrideContent: string) => void
  } = {}
) {
  const dir = mkdtempSync(join(tmpdir(), "abondance-agent-"))
  cleanups.push(() => rmSync(dir, { recursive: true, force: true }))

  const binDir = join(dir, "bin")
  const appDir = join(dir, "app")
  const stateDir = join(dir, "state")
  const logFile = join(dir, "calls.log")
  mkdirSync(binDir)
  mkdirSync(appDir)
  mkdirSync(stateDir)
  writeFileSync(
    join(appDir, "compose.yaml"),
    "services:\n  web:\n    image: x\n"
  )
  writeFileSync(join(appDir, ".env"), "POSTGRES_PASSWORD=test\n")

  // Fake `gh` CLI, which fails as long as this file exists.
  const attestationFailure = join(dir, "attestation-failure")
  if (opts.failAttestation) writeFileSync(attestationFailure, "")
  const ghBin = join(binDir, "gh")
  writeFileSync(
    ghBin,
    `#!/usr/bin/env bash
set -euo pipefail
echo "gh $*" >> "${logFile}"
if [ -e "${attestationFailure}" ]; then
  echo "no matching attestation" >&2
  exit 1
fi
exit 0
`
  )
  chmodSync(ghBin, 0o755)

  // Fake `docker` CLI that updates mock health state when `compose up` runs
  // by reading the commit/version encoded in the compose.override.yaml digest.
  const dockerBin = join(binDir, "docker")
  const healthHookFile = join(dir, "health-map.json")
  writeFileSync(healthHookFile, "{}")
  writeFileSync(
    dockerBin,
    `#!/usr/bin/env bash
set -euo pipefail
if [ "$*" = "compose config --services" ]; then
  printf '%s\\n' db web backup ${opts.worker ? "worker" : ""}
  exit 0
fi
echo "docker $*" >> "${logFile}"
case "$1" in
  pull)
    ${opts.slowPullSeconds ? `sleep ${opts.slowPullSeconds}` : ":"}
    exit 0
    ;;
  inspect)
    if [[ "$*" == *"RepoDigests"* ]]; then
      echo "127.0.0.1/thomasrbn/abondance@sha256:${"1".repeat(64)}"
    else
      echo "img-prev"
    fi
    exit 0
    ;;
  compose)
    shift
    case "$1" in
      ps)
        echo "cid-1"
        exit 0
        ;;
      exec)
        if [[ "$*" == *"backup backup"* ]]; then
          if [ "${opts.failBackup ? "1" : "0"}" = "1" ]; then
            echo "disk full" >&2
            exit 1
          fi
          echo "Backup written: /backups/abondance-20261218-120000.tar (12.0K)"
          exit 0
        fi
        if [[ "$*" == *"backup restore"* ]]; then
          echo "Restored: 1 tables, 0 files."
          exit 0
        fi
        exit 0
        ;;
      up)
        if [ "${opts.failUp ? "1" : "0"}" = "1" ] && [[ "$*" != *"db backup"* ]]; then
          echo "container failed to start" >&2
          exit 1
        fi
        exit 0
        ;;
      stop)
        exit 0
        ;;
    esac
    ;;
esac
exit 0
`
  )
  chmodSync(dockerBin, 0o755)

  const env: NodeJS.ProcessEnv = {
    PATH: `${binDir}:${process.env.PATH ?? ""}`,
    ABONDANCE_DEPLOY_ENV: "/dev/null",
    APP_DIR: appDir,
    STATE_DIR: stateDir,
    ARCH: "amd64",
    GITHUB_REPO: "ThomasRbn/Abondance",
    GITHUB_API_URL: mock.baseUrl,
    GITHUB_TOKEN: "gh-test-token",
    GITHUB_ENVIRONMENT: "production",
    APP_URL: "https://abondance.jindo.sh",
    REGISTRY_URL: mock.baseUrl,
    REGISTRY_HOST: new URL(mock.baseUrl).host,
    WEB_REPO: "thomasrbn/abondance",
    WORKER_REPO: "thomasrbn/abondance-worker",
    BACKUP_REPO: "thomasrbn/abondance-backup",
    DEPLOY_TAG: "production",
    HEALTH_URL: `${mock.baseUrl}/api/health`,
    HEALTH_TIMEOUT: "2",
    HEALTH_INTERVAL: "1",
    NTFY_WAKE_URL: `${mock.baseUrl}/wake`,
    NTFY_NOTIFY_URL: `${mock.baseUrl}/notify`,
    WATCH_BACKOFF_INITIAL: "1",
    WATCH_BACKOFF_MAX: "2",
  }

  return {
    dir,
    appDir,
    stateDir,
    env,
    fixAttestation: () => rmSync(attestationFailure),
    calls: () =>
      existsSync(logFile)
        ? readFileSync(logFile, "utf8").trim().split("\n")
        : [],
    override: () =>
      existsSync(join(appDir, "compose.override.yaml"))
        ? readFileSync(join(appDir, "compose.override.yaml"), "utf8")
        : "",
    deployed: () =>
      existsSync(join(stateDir, "deployed.json"))
        ? JSON.parse(readFileSync(join(stateDir, "deployed.json"), "utf8"))
        : null,
    failed: () =>
      existsSync(join(stateDir, "failed.json"))
        ? JSON.parse(readFileSync(join(stateDir, "failed.json"), "utf8"))
        : null,
  }
}

describe("abondance-deploy agent", () => {
  it("does nothing cleanly when the production tag does not exist yet", async () => {
    const mock = await createMockServices()
    cleanups.push(() => mock.close())
    const box = createAgentSandbox(mock)

    const res = await runScript(agentScript, ["check"], box.env)
    expect(res.code).toBe(0)
    expect(res.stdout).toMatch(/does not exist yet/)
    expect(box.calls()).toEqual([])
    expect(mock.deployments).toEqual([])
    expect(mock.notifications).toEqual([])
  })

  it("waits when web and backup production tags are mid-promotion", async () => {
    const mock = await createMockServices()
    cleanups.push(() => mock.close())
    const box = createAgentSandbox(mock)

    mock.publishRelease({
      repo: "thomasrbn/abondance",
      tags: ["production"],
      version: "sha-bbbbbbb",
      commit: "b".repeat(40),
    })
    mock.publishRelease({
      repo: "thomasrbn/abondance-backup",
      tags: ["production"],
      version: "sha-aaaaaaa",
      commit: "a".repeat(40),
    })

    const res = await runScript(agentScript, ["check"], box.env)
    expect(res.code).toBe(0)
    expect(res.stdout).toMatch(/mid-promotion/)
    expect(box.calls()).toEqual([])
    expect(mock.deployments).toEqual([])
  })

  it("verifies attestations, backs up, pins digests, reports to GitHub, notifies, and skips when up to date", async () => {
    const mock = await createMockServices()
    cleanups.push(() => mock.close())
    const box = createAgentSandbox(mock)

    const commit1 = "a".repeat(40)
    const webDigest1 = mock.publishRelease({
      repo: "thomasrbn/abondance",
      tags: ["production"],
      version: "sha-aaaaaaa",
      commit: commit1,
    })
    const backupDigest1 = mock.publishRelease({
      repo: "thomasrbn/abondance-backup",
      tags: ["production"],
      version: "sha-aaaaaaa",
      commit: commit1,
    })
    mock.setHealth(200, {
      status: "ok",
      database: "ok",
      version: "sha-aaaaaaa",
      commit: commit1,
    })

    const res1 = await runScript(agentScript, ["check"], box.env)
    expect(res1.code, res1.stderr).toBe(0)
    expect(box.override()).toContain(`thomasrbn/abondance@${webDigest1}`)
    expect(box.override()).toContain(
      `thomasrbn/abondance-backup@${backupDigest1}`
    )
    expect(box.deployed()).toMatchObject({
      web_digest: webDigest1,
      backup_digest: backupDigest1,
      version: "sha-aaaaaaa",
      commit: commit1,
    })
    expect(box.calls()).toEqual(
      expect.arrayContaining([
        expect.stringContaining(`gh attestation verify oci://`),
        expect.stringContaining(
          `--signer-workflow ThomasRbn/Abondance/.github/workflows/ci.yml`
        ),
        expect.stringContaining(`--source-ref refs/heads/master`),
        "docker compose exec -T backup backup",
        "docker compose up -d --wait --pull never",
      ])
    )
    expect(mock.deployments).toHaveLength(1)
    expect(mock.deployments[0]).toMatchObject({
      ref: commit1,
      environment: "production",
      statuses: [
        { state: "in_progress" },
        { state: "success", environment_url: "https://abondance.jindo.sh" },
      ],
    })
    expect(mock.notifications).toHaveLength(1)
    expect(mock.notifications[0].title).toBe("Abondance deployed: sha-aaaaaaa")
    expect(mock.notifications[0].click).toContain(`/commit/${commit1}`)

    // Running again does nothing.
    const callsBefore = box.calls().length
    const res2 = await runScript(agentScript, ["check"], box.env)
    expect(res2.code).toBe(0)
    expect(res2.stdout).toMatch(/Already up to date/)
    expect(box.calls()).toHaveLength(callsBefore)
    expect(mock.deployments).toHaveLength(1)

    // Deploying a second version links to the compare view.
    const commit2 = "b".repeat(40)
    mock.publishRelease({
      repo: "thomasrbn/abondance",
      tags: ["production"],
      version: "sha-bbbbbbb",
      commit: commit2,
    })
    mock.publishRelease({
      repo: "thomasrbn/abondance-backup",
      tags: ["production"],
      version: "sha-bbbbbbb",
      commit: commit2,
    })
    mock.setHealth(200, {
      status: "ok",
      database: "ok",
      version: "sha-bbbbbbb",
      commit: commit2,
    })

    const res3 = await runScript(agentScript, ["check"], box.env)
    expect(res3.code, res3.stderr).toBe(0)
    expect(mock.notifications[1].click).toBe(
      "https://github.com/ThomasRbn/Abondance/compare/aaaaaaa...bbbbbbb"
    )
  })

  it("refuses an unverified image, reports it once, and deploys it once verified", async () => {
    const mock = await createMockServices()
    cleanups.push(() => mock.close())
    const box = createAgentSandbox(mock, { failAttestation: true })

    const commit = "c".repeat(40)
    mock.publishRelease({
      repo: "thomasrbn/abondance",
      tags: ["production"],
      version: "sha-ccccccc",
      commit,
    })
    mock.publishRelease({
      repo: "thomasrbn/abondance-backup",
      tags: ["production"],
      version: "sha-ccccccc",
      commit,
    })

    const res = await runScript(agentScript, ["check"], box.env)
    expect(res.code).not.toBe(0)
    expect(box.calls().some((c) => c.startsWith("docker pull"))).toBe(false)
    expect(box.calls().some((c) => c.includes("compose up"))).toBe(false)
    expect(box.override()).toBe("")
    expect(box.failed()?.version).toBe("sha-ccccccc")
    expect(mock.deployments[0]?.statuses.at(-1)?.state).toBe("failure")
    expect(mock.notifications[0]?.priority).toBe("high")

    // The next scheduled check tries again, still refuses, and stays quiet.
    const verifications = () =>
      box.calls().filter((c) => c.startsWith("gh attestation")).length
    const before = verifications()
    const res2 = await runScript(agentScript, ["check"], box.env)
    expect(res2.code).not.toBe(0)
    expect(verifications()).toBeGreaterThan(before)
    expect(box.override()).toBe("")
    expect(mock.deployments).toHaveLength(1)
    expect(mock.notifications).toHaveLength(1)

    // GitHub is reachable again: the release goes out without --force.
    box.fixAttestation()
    mock.setHealth(200, {
      status: "ok",
      database: "ok",
      version: "sha-ccccccc",
      commit,
    })
    const res3 = await runScript(agentScript, ["check"], box.env)
    expect(res3.code, res3.stderr).toBe(0)
    expect(box.deployed()?.version).toBe("sha-ccccccc")
    expect(box.failed()).toBeNull()
    expect(mock.deployments.at(-1)?.statuses.at(-1)?.state).toBe("success")
  })

  it("aborts cleanly when pre-update backup fails, without touching running containers", async () => {
    const mock = await createMockServices()
    cleanups.push(() => mock.close())
    const box = createAgentSandbox(mock, { failBackup: true })

    const commit = "d".repeat(40)
    mock.publishRelease({
      repo: "thomasrbn/abondance",
      tags: ["production"],
      version: "sha-ddddddd",
      commit,
    })
    mock.publishRelease({
      repo: "thomasrbn/abondance-backup",
      tags: ["production"],
      version: "sha-ddddddd",
      commit,
    })

    const res = await runScript(agentScript, ["check"], box.env)
    expect(res.code).not.toBe(0)
    expect(box.calls().some((c) => c.startsWith("docker pull"))).toBe(false)
    expect(box.failed()).toBeNull()
    expect(mock.deployments[0]?.statuses.at(-1)?.state).toBe("failure")
  })

  it("rolls back images and restores the backup when health check fails, then skips retries", async () => {
    const mock = await createMockServices()
    cleanups.push(() => mock.close())
    const box = createAgentSandbox(mock)

    // Seed an already-deployed good version.
    const goodCommit = "1".repeat(40)
    const goodWeb = mock.publishRelease({
      repo: "thomasrbn/abondance",
      tags: ["sha-1111111"],
      version: "sha-1111111",
      commit: goodCommit,
    })
    const goodBackup = mock.publishRelease({
      repo: "thomasrbn/abondance-backup",
      tags: ["sha-1111111"],
      version: "sha-1111111",
      commit: goodCommit,
    })
    writeFileSync(
      join(box.stateDir, "deployed.json"),
      JSON.stringify({
        web_digest: goodWeb,
        backup_digest: goodBackup,
        version: "sha-1111111",
        commit: goodCommit,
      })
    )
    writeFileSync(
      join(box.appDir, "compose.override.yaml"),
      `services:\n  web:\n    image: good/web@${goodWeb}\n  backup:\n    image: good/backup@${goodBackup}\n`
    )

    // Promote a broken version whose /api/health keeps reporting the wrong commit/status.
    const badCommit = "2".repeat(40)
    mock.publishRelease({
      repo: "thomasrbn/abondance",
      tags: ["production"],
      version: "sha-2222222",
      commit: badCommit,
    })
    mock.publishRelease({
      repo: "thomasrbn/abondance-backup",
      tags: ["production"],
      version: "sha-2222222",
      commit: badCommit,
    })
    // Health keeps returning the previous version (simulating bad release / rollback recovery).
    mock.setHealth(200, {
      status: "ok",
      database: "ok",
      version: "sha-1111111",
      commit: goodCommit,
    })

    const res = await runScript(agentScript, ["check"], box.env)
    expect(res.code).not.toBe(0)
    expect(box.override()).toContain(`good/web@${goodWeb}`)
    expect(box.override()).toContain(`good/backup@${goodBackup}`)
    expect(box.calls()).toEqual(
      expect.arrayContaining([
        "docker compose stop web",
        "docker compose exec -T backup restore /backups/abondance-20261218-120000.tar",
      ])
    )
    expect(box.failed()?.version).toBe("sha-2222222")
    expect(mock.deployments[0]?.statuses.map((s) => s.state)).toEqual([
      "in_progress",
      "failure",
    ])
    expect(mock.notifications[0]?.body).toMatch(/rolled back to sha-1111111/)

    // Next timer tick skips the failed release.
    const retry = await runScript(agentScript, ["check"], box.env)
    expect(retry.code).toBe(0)
    expect(retry.stdout).toMatch(/Skipping previously failed release/)

    // Promoting an older working version (manual rollback via Deploy) succeeds.
    const olderCommit = "3".repeat(40)
    mock.publishRelease({
      repo: "thomasrbn/abondance",
      tags: ["production"],
      version: "sha-3333333",
      commit: olderCommit,
    })
    mock.publishRelease({
      repo: "thomasrbn/abondance-backup",
      tags: ["production"],
      version: "sha-3333333",
      commit: olderCommit,
    })
    mock.setHealth(200, {
      status: "ok",
      database: "ok",
      version: "sha-3333333",
      commit: olderCommit,
    })
    const rollbackDeploy = await runScript(agentScript, ["check"], box.env)
    expect(rollbackDeploy.code, rollbackDeploy.stderr).toBe(0)
    expect(box.deployed()?.version).toBe("sha-3333333")
    expect(box.failed()).toBeNull()
  })

  describe("with a worker", () => {
    const images = ["abondance", "abondance-backup", "abondance-worker"]
    type Mock = Awaited<ReturnType<typeof createMockServices>>

    /** Promotes a version of every image, or of those named. */
    function promote(mock: Mock, digit: string, names = images) {
      const commit = digit.repeat(40)
      const version = `sha-${digit.repeat(7)}`
      const digests = names.map((name) =>
        mock.publishRelease({
          repo: `thomasrbn/${name}`,
          tags: ["production"],
          version,
          commit,
        })
      )
      return { commit, version, digests }
    }
    const run = (mock: Mock, release: { commit: string; version: string }) =>
      mock.setHealth(200, {
        status: "ok",
        database: "ok",
        version: release.version,
        commit: release.commit,
      })
    async function setup(opts: Parameters<typeof createAgentSandbox>[1] = {}) {
      const mock = await createMockServices()
      cleanups.push(() => mock.close())
      return { mock, box: createAgentSandbox(mock, { worker: true, ...opts }) }
    }

    it("verifies and pins its image too, then is up to date", async () => {
      const { mock, box } = await setup()
      const release = promote(mock, "a")
      run(mock, release)
      const res = await runScript(agentScript, ["check"], box.env)
      expect(res.code, res.stderr).toBe(0)
      const worker = `thomasrbn/abondance-worker@${release.digests[2]}`
      expect(box.override()).toMatch(
        new RegExp(`\\n  worker:\\n    image: \\S+${worker}\\n$`)
      )
      expect(box.deployed()?.worker_digest).toBe(release.digests[2])
      const calls = box.calls()
      const at = (start: string) =>
        calls.findIndex(
          (call) => call.startsWith(start) && call.includes(worker)
        )
      expect(at("gh attestation verify")).toBeGreaterThanOrEqual(0)
      expect(at("docker pull")).toBeGreaterThan(at("gh attestation verify"))

      const again = await runScript(agentScript, ["check"], box.env)
      expect(again.stdout).toMatch(/Already up to date/)
    })

    it("deploys it once it is added to the Compose file", async () => {
      const { mock, box } = await setup()
      const release = promote(mock, "a")
      run(mock, release)
      writeFileSync(
        join(box.stateDir, "deployed.json"),
        JSON.stringify({
          web_digest: release.digests[0],
          backup_digest: release.digests[1],
          version: release.version,
          commit: release.commit,
        })
      )
      const res = await runScript(agentScript, ["check"], box.env)
      expect(res.code, res.stderr).toBe(0)
      expect(box.deployed()?.worker_digest).toBe(release.digests[2])
    })

    it("is ignored when the Compose file has none", async () => {
      const { mock, box } = await setup({ worker: false })
      run(mock, promote(mock, "a"))
      const res = await runScript(agentScript, ["check"], box.env)
      expect(res.code, res.stderr).toBe(0)
      expect(box.override()).not.toContain("worker")
      expect(box.calls().join("\n")).not.toContain("worker")
    })

    it("waits until its image has the same version", async () => {
      const { mock, box } = await setup()
      promote(mock, "b", images.slice(0, 2))
      const missing = await runScript(agentScript, ["check"], box.env)
      expect(missing.code).toBe(0)
      expect(missing.stdout).toMatch(
        /abondance-worker:production does not exist/
      )
      promote(mock, "a", ["abondance-worker"])
      const older = await runScript(agentScript, ["check"], box.env)
      expect(older.code).toBe(0)
      expect(older.stdout).toMatch(
        /mid-promotion \(web=bbbbbbb, worker=aaaaaaa/
      )
      expect(box.calls()).toEqual([])
    })

    /** Deploys a version that never becomes healthy, after a good one. */
    async function failAfter(previous: string) {
      const { mock, box } = await setup()
      const good = { commit: "1".repeat(40), version: "sha-1111111" }
      run(mock, good)
      writeFileSync(
        join(box.stateDir, "deployed.json"),
        JSON.stringify({ web_digest: "x", backup_digest: "x", ...good })
      )
      writeFileSync(join(box.appDir, "compose.override.yaml"), previous)
      promote(mock, "2")
      const res = await runScript(agentScript, ["check"], box.env)
      expect(res.code).not.toBe(0)
      expect(box.override()).toBe(previous)
      expect(mock.notifications[0]?.body).toMatch(/rolled back to sha-1111111/)
      const calls = box.calls()
      const restore = calls.findIndex((call) => call.includes("backup restore"))
      // It would keep the database in use.
      expect(calls.indexOf("docker compose stop web worker")).toBeLessThan(
        restore
      )
      expect(calls).toContain("docker compose stop web worker")
      const retry = await runScript(agentScript, ["check"], box.env)
      expect(retry.stdout).toMatch(/Skipping previously failed release/)
      return { last: calls.at(-1), stderr: res.stderr }
    }
    const withoutWorker =
      "services:\n  web:\n    image: good/web\n  backup:\n    image: good/backup\n"

    it("goes back with the others when a release fails", async () => {
      const { last } = await failAfter(
        `${withoutWorker}  worker:\n    image: good/worker\n`
      )
      expect(last).toBe("docker compose up -d --wait --pull never")
    })

    it("stays stopped when the version before had none", async () => {
      const { last, stderr } = await failAfter(withoutWorker)
      expect(last).toBe(
        "docker compose up -d --wait --pull never db web backup"
      )
      expect(stderr).toMatch(/No worker image to go back to/)
    })
  })

  it("serializes concurrent checks with a lock", async () => {
    const mock = await createMockServices()
    cleanups.push(() => mock.close())
    const box = createAgentSandbox(mock, { slowPullSeconds: 2 })

    const commit = "e".repeat(40)
    mock.publishRelease({
      repo: "thomasrbn/abondance",
      tags: ["production"],
      version: "sha-eeeeeee",
      commit,
    })
    mock.publishRelease({
      repo: "thomasrbn/abondance-backup",
      tags: ["production"],
      version: "sha-eeeeeee",
      commit,
    })
    mock.setHealth(200, {
      status: "ok",
      database: "ok",
      version: "sha-eeeeeee",
      commit,
    })

    const [first, second] = await Promise.all([
      runScript(agentScript, ["check"], box.env),
      new Promise<ExecResult>((r) =>
        setTimeout(
          () => runScript(agentScript, ["check"], box.env).then(r),
          200
        )
      ),
    ])

    expect(first.code).toBe(0)
    expect(second.code).toBe(0)
    expect(first.stdout + second.stdout).toMatch(
      /Another deployment check is already running/
    )
    expect(mock.deployments).toHaveLength(1)
  })

  it("wakes up and deploys when ntfy emits a message in watch mode", async () => {
    const mock = await createMockServices()
    cleanups.push(() => mock.close())
    const box = createAgentSandbox(mock)

    const watcher = spawn("bash", [agentScript, "watch"], {
      env: { ...process.env, ...box.env },
      stdio: ["ignore", "pipe", "pipe"],
    })
    cleanups.push(() => {
      watcher.kill("SIGTERM")
    })

    let output = ""
    watcher.stdout.on("data", (d) => {
      output += d.toString()
    })

    // Wait for initial connection + check.
    const waitUntil = async (pred: () => boolean, timeoutMs = 8000) => {
      const deadline = Date.now() + timeoutMs
      while (!pred()) {
        if (Date.now() > deadline)
          throw new Error(`Timed out. Output:\n${output}`)
        await new Promise((r) => setTimeout(r, 100))
      }
    }
    await waitUntil(() => output.includes("Connected to ntfy wake-up stream"))

    // Now promote a release and send a wake-up message.
    const commit = "f".repeat(40)
    mock.publishRelease({
      repo: "thomasrbn/abondance",
      tags: ["production"],
      version: "sha-fffffff",
      commit,
    })
    mock.publishRelease({
      repo: "thomasrbn/abondance-backup",
      tags: ["production"],
      version: "sha-fffffff",
      commit,
    })
    mock.setHealth(200, {
      status: "ok",
      database: "ok",
      version: "sha-fffffff",
      commit,
    })
    mock.pushWakeMessage("deploy sha-fffffff")

    await waitUntil(
      () =>
        box.deployed()?.version === "sha-fffffff" &&
        mock.deployments[0]?.statuses.at(-1)?.state === "success"
    )
    expect(mock.deployments).toHaveLength(1)
    expect(mock.deployments[0].statuses.at(-1)?.state).toBe("success")
  })

  it("exits with EX_CONFIG (78) in watch mode when NTFY_WAKE_URL is unset", async () => {
    const mock = await createMockServices()
    cleanups.push(() => mock.close())
    const box = createAgentSandbox(mock)

    const res = await runScript(agentScript, ["watch"], {
      ...box.env,
      NTFY_WAKE_URL: "",
    })
    expect(res.code).toBe(78)
    expect(res.stderr).toMatch(/NTFY_WAKE_URL must be set/)
  })
})
