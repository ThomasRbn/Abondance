// Imported by the database schema: keep it free of path aliases.

/** What Abondance asks an AI to do. It never asks for a specific model. */
export const aiTasks = ["read_recipe", "choose_product"] as const

export type AiTask = (typeof aiTasks)[number]
