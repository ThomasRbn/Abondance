import { createFileRoute, Link, useRouter } from "@tanstack/react-router"
import { useServerFn } from "@tanstack/react-start"
import { BackLabel, backLinkClass, EditPage } from "@/components/edit-page"
import { RecipeLinkImport } from "@/components/recipe-link-import"
import { m } from "@/paraglide/messages"
import { importLinkFn } from "@/recipes/imports.functions"

export const Route = createFileRoute("/_authed/recipes/link")({
  head: () => ({
    meta: [{ title: `${m.link_import_title()} · Abondance` }],
  }),
  component: LinkPage,
})

function LinkPage() {
  const router = useRouter()
  const read = useServerFn(importLinkFn)
  return (
    <EditPage
      title={m.link_import_title()}
      back={
        <Link to="/recipes/new" className={backLinkClass}>
          <BackLabel>{m.recipe_edit_new_title()}</BackLabel>
        </Link>
      }
    >
      <RecipeLinkImport
        read={(link) => read({ data: { link } })}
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
    </EditPage>
  )
}
