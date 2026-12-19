import { createFileRoute } from "@tanstack/react-router"
import { readRecipeFromPhotos } from "@/ai/ai.server"
import type { AiImage } from "@/ai/chat.server"
import { getCurrentUser } from "@/auth/session.server"
import { getDb } from "@/db/index.server"
import { readBody } from "@/lib/read-body.server"
import { processImage } from "@/photos/image.server"
import { maxPhotoBytes } from "@/photos/sizes"
import { maxPages, type ReadAnswer, readHeader } from "@/recipes/photo-import"

const headers = { "Cache-Control": "no-store" }
const answer = (status: number) => new Response(null, { status, headers })

/** The files sent as "page", or null when the body is something else. */
async function readFiles(
  body: Uint8Array,
  type: string
): Promise<File[] | null> {
  try {
    const form = await new Response(new Uint8Array(body), {
      headers: { "Content-Type": type },
    }).formData()
    const pages = form.getAll("page")
    return pages.every((page) => page instanceof File) ? pages : null
  } catch {
    return null
  }
}

/**
 * Reads a recipe on photos of its pages, with the configured AI. Keeps
 * neither the photos nor the recipe: the user checks it, then saves it.
 */
export const Route = createFileRoute("/api/recipes/read")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        if (!(await getCurrentUser())) return answer(401)
        const type = request.headers.get("content-type") ?? ""
        if (
          !request.headers.has(readHeader) ||
          !type.startsWith("multipart/form-data")
        ) {
          return answer(415)
        }
        try {
          const body = await readBody(request, maxPhotoBytes)
          if (!body) return answer(413)
          const files = await readFiles(body, type)
          if (!files || files.length < 1 || files.length > maxPages) {
            return answer(400)
          }
          const pages: AiImage[] = []
          for (const file of files) {
            // Checked, and without the location where it was taken.
            const result = await processImage(
              new Uint8Array(await file.arrayBuffer())
            )
            if (!result.ok) {
              return answer(result.error === "TOO_LARGE" ? 413 : 422)
            }
            pages.push({ type: "image/webp", data: result.image.files.large })
          }
          const result: ReadAnswer = await readRecipeFromPhotos(getDb(), pages)
          return Response.json(result, { headers })
        } catch (error) {
          console.error("A recipe was not read:", error)
          return answer(503)
        }
      },
    },
  },
})
