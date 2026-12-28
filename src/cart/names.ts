// Imported by the database schema: keep it free of path aliases.

/** Who fills the cart: Abondance, or an AI agent that someone runs. */
export const cartModes = ["automatic", "universal"] as const

export const lineStatuses = [
  "added",
  /** Another product than what was asked for, but close. */
  "substituted",
  "missing",
  /** Nothing was added: someone has to choose. */
  "to_decide",
] as const

export type LineStatus = (typeof lineStatuses)[number]

/** Whether something is in the cart for this line. */
export const isBought = (status: LineStatus | null) =>
  status === "added" || status === "substituted"
