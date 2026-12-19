import { m } from "@/paraglide/messages"
import type { Aisle } from "./aisles"

const labels: Record<Aisle, () => string> = {
  produce: m.aisle_produce,
  bakery: m.aisle_bakery,
  meat: m.aisle_meat,
  fish: m.aisle_fish,
  dairy: m.aisle_dairy,
  savory: m.aisle_savory,
  spices: m.aisle_spices,
  sweet: m.aisle_sweet,
  drinks: m.aisle_drinks,
  frozen: m.aisle_frozen,
  household: m.aisle_household,
  other: m.aisle_other,
}

export const aisleLabel = (aisle: Aisle): string => labels[aisle]()

/** Text to search in or for: without accents, capitals or ligatures. */
const plain = (text: string) =>
  text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replaceAll("œ", "oe")
    .replaceAll("’", "'")

/** Whether one of an ingredient's names contains what was typed. */
export function matches(
  { name, synonyms }: { name: string; synonyms: string[] },
  search: string
): boolean {
  const text = plain(search.trim())
  return [name, ...synonyms].some((item) => plain(item).includes(text))
}
