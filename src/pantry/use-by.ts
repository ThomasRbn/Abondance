import type { Aisle } from "@/ingredients/aisles"
import { ingredientKey } from "@/ingredients/key"
import { addDays, type Day, today } from "@/meals/week"
import type { Level, Location } from "./names"

/** Until when something can be used, and how it is known. */
export type UseBy =
  /** Read on the package by someone. */
  | { source: "entered"; day: Day }
  /** A rough idea, never to be shown as certain. */
  | { source: "estimated"; day: Day }
  /** It matters, and nobody said it. */
  | { source: "unknown" }

/** How long it keeps after it was put away. */
type Keeps = Partial<Record<Location, number>>

const byKeys = (entries: [names: string[], keeps: Keeps][]) =>
  new Map(
    entries.flatMap(([names, keeps]) =>
      names.map((name) => [ingredientKey(name), keeps] as const)
    )
  )

/**
 * Common fresh products, in cautious numbers of days. Anything absent is never
 * estimated. Keep out of it what can make people ill when it is too old: meat,
 * fish, fresh cheese, raw milk, sprouts, ready-to-eat salads and prepared food.
 */
const fresh: Partial<Record<Aisle, Map<string, Keeps>>> = {
  produce: byKeys([
    [["salade", "laitue", "lettuce"], { fridge: 5 }],
    [["épinards", "spinach"], { fridge: 3 }],
    [["champignons", "mushrooms"], { fridge: 5 }],
    [["fraises", "strawberries"], { fridge: 3, cupboard: 1 }],
    [["framboises", "raspberries"], { fridge: 2, cupboard: 1 }],
    [["bananes", "bananas"], { fridge: 7, cupboard: 5 }],
    [["avocats", "avocados"], { fridge: 5, cupboard: 4 }],
    [["tomates", "tomatoes"], { fridge: 7, cupboard: 5 }],
    [["concombres", "cucumbers"], { fridge: 7, cupboard: 3 }],
    [["courgettes", "zucchini"], { fridge: 7, cupboard: 4 }],
    [["aubergines", "eggplants"], { fridge: 7, cupboard: 4 }],
    [["poivrons", "bell peppers"], { fridge: 7, cupboard: 4 }],
    [["brocoli", "brocolis", "broccoli"], { fridge: 5 }],
    [["haricots verts", "green beans"], { fridge: 5 }],
    [["poireaux", "leeks"], { fridge: 10, cupboard: 4 }],
    [["carottes", "carrots"], { fridge: 14, cupboard: 5 }],
    [["pommes", "apples"], { fridge: 30, cupboard: 10 }],
    [["poires", "pears"], { fridge: 7, cupboard: 4 }],
    [["citrons", "lemons"], { fridge: 21, cupboard: 7 }],
    [["oranges"], { fridge: 21, cupboard: 7 }],
  ]),
  dairy: byKeys([
    [["oeufs", "eggs"], { fridge: 21, cupboard: 14 }],
    [["beurre", "butter"], { fridge: 30 }],
    [["yaourts", "yaourts nature", "yogurts", "plain yogurt"], { fridge: 14 }],
    [["comté", "emmental", "gruyère", "parmesan"], { fridge: 21 }],
  ]),
  bakery: byKeys([
    [["baguettes"], { cupboard: 1 }],
    [["pain", "bread"], { cupboard: 3 }],
  ]),
}

/** Without a date from the package, whether someone has to look at it. */
function needsDate(aisle: Aisle | null, location: Location): boolean {
  switch (aisle) {
    case "meat":
    case "fish":
      return true
    case "dairy":
      return location === "fridge"
    case null:
    case "other":
      // It may well be meat: nobody said what it is.
      return location === "fridge"
    default:
      return false
  }
}

/** Null when its date does not matter, as for what keeps for long. */
export function expiryOf({
  entered,
  aisle,
  names,
  location,
  level,
  addedAt,
}: {
  entered: Day | null
  aisle: Aisle | null
  /** What it is called, here and among the ingredients. */
  names: readonly string[]
  location: Location
  /** Null when it is measured. */
  level: Level | null
  addedAt: Date
}): UseBy | null {
  if (entered) return { source: "entered", day: entered }
  // Once opened, a package does not keep as long, and nobody knows since when.
  const isOpened = level === "opened" || level === "almost_empty"
  const known = aisle && !(aisle === "dairy" && isOpened) && fresh[aisle]
  if (known) {
    for (const name of names) {
      const days = known.get(ingredientKey(name))?.[location]
      if (days !== undefined) {
        return { source: "estimated", day: addDays(today(addedAt), days) }
      }
    }
  }
  return needsDate(aisle, location) ? { source: "unknown" } : null
}

type Dated = { location: Location; useBy: UseBy | null }

/** How many days ahead something is to use soon. */
const soonDays = 3

/**
 * What is to use first, the most urgent first, and what nobody knows the date
 * of. What is frozen waits: its date was for the fridge.
 */
export function whatToUseFirst<T extends Dated>(items: T[], today: Day) {
  const dayOf = ({ useBy }: T) =>
    useBy && useBy.source !== "unknown" ? useBy.day : null
  const last = addDays(today, soonDays)
  const kept = items.filter(({ location }) => location !== "freezer")
  return {
    soon: kept
      .flatMap((item) => {
        const day = dayOf(item)
        return day !== null && day <= last ? [{ item, day }] : []
      })
      .sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0))
      .map(({ item }) => item),
    unknown: kept.filter(({ useBy }) => useBy?.source === "unknown"),
  }
}
