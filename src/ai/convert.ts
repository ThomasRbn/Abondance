import { plainText } from "@/lib/plain-text"
import { parseQuantity } from "@/recipes/draft"
import type { Unit } from "@/recipes/units"
import type { CopiedRecipe } from "./tasks"

export type ReadIngredient = {
  name: string
  quantity: number | null
  unit: Unit | null
  /** A measure that Abondance has no unit for, such as "sachet". */
  otherUnit: string | null
}

type CopiedStep = CopiedRecipe["steps"][number]
type Task = CopiedStep["tasks"][number]
type ReadStep = Omit<Task, "about">

/** A recipe read on photos, in the app's own quantities and units. */
export type ReadRecipe = Omit<
  CopiedRecipe,
  "handwriting" | "ingredients" | "steps"
> & {
  ingredients: ReadIngredient[]
  /** The duration is in seconds, as in the app. */
  steps: ReadStep[]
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
export const linkingWord = /^(?:de la |de l['’]|du |des |de |d['’])/i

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
export function readAmount(text: string): Amount | null {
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

/** The words and numbers, and where they are: "½" counts as "1/2". */
const wordsOf = (text: string) =>
  [...text.matchAll(/[\p{L}\p{N}]+/gu)].flatMap(({ 0: found, index }) =>
    (
      found
        .normalize("NFKC")
        .toLowerCase()
        .match(/[\p{L}\p{N}]+/gu) ?? []
    ).map((word) => ({ word, index }))
  )

/**
 * Cuts the text of a step where each of its tasks starts. The text itself is
 * never taken from the tasks: models forget or change words while dividing. A
 * task that is not found, in order and at the start of a sentence, stays with
 * the one before.
 */
function divide({ text, tasks }: CopiedStep): Task[] {
  const words = wordsOf(text)
  const found: { task: Task; start: number }[] = []
  let from = 0
  for (const task of tasks) {
    const copied = wordsOf(task.text).map(({ word }) => word)
    const first = copied.slice(0, 4)
    const at = words.findIndex(
      ({ index }, position) =>
        position >= from &&
        first.length > 0 &&
        first.every(
          (word, offset) => words[position + offset]?.word === word
        ) &&
        /(?:^|[.!?…:;)»"]\s*|\n\s*)[^\p{L}\p{N}]*$/u.test(text.slice(0, index))
    )
    const start = words[at]
    if (!start) continue
    found.push({ task, start: start.index })
    // Past most of this task, in case the next one starts like a part of it.
    from = at + Math.max(1, Math.floor(copied.length * 0.8))
  }
  const [only] = tasks
  if (only && tasks.length === 1) return [{ ...only, text }]
  if (found.length > 1) {
    return found.map(({ task, start }, index) => ({
      ...task,
      text: text.slice(index === 0 ? 0 : start, found[index + 1]?.start),
    }))
  }
  // Nobody knows which of the settings are those of the whole step.
  const none = {
    about: null,
    appliance: null,
    temperature: null,
    speed: null,
    duration: null,
    program: null,
  }
  return [{ ...none, text }]
}

/** "Garlic and mushrooms" is about two foods. */
const foodsOf = ({ about }: Task) =>
  plainText(about ?? "")
    .split(/,|\+|&|\s(?:et|and)\s/)
    .map((food) => food.trim())
    .filter(Boolean)

/**
 * Puts together the tasks that follow each other and share a food, even from
 * two steps of the page. The order never changes. The settings are those of
 * the longest cooking.
 */
function gather(tasks: Task[]): Task[] {
  const gathered: Task[] = []
  for (const task of tasks) {
    const last = gathered.at(-1)
    const foods = foodsOf(task)
    if (!last || !foodsOf(last).some((food) => foods.includes(food))) {
      gathered.push(task)
      continue
    }
    const hasSettings =
      last.appliance ||
      last.temperature ||
      last.duration ||
      last.speed ||
      last.program
    const longest =
      (task.duration ?? 0) > (last.duration ?? 0) || !hasSettings ? task : last
    gathered[gathered.length - 1] = {
      ...longest,
      about: task.about,
      text: `${last.text} ${task.text}`,
    }
  }
  return gathered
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
  const tasks = copied.steps.flatMap((step, index) => {
    // The app numbers the steps itself.
    const number = new RegExp(`^\\s*${index + 1}\\s*[.)]\\s+`)
    const unnumbered = (text: string) => text.replace(number, "").trim()
    const [first, ...others] = step.tasks
    return divide({
      text: unnumbered(step.text),
      tasks: first
        ? [{ ...first, text: unnumbered(first.text) }, ...others]
        : [],
    }).map(
      (task): Task => ({
        ...task,
        text: task.text.trim(),
        appliance: setting(task.appliance),
        speed: setting(task.speed),
        program: setting(task.program),
      })
    )
  })
  const steps = gather(tasks).map(
    ({ about: _, duration, ...task }): ReadStep => ({
      ...task,
      duration: duration === null ? null : Math.round(duration * 60) || null,
    })
  )
  return { ...copied, ingredients, steps, unreadable }
}
