import { createFileRoute } from "@tanstack/react-router"
import { sql } from "drizzle-orm"
import { getDb } from "@/db/index.server"
import { readVersion } from "@/env"

// Docker's health check gives up after 5 seconds: answer before that, even
// when the database hangs.
const databaseTimeout = 3000

function timeout(ms: number) {
  return new Promise<never>((_, reject) => {
    setTimeout(() => reject(new Error("Timed out")), ms).unref()
  })
}

/** For container health checks and deployments: is the app up, and which version. */
export const Route = createFileRoute("/api/health")({
  server: {
    handlers: {
      GET: async () => {
        const database = await Promise.race([
          getDb().execute(sql`select 1`),
          timeout(databaseTimeout),
        ])
          .then(() => "ok" as const)
          .catch(() => "unavailable" as const)
        const ok = database === "ok"
        return Response.json(
          { status: ok ? "ok" : "error", database, ...readVersion() },
          { status: ok ? 200 : 503, headers: { "Cache-Control": "no-store" } }
        )
      },
    },
  },
})
