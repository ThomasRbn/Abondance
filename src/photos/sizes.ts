// Imported by the database schema: keep it free of path aliases.

/** What a photo shows: a page a recipe was imported from, or a dish. */
export const photoKinds = ["source", "dish"] as const

export type PhotoKind = (typeof photoKinds)[number]

/** What a phone's camera produces, with room to spare. */
export const maxPhotoBytes = 25 * 1024 * 1024

/** The formats accepted, for file pickers. Phones convert theirs to JPEG. */
export const photoTypes = "image/jpeg,image/png,image/webp,image/avif"

/**
 * Sizes each photo is stored in, by the longest side in pixels: for a tile,
 * for a phone screen, and to zoom in on the small print of a cookbook.
 */
export const photoSizes = { small: 400, medium: 1000, large: 2400 } as const

export type PhotoSize = keyof typeof photoSizes

export const photoSizeNames = [
  "small",
  "medium",
  "large",
] as const satisfies readonly PhotoSize[]

/**
 * A page on another site cannot send this header: the browser would ask for
 * permission first, and gets none.
 */
export const sentHeader = "X-Abondance"
