/**
 * A product's code as Open Food Facts writes it, on 8 or 13 digits: the same
 * product may come with or without its leading zeros. Null when it is not one,
 * or when its last digit says that it was misread.
 */
export function barcodeOf(text: string): string | null {
  const digits = text.replace(/\s/g, "")
  if (!/^(\d{8}|\d{12,13})$/.test(digits)) return null
  const short = digits.replace(/^0+/, "")
  if (!short) return null
  const code = short.padStart(short.length > 8 ? 13 : 8, "0")
  const sum = [...code]
    .reverse()
    .reduce((sum, digit, i) => sum + Number(digit) * (i % 2 ? 3 : 1), 0)
  return sum % 10 === 0 ? code : null
}

/**
 * Printed by a store, often with the weight or the price inside: it says
 * nothing elsewhere, and changes from one package to the next.
 */
export const isStoreCode = (code: string) =>
  /^(02|2)\d+$/.test(code) && code.length === 13

/** How long a code must be out of sight before it counts again. */
const gap = 1000
/** After a longer time between two images, the page was asleep. */
const asleep = 3000

/**
 * Tells passes apart. A code counts once as long as it stays in front of the
 * camera, even when some images miss it, and again once it has been away.
 */
export function createPasses() {
  /** For how long each code has been away. */
  const away = new Map<string, number>()
  let last: number | null = null
  return (seen: string[], now: number): string[] => {
    const time = last === null ? 0 : now - last
    // Nobody knows what passed in the meantime.
    const elapsed = time > asleep ? 0 : time
    last = now
    for (const [code, time] of away) {
      if (seen.includes(code)) continue
      if (time + elapsed >= gap) away.delete(code)
      else away.set(code, time + elapsed)
    }
    return [...new Set(seen)].filter((code) => {
      const isNew = !away.has(code)
      away.set(code, 0)
      return isNew
    })
  }
}
