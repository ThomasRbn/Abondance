import { HeartIcon } from "@phosphor-icons/react"
import { useState } from "react"
import { Button } from "@/components/ui/button"
import { m } from "@/paraglide/messages"

/** Marks a recipe as a favorite of the household, or not. */
export function FavoriteButton({
  favorite,
  save,
  onFailed,
}: {
  favorite: boolean
  /** Throws when it was not saved. */
  save: (favorite: boolean) => Promise<void>
  onFailed: (failed: boolean) => void
}) {
  // Shown at once, then confirmed or taken back.
  const [chosen, setChosen] = useState<boolean | null>(null)
  const shown = chosen ?? favorite

  async function handleClick() {
    setChosen(!shown)
    onFailed(false)
    try {
      await save(!shown)
    } catch {
      onFailed(true)
    } finally {
      setChosen(null)
    }
  }

  return (
    <Button
      variant="outline"
      className="size-11 [&_svg]:size-5"
      aria-label={m.recipe_favorite()}
      aria-pressed={shown}
      disabled={chosen !== null}
      focusableWhenDisabled
      onClick={() => void handleClick()}
    >
      <HeartIcon
        aria-hidden="true"
        weight={shown ? "fill" : "regular"}
        className={shown ? "text-primary" : undefined}
      />
    </Button>
  )
}
