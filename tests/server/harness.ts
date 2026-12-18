import { type ChildProcess, spawn } from "node:child_process"
import { existsSync } from "node:fs"
import { createServer } from "node:net"

export async function freePort(): Promise<number> {
  const server = createServer()
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
  const address = server.address()
  await new Promise((resolve) => server.close(resolve))
  if (!address || typeof address === "string") throw new Error("no port")
  return address.port
}

export type RunningServer = {
  url: string
  process: ChildProcess
  output: () => string
  /** Resolves with the exit code once the process has stopped. */
  exited: Promise<number | null>
  stop: (signal?: NodeJS.Signals) => Promise<number | null>
}

/** Runs the production server (`node scripts/start.ts`) as Docker would. */
export async function startServer(
  env: Record<string, string>,
  options: { waitForReady?: boolean; timeout?: number } = {}
): Promise<RunningServer> {
  if (!existsSync("dist/server/server.js")) {
    throw new Error("Build the app first: bun run build")
  }
  const port = await freePort()
  let output = ""
  const child = spawn(process.execPath, ["scripts/start.ts"], {
    env: {
      PATH: process.env.PATH ?? "",
      NODE_ENV: "production",
      PORT: String(port),
      ...env,
    },
    stdio: ["ignore", "pipe", "pipe"],
  })
  child.stdout?.on("data", (chunk) => {
    output += chunk
  })
  child.stderr?.on("data", (chunk) => {
    output += chunk
  })
  const exited = new Promise<number | null>((resolve) =>
    child.once("exit", (code) => resolve(code))
  )

  const server: RunningServer = {
    url: `http://127.0.0.1:${port}`,
    process: child,
    output: () => output,
    exited,
    async stop(signal = "SIGTERM") {
      if (child.exitCode === null && child.signalCode === null) {
        child.kill(signal)
      }
      return exited
    },
  }

  if (options.waitForReady === false) return server

  const deadline = Date.now() + (options.timeout ?? 20_000)
  while (!output.includes("listening on")) {
    if (child.exitCode !== null) {
      throw new Error(`The server stopped:\n${output}`)
    }
    if (Date.now() > deadline) {
      child.kill("SIGKILL")
      throw new Error(`The server did not start:\n${output}`)
    }
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
  return server
}

/** Polls until the check passes, or fails with the last error. */
export async function eventually<T>(
  check: () => Promise<T>,
  timeout = 15_000
): Promise<T> {
  const deadline = Date.now() + timeout
  for (;;) {
    try {
      return await check()
    } catch (error) {
      if (Date.now() > deadline) throw error
      await new Promise((resolve) => setTimeout(resolve, 200))
    }
  }
}
