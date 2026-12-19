import { z } from "zod"
import type { PageError } from "@/links/fetch-page.server"
import { limits } from "./recipes.schema"

export type LinkError = PageError | "NO_RECIPE"
export type LinkResult =
  { ok: true; recipeId: string } | { ok: false; error: LinkError }

/**
 * The link in what was pasted: phones share it with a sentence around it, and
 * people leave out "https://".
 */
export function linkIn(pasted: string): string | null {
  const text = pasted.trim()
  const link =
    /https?:\/\/\S+/i.exec(text)?.[0] ??
    (/^[^\s/:@]+\.[^\s/:@]+(?:\/\S*)?$/.test(text) ? `https://${text}` : null)
  return link && link.length <= limits.source && URL.canParse(link)
    ? link
    : null
}

export const linkSchema = z.object({ link: z.string().max(limits.source) })
