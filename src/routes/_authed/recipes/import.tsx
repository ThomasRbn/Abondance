import {
  createFileRoute,
  getRouteApi,
  Link,
  useRouter,
} from "@tanstack/react-router"
import { createClientOnlyFn, useServerFn } from "@tanstack/react-start"
import { cn } from "cn"
import { useEffect, useRef, useState } from "react"
import { getAiSettings } from "@/ai/ai.functions"
import type { ReadRecipe } from "@/ai/convert"
import { BackLabel, backLinkClass, EditPage } from "@/components/edit-page"
import { RecipeForm } from "@/components/recipe-form"
import { type Page, RecipePhotoImport } from "@/components/recipe-photo-import"
import { Button, buttonVariants } from "@/components/ui/button"
import { getIngredients } from "@/ingredients/ingredients.functions"
import { useFormatter } from "@/lib/use-formatter"
import { m } from "@/paraglide/messages"
import { preparePage, readPages } from "@/recipes/photo-import"
import { draftOfRead } from "@/recipes/read-draft"
import { createRecipeFn, getAppliances } from "@/recipes/recipes.functions"

export const Route = createFileRoute("/_authed/recipes/import")({
  loader: async () => {
    const [ai, appliances, ingredients] = await Promise.all([
      getAiSettings(),
      getAppliances(),
      getIngredients(),
    ])
    const configured = ai.tasks.some(
      ({ task, choice }) => task === "read_recipe" && choice !== null
    )
    return { configured, appliances, ingredients }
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

const authedRoute = getRouteApi("/_authed")

/** A photo to compare with. A tap enlarges it: fractions are tiny. */
function PagePhoto({ url, number }: { url: string; number: number }) {
  const [zoomed, setZoomed] = useState(false)
  return (
    <button
      type="button"
      aria-pressed={zoomed}
      aria-label={m.photo_import_zoom({ number })}
      className={cn(
        "block w-full overflow-auto rounded-2xl bg-secondary outline-none focus-visible:ring-3 focus-visible:ring-ring/30",
        zoomed ? "max-h-[70svh] cursor-zoom-out" : "cursor-zoom-in"
      )}
      onClick={() => setZoomed(!zoomed)}
    >
      <img
        src={url}
        alt={m.photo_import_page({ number })}
        className={zoomed ? "w-[300%] max-w-none" : "w-full"}
      />
    </button>
  )
}

type Reading = ReturnType<typeof draftOfRead> & { photos: string[] }

function ImportPage() {
  const { configured, appliances, ingredients } = Route.useLoaderData()
  const { defaultServings } = authedRoute.useLoaderData()
  const decimalSeparator = useFormatter().number(0.5).includes(",") ? "," : "."
  const router = useRouter()
  const create = useServerFn(createRecipeFn)
  const [pages, setPages] = useState<Page[]>([])
  const [reading, setReading] = useState<Reading | null>(null)

  // Frees the photos, which the browser would otherwise keep in memory.
  const urls = useRef<string[]>([])
  urls.current = [...pages.map(({ url }) => url), ...(reading?.photos ?? [])]
  useEffect(
    () => () => {
      for (const url of urls.current) URL.revokeObjectURL(url)
    },
    []
  )

  function handleRead(recipe: ReadRecipe, sent: Blob[]) {
    setReading({
      ...draftOfRead(recipe, defaultServings, decimalSeparator),
      photos: sent.map((photo) => URL.createObjectURL(photo)),
    })
    window.scrollTo(0, 0)
  }

  function startAgain() {
    if (!reading || !window.confirm(m.photo_import_again_confirm())) return
    for (const url of reading.photos) URL.revokeObjectURL(url)
    setReading(null)
  }

  return (
    <EditPage
      wide={reading !== null}
      title={reading ? m.photo_import_check_title() : m.photo_import_title()}
      back={
        <Link to="/recipes/new" className={backLinkClass}>
          <BackLabel>{m.recipe_edit_new_title()}</BackLabel>
        </Link>
      }
    >
      {reading ? (
        <div className="flex flex-1 flex-col gap-6 lg:grid lg:grid-cols-2 lg:items-start lg:gap-8">
          <div className="flex min-w-0 flex-col gap-4 lg:sticky lg:top-5 lg:max-h-[calc(100svh-2.5rem)] lg:overflow-y-auto">
            <section
              aria-labelledby="check-title"
              className="flex flex-col gap-2 rounded-2xl bg-warning-soft px-4 py-3 text-sm text-warning-ink"
            >
              <h2 id="check-title" className="font-semibold">
                {m.photo_import_to_check_title()}
              </h2>
              <p>{m.photo_import_to_check_description()}</p>
              {reading.toCheck.length > 0 && (
                <ul className="list-disc pl-5 wrap-anywhere">
                  {reading.toCheck.map((item, index) => (
                    // biome-ignore lint/suspicious/noArrayIndexKey: the list never changes, and two items can be the same.
                    <li key={index}>{item}</li>
                  ))}
                </ul>
              )}
            </section>
            <ul className="-mx-5 flex snap-x gap-3 overflow-x-auto px-5 lg:mx-0 lg:flex-col lg:px-0">
              {reading.photos.map((url, index) => (
                <li
                  key={url}
                  className="w-[88%] shrink-0 snap-center only:w-full lg:w-full"
                >
                  <PagePhoto url={url} number={index + 1} />
                </li>
              ))}
            </ul>
            <Button
              type="button"
              variant="ghost"
              className="-ml-3 h-11 w-fit px-3 text-primary"
              onClick={startAgain}
            >
              {m.photo_import_again()}
            </Button>
          </div>
          <RecipeForm
            unsaved
            initial={reading.draft}
            appliances={appliances}
            ingredients={ingredients}
            save={(recipe) => create({ data: recipe })}
            onSaved={async (id) => {
              // Pages seen earlier would show the recipes as they were.
              router.clearCache()
              await router.navigate({
                to: "/recipes/$recipeId",
                params: { recipeId: id },
                replace: true,
                ignoreBlocker: true,
              })
            }}
          />
        </div>
      ) : configured ? (
        <RecipePhotoImport
          pages={pages}
          setPages={setPages}
          openPdf={openPdf}
          prepare={preparePage}
          read={readPages}
          onRead={handleRead}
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
