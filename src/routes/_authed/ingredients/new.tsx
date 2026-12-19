import { createFileRoute, Link, useRouter } from "@tanstack/react-router"
import { useServerFn } from "@tanstack/react-start"
import { BackLabel, backLinkClass, EditPage } from "@/components/edit-page"
import { IngredientForm } from "@/components/ingredient-form"
import { emptyDraft } from "@/ingredients/draft"
import { createIngredientFn } from "@/ingredients/ingredients.functions"
import { m } from "@/paraglide/messages"

export const Route = createFileRoute("/_authed/ingredients/new")({
  head: () => ({
    meta: [{ title: `${m.ingredient_new_title()} · Abondance` }],
  }),
  component: NewIngredientPage,
})

function NewIngredientPage() {
  const router = useRouter()
  const create = useServerFn(createIngredientFn)
  return (
    <EditPage
      title={m.ingredient_new_title()}
      back={
        <Link to="/ingredients" className={backLinkClass}>
          <BackLabel>{m.ingredients_title()}</BackLabel>
        </Link>
      }
    >
      <div className="pb-12">
        <IngredientForm
          initial={emptyDraft}
          save={(ingredient) => create({ data: ingredient })}
          onSaved={async () => {
            router.clearCache()
            await router.navigate({
              to: "/ingredients",
              replace: true,
              ignoreBlocker: true,
            })
          }}
        />
      </div>
    </EditPage>
  )
}
