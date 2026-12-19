import { CaretRightIcon, PlusIcon } from "@phosphor-icons/react"
import { createFileRoute, Link, useRouter } from "@tanstack/react-router"
import { useServerFn } from "@tanstack/react-start"
import { cn } from "cn"
import { useId, useRef, useState } from "react"
import { AisleOptions } from "@/components/aisle-options"
import { BackLabel, backLinkClass } from "@/components/edit-page"
import { buttonVariants } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select"
import { aisles } from "@/ingredients/aisles"
import { aisleLabel, matches } from "@/ingredients/format"
import { getIngredients, setAisleFn } from "@/ingredients/ingredients.functions"
import type { IngredientSummary } from "@/ingredients/ingredients.schema"
import { m } from "@/paraglide/messages"

export const Route = createFileRoute("/_authed/ingredients/")({
  loader: () => getIngredients(),
  head: () => ({ meta: [{ title: `${m.ingredients_title()} · Abondance` }] }),
  component: IngredientsPage,
})

function IngredientsPage() {
  const ingredients = Route.useLoaderData()
  const [search, setSearch] = useState("")
  const found = ingredients.filter((item) => matches(item, search))
  // What needs sorting comes first.
  const sections = [null, ...aisles].flatMap((aisle) => {
    const items = found.filter((item) => item.aisle === aisle)
    return items.length > 0 ? [{ aisle, items }] : []
  })

  return (
    <main className="mx-auto flex min-h-svh max-w-xl flex-col gap-6 px-5 pt-5">
      <div className="flex flex-col gap-3">
        <Link to="/settings" className={backLinkClass}>
          <BackLabel>{m.settings_title()}</BackLabel>
        </Link>
        <h1 className="text-[32px] leading-tight font-bold tracking-[-0.02em]">
          {m.ingredients_title()}
        </h1>
      </div>

      {ingredients.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 text-center">
          <h2 className="text-lg font-semibold">
            {m.ingredients_empty_title()}
          </h2>
          <p className="max-w-xs text-sm text-muted-foreground">
            {m.ingredients_empty_description()}
          </p>
        </div>
      ) : (
        <>
          <div>
            <Input
              type="search"
              aria-label={m.ingredients_search()}
              placeholder={m.ingredients_search()}
              value={search}
              autoComplete="off"
              onChange={(event) => setSearch(event.target.value)}
            />
            <div
              aria-live="polite"
              className="text-sm text-muted-foreground not-empty:pt-3"
            >
              {found.length === 0 && m.ingredients_search_empty()}
            </div>
          </div>
          {sections.map(({ aisle, items }) =>
            aisle ? (
              <Section key={aisle} title={aisleLabel(aisle)}>
                {items.map((item) => (
                  <li key={item.id}>
                    <IngredientLink ingredient={item} />
                  </li>
                ))}
              </Section>
            ) : (
              <Unfiled key="unfiled" ingredients={items} />
            )
          )}
        </>
      )}

      <div className="sticky bottom-0 -mx-5 mt-auto bg-background px-5 pt-3 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
        <Link
          to="/ingredients/new"
          className={cn(
            buttonVariants(),
            "h-13 w-full text-base font-semibold"
          )}
        >
          <PlusIcon aria-hidden="true" className="size-5" />
          {m.ingredients_add()}
        </Link>
      </div>
    </main>
  )
}

function Section({
  title,
  children,
}: {
  title: string
  children: React.ReactNode
}) {
  const id = useId()
  return (
    <section aria-labelledby={id} className="flex flex-col gap-2">
      <h2 id={id} className="text-lg font-semibold">
        {title}
      </h2>
      <ul className="divide-y divide-border-soft overflow-hidden rounded-2xl border border-border-soft bg-card">
        {children}
      </ul>
    </section>
  )
}

function IngredientLink({ ingredient }: { ingredient: IngredientSummary }) {
  return (
    <Link
      to="/ingredients/$ingredientId"
      params={{ ingredientId: ingredient.id }}
      className="flex min-h-13 items-center gap-3 px-4 py-2.5 outline-none focus-visible:bg-secondary"
    >
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="text-[15px] font-medium wrap-anywhere">
          {ingredient.name}
        </span>
        {ingredient.synonyms.length > 0 && (
          <span className="line-clamp-2 text-[13px] wrap-anywhere text-muted-foreground">
            {ingredient.synonyms.join(", ")}
          </span>
        )}
      </span>
      <CaretRightIcon
        aria-hidden="true"
        className="size-4 shrink-0 text-muted-foreground"
      />
    </Link>
  )
}

/** New ingredients can be filed right here, without opening each of them. */
function Unfiled({ ingredients }: { ingredients: IngredientSummary[] }) {
  const router = useRouter()
  const file = useServerFn(setAisleFn)
  const list = useRef<HTMLDivElement>(null)
  const [saving, setSaving] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)

  async function handleFile(id: string, index: number, value: string) {
    const aisle = aisles.find((item) => item === value)
    if (!aisle) return
    setSaving(id)
    setFailed(false)
    try {
      await file({ data: { id, aisle } })
      router.clearCache()
      await router.invalidate()
      // The row has moved to its aisle: go on with the one that took its place.
      requestAnimationFrame(() => {
        const left = list.current?.querySelectorAll("select")
        left?.[Math.min(index, left.length - 1)]?.focus()
      })
    } catch {
      setFailed(true)
    } finally {
      setSaving(null)
    }
  }

  return (
    <div ref={list} className="flex flex-col gap-2">
      <Section title={m.ingredients_unfiled()}>
        {ingredients.map((item, index) => (
          <li key={item.id} className="flex items-center gap-2 pr-2">
            <div className="min-w-0 flex-1">
              <IngredientLink ingredient={item} />
            </div>
            <NativeSelect
              aria-label={m.ingredients_file_label({ name: item.name })}
              className="w-28 shrink-0"
              value=""
              disabled={saving !== null}
              onChange={(event) =>
                void handleFile(item.id, index, event.target.value)
              }
            >
              <NativeSelectOption value="">
                {m.ingredients_file_choose()}
              </NativeSelectOption>
              <AisleOptions />
            </NativeSelect>
          </li>
        ))}
      </Section>
      <div aria-live="assertive" className="text-sm text-destructive">
        {failed && m.ingredients_file_failed()}
      </div>
    </div>
  )
}
