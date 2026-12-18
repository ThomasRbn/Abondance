import { createFileRoute } from "@tanstack/react-router"
import { sql } from "drizzle-orm"
import { getDb } from "@/db/index.server"
import { readVersion } from "@/env"

/** For container health checks and deployments: is the app up, and which version. */
export const Route = createFileRoute("/api/health")({
  server: {
    handlers: {
      GET: async () => {
        const database = await getDb()
          .execute(sql`select 1`)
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
