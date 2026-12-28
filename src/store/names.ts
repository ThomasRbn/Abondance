/** What can matter when several products would do. */
export const priorities = ["price", "brand", "organic"] as const

export type Priority = (typeof priorities)[number]
