import { decodeHTML } from "entities"
import {
  linkingWord,
  type ReadIngredient,
  type ReadRecipe,
  readAmount,
} from "@/ai/convert"
import { plainText } from "@/lib/plain-text"

type Data = { [key: string]: unknown }

const isData = (value: unknown): value is Data =>
  typeof value === "object" && value !== null && !Array.isArray(value)
const listOf = (value: unknown): unknown[] =>
  Array.isArray(value)
    ? value
    : value === undefined || value === null
      ? []
      : [value]

/**
 * Plain text: sites leave tags and entities in their data, even twice. Every
 * length is limited, so that no page can keep the server busy.
 */
const clean = (value: unknown): string =>
  typeof value === "string" || typeof value === "number"
    ? decodeHTML(decodeHTML(String(value).slice(0, 20_000)))
        .replace(/<br\s{0,9}\/?>|<\/(?:p|li|div)>/gi, "\n")
        .replace(/<[a-z/!][^<>]{0,2000}>/gi, "")
        .replace(/[^\S\n]+/g, " ")
        .replace(/ ?\n\s*/g, "\n")
        .trim()
    : ""

/** A single line of text. */
const line = (value: unknown, max = 1000) =>
  clean(value).replaceAll("\n", " ").slice(0, max).trim()

/** The first recipe in a page's structured data, wherever it is. */
function findRecipe(value: unknown, depth = 0): Data | null {
  if (depth > 6) return null
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = findRecipe(item, depth + 1)
      if (found) return found
    }
    return null
  }
  if (!isData(value)) return null
  const isRecipe = listOf(value["@type"]).some(
    (type) =>
      typeof type === "string" &&
      /^(?:https?:\/\/schema\.org\/)?Recipe$/.test(type)
  )
  if (isRecipe) return value
  return (
    findRecipe(value["@graph"], depth + 1) ??
    findRecipe(value.mainEntity, depth + 1) ??
    findRecipe(value.mainEntityOfPage, depth + 1)
  )
}

function structuredData(html: string): unknown[] {
  const found: unknown[] = []
  const end = /<\/script/gi
  for (const { 0: tag, 1: attributes = "", index } of html.matchAll(
    /<script\b([^<>]{0,2000})>/gi
  )) {
    if (
      !/\btype\s{0,9}=\s{0,9}["']?application\/ld\+json\b/i.test(attributes)
    ) {
      continue
    }
    const start = index + tag.length
    end.lastIndex = start
    const stop = end.exec(html)?.index
    if (stop === undefined) break
    const json = html
      .slice(start, stop)
      .trim()
      .replace(/^(?:<!--|\/\/<!\[CDATA\[|<!\[CDATA\[)/, "")
      .replace(/(?:-->|\/\/\]\]>|\]\]>)$/, "")
      // Line breaks inside a text are a common mistake.
      // biome-ignore lint/suspicious/noControlCharactersInRegex: they are what JSON refuses.
      .replace(/[\u0000-\u001f]+/g, " ")
    try {
      found.push(JSON.parse(json))
    } catch {
      // Another block may be right.
    }
  }
  return found
}

/** "PT1H30M" in minutes. */
function minutesOf(value: unknown): number | null {
  const match =
    /^P(?:(\d+)D)?(?:T(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)S)?)?$/i.exec(
      clean(value)
    )
  if (!match) return null
  const [, days = 0, hours = 0, minutes = 0, seconds = 0] = match.map(Number)
  const part = (number: number) => number || 0
  return (
    Math.round(
      part(days) * 1440 + part(hours) * 60 + part(minutes) + part(seconds) / 60
    ) || null
  )
}

/** "4 personnes", but not "12 crêpes", which says nothing about people. */
function servingsOf(value: unknown): { servings: number | null; text: string } {
  const texts = listOf(value)
    .map((item) => line(isData(item) ? item.value : item, 100))
    .filter(Boolean)
  const people = /pers|portion|serv|people|convive|couvert/i
  const text = texts.find((item) => people.test(item)) ?? texts[0] ?? ""
  const numbers = text.match(/\d+/g) ?? []
  const other = /\p{L}/u.test(text) && !people.test(text)
  return {
    servings: numbers.length === 1 && !other ? Number(numbers[0]) : null,
    text,
  }
}

