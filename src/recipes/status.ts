// Imported by the database schema: keep it free of path aliases.

/** A recipe read by an AI waits for someone to check it. */
export const recipeStatuses = ["to_review", "approved"] as const

export type RecipeStatus = (typeof recipeStatuses)[number]
