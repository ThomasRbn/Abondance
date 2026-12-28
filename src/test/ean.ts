const left = [
  "0001101",
  "0011001",
  "0010011",
  "0111101",
  "0100011",
  "0110001",
  "0101111",
  "0111011",
  "0110111",
  "0001011",
]
const invert = (bars: string) =>
  bars.replace(/./g, (bar) => (bar === "1" ? "0" : "1"))
/** Which digits on the left are written backwards tells the first one. */
const parities = [
  "000000",
  "001011",
  "001101",
  "001110",
  "010011",
  "011001",
  "011100",
  "010101",
  "010110",
  "011010",
]

/** The 95 bars of a 13-digit code, "1" for a black one. */
export function eanBars(code: string): string {
  const [first = 0, ...digits] = [...code].map(Number)
  const bars = digits.map((digit, i) => {
    const even = left[digit] ?? ""
    if (i >= 6) return invert(even)
    return parities[first]?.[i] === "1"
      ? [...invert(even)].reverse().join("")
      : even
  })
  return `101${bars.slice(0, 6).join("")}01010${bars.slice(6).join("")}101`
}
