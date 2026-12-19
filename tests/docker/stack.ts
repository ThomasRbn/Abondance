import { execFile } from "node:child_process"
import { randomBytes } from "node:crypto"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { freePort } from "../server/harness"

export type Result = { code: number; stdout: string; stderr: string }

export function run(
  command: string,
  args: string[],
  options: {
    env?: NodeJS.ProcessEnv
    replaceEnv?: boolean
    input?: string | Buffer
    timeout?: number
  } = {}
): Promise<Result> {
  return new Promise((resolve) => {
    const child = execFile(
      command,
      args,
      {
        env: options.replaceEnv
          ? options.env
          : { ...process.env, ...options.env },
        maxBuffer: 64 * 1024 * 1024,
        timeout: options.timeout ?? 300_000,
      },
      (error, stdout, stderr) => {
        const code =
          error && typeof error.code === "number" ? error.code : error ? 1 : 0
        resolve({ code, stdout, stderr })
      }
    )
    if (options.input !== undefined) child.stdin?.end(options.input)
  })
}

export const dockerAvailable =
  (await run("docker", ["info", "--format", "{{.ServerVersion}}"])).code === 0

export const images = {
  web: process.env.ABONDANCE_TEST_WEB_IMAGE ?? "abondance:test",
  worker: process.env.ABONDANCE_TEST_WORKER_IMAGE ?? "abondance-worker:test",
  backup: process.env.ABONDANCE_TEST_BACKUP_IMAGE ?? "abondance-backup:test",
}

export const imagesBuilt =
  dockerAvailable &&
  (await run("docker", ["image", "inspect", ...Object.values(images)])).code ===
    0

/** Fails with the command's output when it did not succeed. */
export function ok(result: Result): string {
  if (result.code !== 0) {
    throw new Error(
      `Exit ${result.code}\n--- stdout\n${result.stdout}\n--- stderr\n${result.stderr}`
    )
  }
  return result.stdout
}

/**
 * The production Compose setup, under its own project name, with its own
 * volumes, port and backup folder.
 */
export async function createStack(settings: Record<string, string> = {}) {
  const project = `abondance-test-${randomBytes(4).toString("hex")}`
  const folder = mkdtempSync(join(tmpdir(), "abondance-stack-"))
  const backups = join(folder, "backups")
  const port = await freePort()
  const env = {
    POSTGRES_PASSWORD: randomBytes(16).toString("hex"),
    ABONDANCE_ADDRESS: "127.0.0.1",
    ABONDANCE_PORT: String(port),
    BACKUP_DIR: backups,
    ...settings,
  }
  // Settings go through the environment, so any character works. The empty
  // file keeps a local deploy/.env out of the tests.
  const envFile = join(folder, ".env")
  writeFileSync(envFile, "")
  const composeEnv = {
    PATH: process.env.PATH,
    HOME: process.env.HOME,
    DOCKER_HOST: process.env.DOCKER_HOST,
    DOCKER_CONTEXT: process.env.DOCKER_CONTEXT,
    ABONDANCE_TEST_WEB_IMAGE: images.web,
    ABONDANCE_TEST_WORKER_IMAGE: images.worker,
    ABONDANCE_TEST_BACKUP_IMAGE: images.backup,
    ...env,
  }

  const compose = (
    args: string[],
    options: { input?: string | Buffer; published?: boolean } = {}
  ) =>
    run(
      "docker",
      [
        "compose",
        "--project-name",
        project,
        "--env-file",
        envFile,
        "-f",
        "deploy/compose.yaml",
        // Without it, the published images: ABONDANCE_TAG, "main" by default.
        ...(options.published ? [] : ["-f", "tests/docker/compose.test.yaml"]),
        ...args,
      ],
      { input: options.input, env: composeEnv, replaceEnv: true }
    )

  const stack = {
    project,
    backups,
    url: `http://127.0.0.1:${port}`,
    env,
    compose,
    up: async (...services: string[]) =>
      ok(await compose(["up", "-d", "--wait", ...services])),
    /** Runs a command in a running service. */
    exec: (service: string, command: string[], user?: string) =>
      compose([
        "exec",
        "-T",
        ...(user ? ["--user", user] : []),
        service,
        ...command,
      ]),
    sh: (service: string, script: string, user?: string) =>
      stack.exec(service, ["sh", "-c", script], user),
    /** Runs SQL in the app's database and returns the rows, tab-separated. */
    sql: async (statement: string) =>
      ok(
        await compose([
          "exec",
          "-T",
          "db",
          "psql",
          "-U",
          "abondance",
          "-d",
          "abondance",
          "-v",
          "ON_ERROR_STOP=1",
          "-tA",
          "-c",
          statement,
        ])
      ).trim(),
    health: async () => {
      try {
        const response = await fetch(`${stack.url}/api/health`, {
          signal: AbortSignal.timeout(10_000),
        })
        return response.status
      } catch {
        return 0
      }
    },
    /** The id of a service's container, to inspect it. */
    container: async (service: string) =>
      ok(await compose(["ps", "-a", "-q", service])).trim(),
    inspect: async (service: string, format: string) =>
      ok(
        await run("docker", [
          "inspect",
          "-f",
          format,
          await stack.container(service),
        ])
      ).trim(),
    async destroy() {
      await compose(["down", "--volumes", "--remove-orphans", "-t", "1"])
      // Archives are written by root in the container: remove them from there.
      await run("docker", [
        "run",
        "--rm",
        "-v",
        `${folder}:/folder`,
        "alpine:3",
        "rm",
        "-rf",
        "/folder/backups",
      ])
      rmSync(folder, { recursive: true, force: true })
    },
  }
  return stack
}

export type Stack = Awaited<ReturnType<typeof createStack>>

/** Polls until the check passes. */
export async function waitFor<T>(
  check: () => Promise<T>,
  { timeout = 60_000, interval = 500 } = {}
): Promise<T> {
  const deadline = Date.now() + timeout
  for (;;) {
    try {
      return await check()
    } catch (error) {
      if (Date.now() > deadline) throw error
      await new Promise((resolve) => setTimeout(resolve, interval))
    }
  }
}
