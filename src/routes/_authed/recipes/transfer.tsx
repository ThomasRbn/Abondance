import { createFileRoute, Link, useRouter } from "@tanstack/react-router"
import { useServerFn } from "@tanstack/react-start"
import { BackLabel, backLinkClass, EditPage } from "@/components/edit-page"
import { RecipeExport } from "@/components/recipe-export"
import { RecipeImport } from "@/components/recipe-import"
import { sendRecipePhoto } from "@/components/recipe-photo"
import { m } from "@/paraglide/messages"
import {
  getRecipes,
  importRecipeFn,
  removeRecipePhotoFn,
} from "@/recipes/recipes.functions"

export const Route = createFileRoute("/_authed/recipes/transfer")({
  loader: () => getRecipes(),
  head: () => ({ meta: [{ title: `${m.transfer_title()} · Abondance` }] }),
  component: TransferPage,
})

function TransferPage() {
  const router = useRouter()
  // Recipes to review stay out: nobody has checked them yet.
  const recipes = Route.useLoaderData().filter(
    ({ status }) => status === "approved"
  )
  const save = useServerFn(importRecipeFn)
  const removePhoto = useServerFn(removeRecipePhotoFn)
  return (
    <EditPage
      title={m.transfer_title()}
      back={
        <Link to="/settings" className={backLinkClass}>
          <BackLabel>{m.settings_title()}</BackLabel>
        </Link>
      }
    >
      <section
        aria-labelledby="export-title"
        className="flex flex-col gap-3 pb-4"
      >
        <h2 id="export-title" className="text-lg font-semibold">
          {m.transfer_export_title()}
        </h2>
        <p className="text-sm text-muted-foreground">
          {m.transfer_export_description()}
        </p>
        <RecipeExport recipes={recipes} />
      </section>
      <section
        aria-labelledby="import-title"
        className="flex flex-col gap-3 pb-12"
      >
        <h2 id="import-title" className="text-lg font-semibold">
          {m.transfer_import_title()}
        </h2>
        <p className="text-sm text-muted-foreground">
          {m.transfer_import_description()}
        </p>
        <RecipeImport
          existing={recipes}
          actions={{
            save: (request) => save({ data: request }),
            sendPhoto: sendRecipePhoto,
            removePhoto: (id) => removePhoto({ data: { id } }),
          }}
          onImported={async () => {
            router.clearCache()
            await router.invalidate()
          }}
        />
      </section>
    </EditPage>
  )
}
