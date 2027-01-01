import { cn } from "cn"
import { m } from "@/paraglide/messages"

/** What to set on the appliance. */
export function StepSettings({
  settings,
  large = false,
}: {
  settings: string[]
  /** To read from the other side of the kitchen. */
  large?: boolean
}) {
  if (settings.length === 0) return null
  return (
    <ul
      aria-label={m.recipe_step_settings()}
      className="flex flex-wrap gap-1.5"
    >
      {settings.map((setting, index) => (
        <li
          // biome-ignore lint/suspicious/noArrayIndexKey: the list never changes in place
          key={index}
          className={cn(
            "rounded-full bg-info-soft px-3 py-1 text-[13px] font-semibold wrap-anywhere text-info-ink",
            large && "px-4 py-2 text-lg"
          )}
        >
          {setting}
        </li>
      ))}
    </ul>
  )
}
