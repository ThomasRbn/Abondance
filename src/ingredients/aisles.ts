// Imported by the database schema: keep it free of path aliases.

/** Aisles, in the order people usually walk through a store. */
export const aisles = [
  "produce",
  "bakery",
  "meat",
  "fish",
  "dairy",
  "savory",
  "spices",
  "sweet",
  "drinks",
  "frozen",
  "household",
  "other",
] as const

export type Aisle = (typeof aisles)[number]
