import { createFileRoute } from "@tanstack/react-router"
import { getCurrentUser } from "@/auth/session.server"
import { getDb } from "@/db/index.server"
import { getJobs } from "@/jobs/index.server"
import { getLocale } from "@/paraglide/runtime"
import { receivePhotos } from "@/photos/receive.server"
import { getStorage } from "@/photos/storage.server"
import { createImport } from "@/recipes/imports.server"
import { maxPages } from "@/recipes/photo-import"

const headers = { "Cache-Control": "no-store" }
const answer = (status: number) => new Response(null, { status, headers })

/**
 * Takes the photos of a recipe's pages, and answers once they are safe. They
 * are read in the background: see imports.server.ts.
 */
export const Route = createFileRoute("/api/recipes/read")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        if (!(await getCurrentUser())) return answer(401)
        try {
          const images = await receivePhotos(request, "page", maxPages)
          if (typeof images === "number") return answer(images)
          const { wake } = await getJobs()
          const id = await createImport(
            getDb(),
            getStorage(),
            images,
            getLocale(),
            wake
          )
          return Response.json({ id }, { status: 201, headers })
        } catch (error) {
          console.error("The pages of a recipe were not saved:", error)
          return answer(503)
        }
      },
    },
  },
})
