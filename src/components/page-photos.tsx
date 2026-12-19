import { cn } from "cn"
import { useState } from "react"
import { m } from "@/paraglide/messages"

/** A photo to compare with. A tap enlarges it: fractions are tiny. */
function PagePhoto({ id, number }: { id: string; number: number }) {
  const [zoomed, setZoomed] = useState(false)
  return (
    <button
      type="button"
      aria-pressed={zoomed}
      aria-label={m.photo_import_zoom({ number })}
      className={cn(
        "block w-full overflow-auto rounded-2xl bg-secondary outline-none focus-visible:ring-3 focus-visible:ring-ring/30",
        zoomed ? "max-h-[70svh] cursor-zoom-out" : "cursor-zoom-in"
      )}
      onClick={() => setZoomed(!zoomed)}
    >
      <img
        src={`/api/photos/${id}/large`}
        alt={m.photo_import_page({ number })}
        loading="lazy"
        className={zoomed ? "w-[300%] max-w-none" : "w-full"}
      />
    </button>
  )
}

/** The pages a recipe was read on: side by side, or stacked when there is room. */
export function PagePhotos({
  ids,
  stacked = false,
}: {
  ids: string[]
  stacked?: boolean
}) {
  return (
    <ul
      className={cn(
        "-mx-5 flex snap-x gap-3 overflow-x-auto px-5",
        stacked && "lg:mx-0 lg:flex-col lg:px-0"
      )}
    >
      {ids.map((id, index) => (
        <li
          key={id}
          className={cn(
            "w-[88%] shrink-0 snap-center only:w-full",
            stacked ? "lg:w-full" : "sm:w-[45%] sm:only:w-[60%]"
          )}
        >
          <PagePhoto id={id} number={index + 1} />
        </li>
      ))}
    </ul>
  )
}
