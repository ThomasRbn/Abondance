// Imported by the database schema: keep it free of path aliases.

/**
 * Units a quantity can have. No unit means counting, like pieces, but reads
 * better for some ingredients: "3 eggs".
 */
export const units = [
  "piece",
  "g",
  "kg",
  "ml",
  "cl",
  "l",
  "tsp",
  "tbsp",
  "pinch",
] as const

export type Unit = (typeof units)[number]
