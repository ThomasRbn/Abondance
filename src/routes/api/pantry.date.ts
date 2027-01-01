import { createFileRoute } from "@tanstack/react-router"
import { readDateFromPhoto } from "@/ai/ai.server"
import { getCurrentUser } from "@/auth/session.server"
import { getDb } from "@/db/index.server"
import { today } from "@/meals/week"
import { type DateAnswer, dayOfCopy } from "@/pantry/package-date"
import { receivePhotos } from "@/photos/receive.server"
import { readSettings } from "@/settings/settings.server"

const headers = { "Cache-Control": "no-store" }
const refuse = (status: number) => new Response(null, { status, headers })

/** Reads the date on a photo of a package. Neither of them is saved. */
export const Route = createFileRoute("/api/pantry/date")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        if (!(await getCurrentUser())) return refuse(401)
        const answer = (data: DateAnswer) => Response.json(data, { headers })
        try {
          const photos = await receivePhotos(request, "photo", 1)
          if (typeof photos === "number") return refuse(photos)
          const [photo] = photos
          if (!photo) return refuse(400)
          const { region } = await readSettings(getDb())
          const result = await readDateFromPhoto(
            getDb(),
            { type: "image/webp", data: photo.files.large },
            region
          )
          if (!result.ok)
            return answer({ status: "failed", error: result.error })
          const day = dayOfCopy(result.data, today())
          const { printed } = result.data
          return answer(
            day && printed?.trim()
              ? { status: "read", day, printed: printed.trim().slice(0, 200) }
              : { status: "none" }
          )
        } catch (error) {
          console.error("The date on a package was not read:", error)
          return refuse(503)
        }
      },
    },
  },
})
