import { createFileRoute } from "@tanstack/react-router"
import { inArray } from "drizzle-orm"
import { z } from "zod"
import { getCurrentUser } from "@/auth/session.server"
import { getDb } from "@/db/index.server"
import { recipe } from "@/db/schema"
import { readBody } from "@/lib/read-body.server"
import { getStorage } from "@/photos/storage.server"
import { exportFileName, exportRecipes } from "@/recipes/export.server"

const answer = (status: number, headers: Record<string, string> = {}) =>
  new Response(null, {
    status,
    headers: { "Cache-Control": "no-store", ...headers },
  })

/** Room for tens of thousands of ids. */
const maxBytes = 1024 * 1024

/**
 * Downloads the chosen recipes as one file. Sent by a plain form, with an `id`
 * for each: a web address would be too short for a whole cookbook.
 */
export const Route = createFileRoute("/api/recipes/export")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        // The browser shows the answer as a page when it is not a file.
        if (!(await getCurrentUser())) {
          return answer(303, { Location: "/sign-in" })
        }
        const body = await readBody(request, maxBytes)
        if (!body) return answer(413)
        const form = new URLSearchParams(new TextDecoder().decode(body))
        const ids = z.array(z.uuid()).min(1).safeParse(form.getAll("id"))
        if (!ids.success) return answer(400)
        try {
          const unique = [...new Set(ids.data)]
          const titles =
            unique.length === 1
              ? await getDb()
                  .select({ title: recipe.title })
                  .from(recipe)
                  .where(inArray(recipe.id, unique))
              : []
          const name = exportFileName(
            titles.map(({ title }) => title),
            new Date()
          )
          return new Response(exportRecipes(getDb(), getStorage(), unique), {
            headers: {
              "Content-Type": "application/json; charset=utf-8",
              "Content-Disposition": `attachment; filename="${name}"`,
              "X-Content-Type-Options": "nosniff",
              "Cache-Control": "no-store",
            },
          })
        } catch (error) {
          console.error("The recipes could not be exported:", error)
          return answer(503)
        }
      },
    },
  },
})