/** Measures that Abondance has no unit for: someone must convert them. */
const otherMeasures =
  /^(sachets?|paquets?|bo[iî]tes?|pots?|briques?|bouteilles?|verres?|tasses?|cups?|oz|ounces?|lbs?|pounds?|pints?|quarts?|cans?)\.?\s+/i
const number = String.raw`(?:\d+(?:[\s.,/⁄]\d+)*\s*[¼½¾⅓⅔⅛]?|[¼½¾⅓⅔⅛])`
const amountStart = new RegExp(
  String.raw`^(${number}(?:\s*(?:-|–|à|to|ou|or)\s*${number})?)\s*(.*)$`,
  "su"
)

/** Reads a line such as "400 g de champignons" or "2 échalotes". */
function ingredientOf(written: string): {
  ingredient: ReadIngredient
  unreadable: string | null
} {
  const none = { quantity: null, unit: null, otherUnit: null }
  const text = written.replace(/^[-•*–]\s+/, "")
  const match = amountStart.exec(text)
  // "Une pincée de sel" needs no number.
  const [, amount = "", rest = ""] = match ?? [
    "",
    "",
    text.replace(/^(?:une?|an?)\s+(?=pinc)/i, ""),
  ]
  const words = rest.split(" ")
  const nameOf = (name: string) => name.replace(linkingWord, "").trim()
  // "cuillères à soupe rases": the longest measure first.
  for (let length = Math.min(4, words.length - 1); length > 0; length--) {
    const measure = words.slice(0, length).join(" ")
    const found = readAmount(`${amount} ${measure}`)
    const name = nameOf(words.slice(length).join(" "))
    if (found?.unit && name) {
      return { ingredient: { name, ...found }, unreadable: null }
    }
  }
  const several = Number(amount.replace(",", ".")) > 1
  const name = nameOf(rest.replace(/\((s|x)\)/gi, several ? "$1" : ""))
  if (!match || !name) {
    return { ingredient: { name: text, ...none }, unreadable: null }
  }
  const counted = readAmount(amount)
  if (!counted) {
    // "2-3 carottes": nobody chooses in place of the user.
    return {
      ingredient: { name, ...none },
      unreadable: `${name} (${amount.trim()})`,
    }
  }
  const measured = otherMeasures.exec(name)
  return {
    ingredient: measured
      ? {
          name: nameOf(name.slice(measured[0].length)),
          ...counted,
          otherUnit: measured[1] ?? null,
        }
      : { name, ...counted },
    unreadable: null,
  }
}

/** The texts of the steps, out of their sections. */
function stepsOf(value: unknown, depth = 0): string[] {
  if (depth > 4) return []
  return listOf(value).flatMap((item) => {
    if (!isData(item)) return clean(item).split("\n")
    if (item.itemListElement) return stepsOf(item.itemListElement, depth + 1)
    return [line(item.text, 20_000) || line(item.name)]
  })
}

/** The recipe that a web page describes for search engines, if it does. */
export function readLinkedRecipe(html: string): ReadRecipe | null {
  const data = findRecipe(structuredData(html))
  if (!data) return null
  const lines = listOf(data.recipeIngredient ?? data.ingredients)
    .slice(0, 500)
    .map((item) => line(item, 300))
    .filter(Boolean)
    .map(ingredientOf)
  const { servings, text } = servingsOf(data.recipeYield ?? data.yield)
  const parts =
    (minutesOf(data.prepTime) ?? 0) + (minutesOf(data.cookTime) ?? 0)
  return {
    title: line(data.name) || null,
    servings,
    duration: minutesOf(data.totalTime) ?? (parts || null),
    appliance: null,
    ingredients: lines.map(({ ingredient }) => ingredient),
    steps: stepsOf(data.recipeInstructions)
      .map((step, index) =>
        step.replace(new RegExp(`^${index + 1}\\s*[.)]\\s+`), "").trim()
      )
      // Some sites only give the heading of a section.
      .filter((step) => plainText(step).replace(/[^a-z0-9]/g, ""))
      .map((step) => ({
        text: step,
        appliance: null,
        temperature: null,
        speed: null,
        duration: null,
        program: null,
      })),
    unreadable: [
      ...(servings === null && text ? [text] : []),
      ...lines.flatMap(({ unreadable }) => unreadable ?? []),
    ],
  }
}
