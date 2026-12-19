// Imported by the database schema: keep it free of path aliases.

/** What a photo shows: a page a recipe was imported from, or a dish. */
export const photoKinds = ["source", "dish"] as const

export type PhotoKind = (typeof photoKinds)[number]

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
