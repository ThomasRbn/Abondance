// Starts the production server: node scripts/start.ts
// Checks the configuration, applies migrations, then serves the built app
// and its static files. Runs with plain Node, after `bun run build`.
// With APP_ROLE=worker, does the background work instead.
import { serve } from "srvx"
import { staticMiddleware } from "srvx/static"
import { readEnv, readVersion } from "../src/env.ts"
import { migrateDatabase } from "./migrate.ts"

const env = readEnv()
const isWorker = env.APP_ROLE === "worker"
// Only one process migrates: the worker starts after the web app.
if (!isWorker) await migrateDatabase(env.DATABASE_URL)

type App = {
  fetch(request: Request): Response | Promise<Response>
  /** Stops what runs in the background. */
  stop(): Promise<void>
}
const entry = new URL("../dist/server/server.js", import.meta.url).href
const app: App = (await import(entry)).default

const dir = new URL("../dist/client", import.meta.url).pathname
// Built assets have a hash in their name, so browsers may keep them forever.
const assets = staticMiddleware({ dir, maxAge: 31_536_000, immutable: true })
const files = staticMiddleware({ dir })

const server = serve({
  port: Number(process.env.PORT ?? 3000),
  // The worker only answers the health check of its own container.
  hostname: isWorker ? "127.0.0.1" : undefined,
  silent: true,
  gracefulShutdown: false,
  middleware: [
    (request, next) =>
      new URL(request.url).pathname.startsWith("/assets/")
        ? assets(request, next)
        : files(request, next),
  ],
  fetch: (request) => app.fetch(request),
  error: (error) => {
    console.error(error)
    return new Response("Internal Server Error", { status: 500 })
  },
})

// Stop on `docker stop`: finish requests in flight, then exit, even though the
// database pool would keep the process alive. Docker kills the container
// 10 seconds after asking: give up on slow requests before that.
const shutdownTimeout = 5000
for (const signal of ["SIGTERM", "SIGINT"]) {
  process.once(signal, async () => {
    await Promise.race([
      // Whatever fails here, stopping must not.
      Promise.allSettled([server.close(), app.stop()]),
      new Promise((resolve) => setTimeout(resolve, shutdownTimeout)),
    ])
    process.exit(0)
  })
}

await server.ready()
const { version } = readVersion()
console.log(
  `Abondance ${version}${isWorker ? " worker" : ""} listening on ${server.url}`
)
