import { useRef, useState } from "react"
import { ServingsStepper } from "@/components/servings-stepper"
import { Button } from "@/components/ui/button"
import type { Formatter } from "@/lib/regional"
import { m } from "@/paraglide/messages"
import { formatQuantity, formatServings } from "@/recipes/format"
import type { Recipe } from "@/recipes/recipes.schema"
import { scaleAmount } from "@/recipes/scale"

/** A recipe's ingredients, for as many people as needed. Nothing is saved. */
export function RecipeIngredients({
  recipe,
  format,
}: {
  recipe: Pick<Recipe, "servings" | "ingredients">
  format: Formatter
}) {
  const [servings, setServings] = useState(recipe.servings)
  return (
    <Ingredients
      recipe={recipe}
      format={format}
      servings={servings}
      setServings={setServings}
    />
  )
}

/** The same, for a screen that needs to know how many people it is for. */
export function Ingredients({
  recipe,
  format,
  servings,
  setServings,
  titleRef,
}: {
  recipe: Pick<Recipe, "servings" | "ingredients">
  format: Formatter
  servings: number
  setServings: React.Dispatch<React.SetStateAction<number>>
  titleRef?: React.Ref<HTMLHeadingElement>
}) {
  const count = useRef<HTMLParagraphElement>(null)

  return (
    <section
      aria-labelledby="ingredients-title"
      className="flex min-w-0 flex-col gap-3"
    >
      <h2
        ref={titleRef}
        tabIndex={titleRef ? -1 : undefined}
        id="ingredients-title"
        className="text-lg font-semibold outline-none"
      >
        {m.recipe_ingredients_title()}
      </h2>
      {recipe.ingredients.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {m.recipe_ingredients_empty()}
        </p>
      ) : (
        <>
          <ServingsStepper
            servings={servings}
            onChange={setServings}
            countRef={count}
          />
          <ul className="divide-y divide-border-soft rounded-2xl border border-border-soft bg-card px-4">
            {recipe.ingredients.map((item, index) => (
              <li
                // biome-ignore lint/suspicious/noArrayIndexKey: the list never changes in place
                key={index}
                className="flex justify-between gap-4 py-3 text-[15px]"
              >
                <span className="min-w-0 wrap-anywhere">{item.name}</span>
                <span className="shrink-0 font-semibold">
                  {formatQuantity(
                    scaleAmount(item, recipe.servings, servings),
                    format
                  )}
                </span>
              </li>
            ))}
          </ul>
          {servings !== recipe.servings && (
            <div className="flex flex-col items-start gap-1">
              <p className="text-sm text-muted-foreground">
                {m.recipe_scale_note()}
              </p>
              <Button
                variant="link"
                className="h-11 px-0"
                onClick={() => {
                  setServings(recipe.servings)
                  // This button disappears: keep the keyboard's place.
                  count.current?.focus()
                }}
              >
                {m.recipe_scale_reset({
                  servings: formatServings(recipe.servings),
                })}
              </Button>
            </div>
          )}
        </>
      )}
    </section>
  )
}
