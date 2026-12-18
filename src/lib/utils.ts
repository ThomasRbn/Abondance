export { cn } from "cn"

/** Uppercases the first letter, following the rules of the given language. */
export function capitalize(text: string, language: string): string {
  return text.charAt(0).toLocaleUpperCase(language) + text.slice(1)
}
