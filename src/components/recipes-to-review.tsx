import { CaretRightIcon } from "@phosphor-icons/react"
import { Link } from "@tanstack/react-router"
import { m } from "@/paraglide/messages"
import type { RecipeSummary } from "@/recipes/recipes.schema"

/** Recipes read by an AI that nobody has approved yet. */
export function RecipesToReview({
  recipes,
}: {
  recipes: Pick<RecipeSummary, "id" | "title">[]
}) {
  return (
    <section
      aria-labelledby="to-review-title"
      className="flex flex-col rounded-2xl bg-warning-soft px-4 pt-3 pb-1 text-warning-ink"
    >
      <h2 id="to-review-title" className="font-semibold">
        {m.review_list_title()}
      </h2>
      <ul>
        {recipes.map(({ id, title }) => (
          <li key={id} className="border-warning-ink/15 not-first:border-t">
            <Link
              to="/recipes/$recipeId/review"
              params={{ recipeId: id }}
              className="flex min-h-11 items-center gap-3 rounded-lg py-2 text-[15px] font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/30"
            >
              <span className="min-w-0 flex-1 wrap-anywhere">{title}</span>
              <CaretRightIcon aria-hidden="true" className="size-5 shrink-0" />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}
