import { createFileRoute, Link, useRouter } from "@tanstack/react-router"
import { createClientOnlyFn, useServerFn } from "@tanstack/react-start"
import { cn } from "cn"
import { useEffect, useRef, useState } from "react"
import { getAiSettings } from "@/ai/ai.functions"
import { BackLabel, backLinkClass, EditPage } from "@/components/edit-page"
import { type Page, RecipePhotoImport } from "@/components/recipe-photo-import"
import { buttonVariants } from "@/components/ui/button"
import { m } from "@/paraglide/messages"
import { deleteImportFn, getImport } from "@/recipes/imports.functions"
import { preparePage, readPages } from "@/recipes/photo-import"

export const Route = createFileRoute("/_authed/recipes/import")({
  loader: async () => {
    const ai = await getAiSettings()
    const configured = ai.tasks.some(
      ({ task, choice }) => task === "read_recipe" && choice !== null
    )
    return { configured }
  },
  head: () => ({
    meta: [{ title: `${m.photo_import_title()} · Abondance` }],
  }),
  component: ImportPage,
})

/** pdf.js is heavy: it is only loaded once a PDF is chosen. */
const openPdf = createClientOnlyFn(
  async (file: File, max: number, signal: AbortSignal) =>
    (await import("@/recipes/pdf")).drawPdf(file, max, signal)
)

function ImportPage() {
  const { configured } = Route.useLoaderData()
  const router = useRouter()
  const follow = useServerFn(getImport)
  const remove = useServerFn(deleteImportFn)
  const [pages, setPages] = useState<Page[]>([])

  // Frees the photos, which the browser would otherwise keep in memory.
  const urls = useRef<string[]>([])
  urls.current = pages.map(({ url }) => url)
  useEffect(
    () => () => {
      for (const url of urls.current) URL.revokeObjectURL(url)
    },
    []
  )

  return (
    <EditPage
      title={m.photo_import_title()}
      back={
        <Link to="/recipes/new" className={backLinkClass}>
          <BackLabel>{m.recipe_edit_new_title()}</BackLabel>
        </Link>
      }
    >
      {configured ? (
        <RecipePhotoImport
          pages={pages}
          setPages={setPages}
          openPdf={openPdf}
          prepare={preparePage}
          read={(sent, onStep, signal) =>
            readPages(sent, onStep, signal, {
              get: (id) => follow({ data: { id } }),
              remove: (id) => remove({ data: { id } }),
            })
          }
          onLeave={async () => {
            router.clearCache()
            await router.navigate({ to: "/", replace: true })
          }}
          onRead={async (recipeId) => {
            // Pages seen earlier would show the recipes as they were.
            router.clearCache()
            await router.navigate({
              to: "/recipes/$recipeId/review",
              params: { recipeId },
              replace: true,
            })
          }}
        />
      ) : (
        <div className="flex flex-col gap-4">
          <p>{m.photo_import_no_ai()}</p>
          <Link
            to="/settings/ai"
            className={cn(buttonVariants(), "h-11 w-fit px-5")}
          >
            {m.photo_import_set_up_ai()}
          </Link>
        </div>
      )}
    </EditPage>
  )
}
