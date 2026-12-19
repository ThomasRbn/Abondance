import { MinusIcon, PlusIcon } from "@phosphor-icons/react"
import { Button } from "@/components/ui/button"
import { m } from "@/paraglide/messages"
import { formatServings } from "@/recipes/format"
import { limits } from "@/recipes/recipes.schema"

/** How many people to cook for. */
export function ServingsStepper({
  servings,
  onChange,
  countRef,
}: {
  servings: number
  onChange: (change: (servings: number) => number) => void
  countRef?: React.Ref<HTMLParagraphElement>
}) {
  return (
    // biome-ignore lint/a11y/useSemanticElements: not a form
    <div
      role="group"
      aria-label={m.recipe_scale_label()}
      className="flex items-center justify-between gap-2"
    >
      <Button
        variant="outline"
        className="size-11 aria-disabled:opacity-50"
        aria-label={m.recipe_scale_less()}
        disabled={servings <= 1}
        focusableWhenDisabled
        onClick={() => onChange((value) => Math.max(value - 1, 1))}
      >
        <MinusIcon aria-hidden="true" />
      </Button>
      <p
        ref={countRef}
        tabIndex={-1}
        aria-live="polite"
        className="text-[15px] font-semibold outline-none"
      >
        {formatServings(servings)}
      </p>
      <Button
        variant="outline"
        className="size-11 aria-disabled:opacity-50"
        aria-label={m.recipe_scale_more()}
        disabled={servings >= limits.servings}
        focusableWhenDisabled
        onClick={() =>
          onChange((value) => Math.min(value + 1, limits.servings))
        }
      >
        <PlusIcon aria-hidden="true" />
      </Button>
    </div>
  )
}
