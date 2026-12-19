import { CaretDownIcon, DownloadSimpleIcon } from "@phosphor-icons/react"
import { useState } from "react"
import { Button } from "@/components/ui/button"
import { m } from "@/paraglide/messages"
import type { RecipeSummary } from "@/recipes/recipes.schema"

/** Where a plain form sends the ids of the recipes to download. */
export const exportAction = "/api/recipes/export"

/** Downloads recipes as a file: all of them, or only some. */
export function RecipeExport({
  recipes,
}: {
  recipes: Pick<RecipeSummary, "id" | "title">[]
}) {
  // What is left out, so that everything is chosen at first.
  const [excluded, setExcluded] = useState<ReadonlySet<string>>(new Set())
  const count = recipes.filter(({ id }) => !excluded.has(id)).length

  if (recipes.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        {m.transfer_export_empty()}
      </p>
    )
  }
  return (
    <form method="post" action={exportAction} className="flex flex-col gap-3">
      <details className="group rounded-2xl border border-border-soft bg-card">
        <summary className="flex min-h-13 cursor-pointer items-center justify-between gap-3 px-4 text-[15px] font-medium">
          {m.transfer_export_choose()}
          <CaretDownIcon
            aria-hidden="true"
            className="size-4 shrink-0 text-muted-foreground group-open:rotate-180"
          />
        </summary>
        <label className="flex min-h-11 items-center gap-3 border-t border-border-soft px-4 py-2 text-[15px] font-semibold">
          <input
            type="checkbox"
            className="size-5 shrink-0 accent-primary"
            checked={count === recipes.length}
            ref={(input) => {
              if (input) {
                input.indeterminate = count > 0 && count < recipes.length
              }
            }}
            onChange={() =>
              setExcluded(
                count === recipes.length
                  ? new Set(recipes.map(({ id }) => id))
                  : new Set()
              )
            }
          />
          {m.transfer_export_all()}
        </label>
        <ul className="max-h-96 overflow-y-auto">
          {recipes.map(({ id, title }) => (
            <li key={id} className="border-t border-border-soft">
              <label className="flex min-h-11 items-center gap-3 px-4 py-2 text-[15px]">
                <input
                  type="checkbox"
                  name="id"
                  value={id}
                  className="size-5 shrink-0 accent-primary"
                  checked={!excluded.has(id)}
                  onChange={(event) => {
                    const next = new Set(excluded)
                    if (event.target.checked) next.delete(id)
                    else next.add(id)
                    setExcluded(next)
                  }}
                />
                <span className="min-w-0 wrap-anywhere">{title}</span>
              </label>
            </li>
          ))}
        </ul>
      </details>
      <Button
        type="submit"
        className="h-13 text-base font-semibold"
        disabled={count === 0}
      >
        <DownloadSimpleIcon aria-hidden="true" className="size-5" />
        {count === 1
          ? m.transfer_export_one()
          : m.transfer_export_other({ count })}
      </Button>
    </form>
  )
}
