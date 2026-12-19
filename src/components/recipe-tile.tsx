import { cn } from "cn"

const tints = [
  "bg-primary-soft text-primary",
  "bg-clay-soft text-clay-ink",
  "bg-info-soft text-info-ink",
  "bg-ochre-soft text-ochre-ink",
]

/** The same recipe always gets the same tint. */
function tintOf(id: string): string | undefined {
  let sum = 0
  for (const char of id) sum += char.charCodeAt(0)
  return tints[sum % tints.length]
}

/** A recipe's photo, or its first letter on a colored tile. */
export function RecipeTile({
  id,
  title,
  photoId,
  className,
}: {
  id: string
  title: string
  photoId: string | null
  className?: string
}) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "relative flex shrink-0 items-center justify-center font-bold uppercase",
        tintOf(id),
        className
      )}
    >
      {[...title][0]}
      {/* Over the letter, which stays if the photo cannot be shown. */}
      {photoId && (
        <img
          src={`/api/photos/${photoId}/small`}
          alt=""
          loading="lazy"
          className="absolute inset-0 size-full object-cover"
        />
      )}
    </span>
  )
}
