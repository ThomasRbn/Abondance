import { createFileRoute } from "@tanstack/react-router"
import { z } from "zod"
import { getCurrentUser } from "@/auth/session.server"
import { getDb } from "@/db/index.server"
import { readBody } from "@/lib/read-body.server"
import { maxPhotoBytes } from "@/photos/sizes"
import { getStorage } from "@/photos/storage.server"
import { setRecipePhoto } from "@/recipes/recipe-photo.server"
import { recipeExists } from "@/recipes/recipes.server"

const answer = (status: number) =>
  new Response(null, { status, headers: { "Cache-Control": "no-store" } })

const statusOf = { TOO_LARGE: 413, UNREADABLE: 422, DELETED: 404 } as const

/** Receives the photo of a recipe's dish: the file itself is the body. */
export const Route = createFileRoute("/api/recipes/$recipeId/photo")({
  server: {
    handlers: {
      POST: async ({ params, request }) => {
        if (!(await getCurrentUser())) return answer(401)
        // A form on another site cannot send this type: the browser would ask
        // for permission first, and gets none.
        if (
          request.headers.get("content-type") !== "application/octet-stream"
        ) {
          return answer(415)
        }
        const { recipeId } = params
        if (!z.uuid().safeParse(recipeId).success) return answer(404)
        try {
          if (!(await recipeExists(getDb(), recipeId))) return answer(404)
          const data = await readBody(request, maxPhotoBytes)
          if (!data) return answer(413)
          const result = await setRecipePhoto(
            getDb(),
            getStorage(),
            recipeId,
            data
          )
          return answer(result.ok ? 204 : statusOf[result.error])
        } catch (error) {
          console.error(`The photo of recipe ${recipeId} was not saved:`, error)
          return answer(503)
        }
      },
    },
  },
})
