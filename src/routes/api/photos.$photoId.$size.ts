import { createFileRoute } from "@tanstack/react-router"
import { z } from "zod"
import { getCurrentUser } from "@/auth/session.server"
import { getDb } from "@/db/index.server"
import { readPhoto } from "@/photos/photos.server"
import { photoSizeNames } from "@/photos/sizes"
import { getStorage } from "@/photos/storage.server"

const paramsSchema = z.object({
  photoId: z.uuid(),
  size: z.enum(photoSizeNames),
})

const refuse = (status: number) =>
  new Response(null, { status, headers: { "Cache-Control": "no-store" } })

/** A stored photo, for signed-in people only. */
export const Route = createFileRoute("/api/photos/$photoId/$size")({
  server: {
    handlers: {
      GET: async ({ params }) => {
        if (!(await getCurrentUser())) return refuse(401)
        const parsed = paramsSchema.safeParse(params)
        if (!parsed.success) return refuse(404)
        const { photoId, size } = parsed.data
        try {
          const data = await readPhoto(getDb(), getStorage(), photoId, size)
          if (!data) return refuse(404)
          return new Response(data, {
            headers: {
              "Content-Type": "image/webp",
              "Content-Length": String(data.byteLength),
              "X-Content-Type-Options": "nosniff",
              // A photo never changes, but it can be deleted: a day keeps pages
              // fast without showing it long after. Private keeps it out of
              // caches that several people share.
              "Cache-Control": "private, max-age=86400, immutable",
            },
          })
        } catch (error) {
          console.error(`Photo ${photoId} could not be read:`, error)
          return refuse(503)
        }
      },
    },
  },
})
