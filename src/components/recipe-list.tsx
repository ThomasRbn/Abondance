import { Link } from "@tanstack/react-router"
import { useMemo, useRef, useState } from "react"
import { RecipeTile } from "@/components/recipe-tile"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select"
import { m } from "@/paraglide/messages"
import { getLocale } from "@/paraglide/runtime"
import { formatDuration, formatServings } from "@/recipes/format"
import type { RecipeSummary } from "@/recipes/recipes.schema"
import {
  applianceOptions,
  type FilterOption,
  isFiltering,
  matchesFilters,
  maxDurations,
  noFilters,
  type RecipeFilters,
  sourceOptions,
} from "@/recipes/search"

/**
 * Kept while the page is open, to find the same list again after looking at a
 * recipe. Only written in the browser: the server never shares it.
 */
let lastFilters = noFilters

export function RecipeList({ recipes }: { recipes: RecipeSummary[] }) {
  const [chosen, setChosen] = useState(lastFilters)
  const searchField = useRef<HTMLInputElement>(null)
  const language = getLocale()
  const appliances = useMemo(
    () => applianceOptions(recipes, language),
    [recipes, language]
  )
  const sources = useMemo(
    () => sourceOptions(recipes, language),
    [recipes, language]
  )

  // A choice disappears with the last recipe that had it.
  const known = (value: string | null, options: FilterOption[]) =>
    options.some((option) => option.value === value) ? value : null
  const filters: RecipeFilters = {
    ...chosen,
    appliance: known(chosen.appliance, appliances),
    source: known(chosen.source, sources),
  }
  const found = recipes.filter((recipe) => matchesFilters(recipe, filters))
  const filtering = isFiltering(filters)

  function change(changes: Partial<RecipeFilters>) {
    lastFilters = { ...filters, ...changes }
    setChosen(lastFilters)
  }

  return (
    <>
      <search className="flex flex-col gap-2">
        <Input
          ref={searchField}
          type="search"
          aria-label={m.recipes_search()}
          placeholder={m.recipes_search()}
          value={filters.search}
          autoComplete="off"
          onChange={(event) => change({ search: event.target.value })}
        />
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          <Filter
            label={m.recipes_filter_duration()}
            value={filters.maxDuration?.toString() ?? null}
            options={maxDurations.map((minutes) => ({
              value: String(minutes),
              label: m.recipes_filter_duration_max({
                duration: formatDuration(minutes * 60),
              }),
            }))}
            onChange={(value) =>
              change({ maxDuration: value === null ? null : Number(value) })
            }
          />
          <Filter
            label={m.recipes_filter_appliance()}
            value={filters.appliance}
            options={appliances}
            onChange={(appliance) => change({ appliance })}
          />
          <Filter
            label={m.recipes_filter_source()}
            value={filters.source}
            options={sources}
            onChange={(source) => change({ source })}
          />
        </div>
        <div className="flex items-center justify-between gap-3">
          <p aria-live="polite" className="text-sm text-muted-foreground">
            {filtering && countLabel(found.length)}
          </p>
          {filtering && (
            <Button
              variant="link"
              className="h-11 px-0"
              onClick={() => {
                change(noFilters)
                // This button disappears: keep the keyboard's place.
                searchField.current?.focus()
              }}
            >
              {m.recipes_filter_clear()}
            </Button>
          )}
        </div>
      </search>

      <ul className="grid gap-2 sm:grid-cols-[repeat(auto-fill,minmax(190px,1fr))] sm:gap-4">
        {found.map((recipe) => (
          <li key={recipe.id}>
            <RecipeCard recipe={recipe} />
          </li>
        ))}
      </ul>
    </>
  )
}

function countLabel(count: number): string {
  if (count === 0) return m.recipes_found_none()
  return count === 1
    ? m.recipes_found_one({ count })
    : m.recipes_found_other({ count })
}

/** One choice, or none. Not shown when there is nothing to choose from. */
function Filter({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  value: string | null
  options: FilterOption[]
  onChange: (value: string | null) => void
}) {
  if (options.length === 0) return null
  return (
    <NativeSelect
      aria-label={label}
      className="w-full min-w-0"
      value={value ?? ""}
      onChange={(event) => onChange(event.target.value || null)}
    >
      <NativeSelectOption value="">{label}</NativeSelectOption>
      {options.map((option) => (
        <NativeSelectOption key={option.value} value={option.value}>
          {option.label}
        </NativeSelectOption>
      ))}
    </NativeSelect>
  )
}

/** A row on a phone, a card with a large tile on wider screens. */
function RecipeCard({ recipe }: { recipe: RecipeSummary }) {
  const details = [
    recipe.duration && formatDuration(recipe.duration * 60),
    formatServings(recipe.servings),
    recipe.appliance,
  ].filter(Boolean)
  return (
    <Link
      to="/recipes/$recipeId"
      params={{ recipeId: recipe.id }}
      className="flex h-full items-center gap-3 overflow-hidden rounded-2xl border border-border-soft bg-card p-2 outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30 sm:flex-col sm:items-stretch sm:p-0"
    >
      <RecipeTile
        id={recipe.id}
        title={recipe.title}
        className="size-16 rounded-xl text-2xl sm:h-28 sm:w-full sm:rounded-none sm:text-4xl"
      />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5 sm:px-3 sm:pb-3">
        <span className="line-clamp-2 text-[15px] font-semibold wrap-anywhere">
          {recipe.title}
        </span>
        <span className="line-clamp-2 text-[13px] wrap-anywhere text-muted-foreground">
          {details.join(" · ")}
        </span>
      </span>
    </Link>
  )
}
