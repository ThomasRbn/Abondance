import { createFileRoute } from "@tanstack/react-router"
import { getCurrentUser } from "@/auth/session.server"
import { getDb } from "@/db/index.server"
import { getJobs } from "@/jobs/index.server"
import { readBody } from "@/lib/read-body.server"
import { getLocale } from "@/paraglide/runtime"
import { type ProcessedImage, processImage } from "@/photos/image.server"
import { maxPhotoBytes } from "@/photos/sizes"
import { getStorage } from "@/photos/storage.server"
import { createImport } from "@/recipes/imports.server"
import { maxPages, readHeader } from "@/recipes/photo-import"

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
 * Takes the photos of a recipe's pages, and answers once they are safe. They
 * are read in the background: see imports.server.ts.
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
          const images: ProcessedImage[] = []
          for (const file of files) {
            // Checked, and without the location where it was taken.
            const result = await processImage(
              new Uint8Array(await file.arrayBuffer())
            )
            if (!result.ok) {
              return answer(result.error === "TOO_LARGE" ? 413 : 422)
            }
            images.push(result.image)
          }
          // Given up while it was being sent.
          if (request.signal.aborted) return answer(400)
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
