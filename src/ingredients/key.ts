/** Plurals that name something else: "pâtes" is pasta, "pâte" is dough. */
const notPlurals = new Set(["pâtes"])

function singular(word: string): string {
  return word.length > 3 && !notPlurals.has(word)
    ? word.replace(/[sx]$/, "")
    : word
}

/**
 * What two spellings of the same ingredient have in common: "Oignons" and
 * "oignon" share a key. Only safe differences are ignored. Accents count,
 * because "pâte" is not "pâté": a duplicate can be merged in two taps, while a
 * wrong match would silently spoil the shopping list.
 *
 * Keys are stored. A change here needs a migration that computes them again.
 */
export function ingredientKey(name: string): string {
  const words = name
    .normalize("NFC")
    .toLowerCase()
    .replaceAll("œ", "oe")
    .replaceAll("æ", "ae")
    .replace(/[’‘ʼ`´]/g, "'")
    .replace(/[\s\p{Pd}]+/gu, " ")
    .trim()
  // A name made only of dashes still needs a key.
  if (!words) return name.trim()
  return words.split(" ").map(singular).join(" ")
}
