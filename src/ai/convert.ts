import { plainText } from "@/lib/plain-text"
import { parseQuantity } from "@/recipes/draft"
import type { Unit } from "@/recipes/units"
import type { CopiedRecipe } from "./tasks"

type ReadIngredient = {
  name: string
  quantity: number | null
  unit: Unit | null
  /** A measure that Abondance has no unit for, such as "sachet". */
  otherUnit: string | null
}

type CopiedStep = CopiedRecipe["steps"][number]
type Task = CopiedStep["tasks"][number]

/** A recipe read on photos, in the app's own quantities and units. */
export type ReadRecipe = Omit<
  CopiedRecipe,
  "handwriting" | "ingredients" | "steps"
> & {
  ingredients: ReadIngredient[]
  /** The duration is in seconds, as in the app. */
  steps: Task[]
}

// Without accents, spaces, dots or plural: "c. à soupe" is "casoupe".
const unitWords: Record<string, Unit | undefined> = {
  piece: "piece",
  pce: "piece",
  pc: "piece",
  g: "g",
  gr: "g",
  gramme: "g",
  gram: "g",
  kg: "kg",
  kilo: "kg",
  kilogramme: "kg",
  kilogram: "kg",
  ml: "ml",
  millilitre: "ml",
  milliliter: "ml",
  cl: "cl",
  centilitre: "cl",
  centiliter: "cl",
  l: "l",
  litre: "l",
  liter: "l",
  cc: "tsp",
  cac: "tsp",
  cuillereacafe: "tsp",
  cuilleracafe: "tsp",
  cuillacafe: "tsp",
  cacafe: "tsp",
  tsp: "tsp",
  teaspoon: "tsp",
  cs: "tbsp",
  cas: "tbsp",
  cuillereasoupe: "tbsp",
  cuillerasoupe: "tbsp",
  cuillasoupe: "tbsp",
  casoupe: "tbsp",
  tbsp: "tbsp",
  tablespoon: "tbsp",
  pincee: "pinch",
  pinch: "pinch",
}

const unitKey = (word: string) =>
  plainText(word)
    .split(/[^a-z]+/)
    // "sachet(s)" and "pièces", but not "cs".
    .map((part) => (part.length > 3 ? part.replace(/s$/, "") : part))
    .join("")

/** What is left of "200 g de farine" once the quantity is gone. */
const linkingWord = /^(?:de la |de l['’]|du |des |de |d['’])/i

/** "sachet de levure", with "sachet" as the unit, is "levure". */
function withoutMeasure(name: string, unit: string | null): string {
  const measure = unit?.replace(/\(s\)/gi, "").trim().toLowerCase()
  const rest =
    measure && name.toLowerCase().startsWith(`${measure} `)
      ? name.slice(measure.length).trim()
      : name
  // "sachet cuisson" names something else.
  return rest === name || linkingWord.test(rest)
    ? rest.replace(linkingWord, "")
    : name
}

/** "noix 60 g", on the line of "noix", is "60 g". */
const withoutName = (note: string, name: string) =>
  note.toLowerCase().startsWith(`${name.toLowerCase()} `)
    ? note.slice(name.length)
    : note

type Amount = Omit<ReadIngredient, "name">

/**
 * Reads "500 g", "2½ cs" or "1 sachet(s)". Returns null when the number is not
 * a single one, such as "2-3".
 */
function readAmount(text: string): Amount | null {
  const [, number = "", word = ""] =
    /^([\d\s.,/⁄¼½¾⅓⅔⅛]*)(.*)$/su.exec(text.trim()) ?? []
  const quantity = parseQuantity(number)
  const measure = word.replace(/\(s\)/gi, "").trim()
  const key = unitKey(measure)
  if (quantity === null) {
    // "A pinch of salt" needs no number.
    return !number.trim() && unitWords[key] === "pinch"
      ? { quantity, unit: "pinch", otherUnit: null }
      : null
  }
  // Another number: a range, or something else to look at.
  if (/\d/.test(measure)) return null
  if (key === "dl") {
    // Three decimals, like any other quantity.
    const centilitres = Math.round(quantity * 10_000) / 1000
    return { quantity: centilitres, unit: "cl", otherUnit: null }
  }
  const unit = (Object.hasOwn(unitWords, key) && unitWords[key]) || null
  return { quantity, unit, otherUnit: unit ? null : measure || null }
}

/** Some models write the word "null" instead of leaving a setting out. */
const setting = (text: string | null) =>
  text && text.trim().toLowerCase() !== "null" ? text : null

/** The words and numbers, whatever the punctuation: "½" is "1/2". */
const wordsOf = (text: string) =>
  (
    text
      .normalize("NFKC")
      .toLowerCase()
      .match(/[\p{L}\p{N}]+/gu) ?? []
  ).join(" ")

/**
 * The separate tasks of a step, or the whole step when the model changed
 * something while dividing it: a forgotten sentence could spoil the dish.
 */
function divide({ text, tasks }: CopiedStep): Task[] {
  const divided = tasks.filter((task) => wordsOf(task.text))
  if (wordsOf(divided.map((task) => task.text).join(" ")) === wordsOf(text)) {
    return divided
  }
  const [only, ...others] = divided
  // With several tasks, nobody knows which settings are those of the step.
  const settings =
    only && others.length === 0
      ? only
      : {
          appliance: null,
          temperature: null,
          speed: null,
          duration: null,
          program: null,
        }
  return [{ ...settings, text }]
}

/**
 * Converts what was copied. What cannot be converted is left out and listed
 * as unreadable, for the user to check: never guessed.
 */
export function convertRecipe({
  handwriting: _,
  ...copied
}: CopiedRecipe): ReadRecipe {
  const unreadable = [...copied.unreadable]
  const ingredients = copied.ingredients.map(
    ({ name, quantity, unit, handwritten }): ReadIngredient => {
      const printed = [quantity, unit].filter(Boolean).join(" ")
      const cleanName = withoutMeasure(name.trim(), unit)
      let amount = readAmount(printed)
      if (!amount && /\d|[¼½¾⅓⅔⅛]/.test(printed)) {
        unreadable.push(`${cleanName} (${printed})`)
      }
      const note = handwritten?.trim()
      if (note) {
        const corrected = readAmount(withoutName(note, cleanName))
        if (!corrected) unreadable.push(`${cleanName} (${note})`)
        // A number alone keeps the printed unit.
        else if (corrected.unit || corrected.otherUnit) amount = corrected
        else if (amount) amount = { ...amount, quantity: corrected.quantity }
        else amount = corrected
      }
      return {
        name: cleanName,
        ...(amount ?? { quantity: null, unit: null, otherUnit: null }),
      }
    }
  )
  const steps = copied.steps.flatMap((step, index) => {
    // The app numbers the steps itself.
    const number = new RegExp(`^\\s*${index + 1}\\s*[.)]\\s+`)
    const unnumbered = (text: string) => text.replace(number, "").trim()
    const [first, ...others] = step.tasks
    return divide({
      text: unnumbered(step.text),
      tasks: first
        ? [{ ...first, text: unnumbered(first.text) }, ...others]
        : [],
    }).map(({ duration, ...task }) => ({
      ...task,
      appliance: setting(task.appliance),
      speed: setting(task.speed),
      program: setting(task.program),
      text: task.text.trim(),
      duration: duration === null ? null : Math.round(duration * 60) || null,
    }))
  })
  return { ...copied, ingredients, steps, unreadable }
}
