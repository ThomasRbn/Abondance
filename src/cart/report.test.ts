import { describe, expect, it } from "vitest"
import { readReport } from "./report"

const id = "5b0f3c1e-8f0a-4f59-9a51-0d6a3f1f7a11"
const need = (position: number, name: string) => ({
  position,
  name,
  amounts: [],
  vague: true,
})
const run = { id, lines: [need(1, "Leek"), need(2, "Oil")] }
const line = (item: unknown, change: object = {}) => ({
  item,
  status: "added",
  product: "Leeks",
  brand: "Example",
  size: "500 g",
  count: 2,
  price: 1.99,
  url: "https://example.com/leeks",
  reason: null,
  ...change,
})
const report = (lines: unknown[], change: object = {}) =>
  JSON.stringify({ format: "abondance-cart", run: id, lines, ...change })
const linesOf = (answer: string) => {
  const result = readReport(answer, run)
  if (!result.ok) throw new Error(result.error)
  return result.lines
}
const first = (change: object) => linesOf(report([line(1, change)]))[0]

describe("readReport", () => {
  it("reads one line per item", () => {
    expect(
      linesOf(
        report([
          line(2, {
            status: "missing",
            product: null,
            brand: null,
            size: null,
            count: null,
            price: null,
            url: null,
            reason: "Out of stock",
          }),
          line(1),
        ])
      )
    ).toEqual([
      {
        position: 1,
        status: "added",
        product: "Leeks",
        brand: "Example",
        size: "500 g",
        count: 2,
        price: 1.99,
        url: "https://example.com/leeks",
        reason: null,
        problem: null,
      },
      {
        position: 2,
        status: "missing",
        product: null,
        brand: null,
        size: null,
        count: null,
        price: null,
        url: null,
        reason: "Out of stock",
        problem: null,
      },
    ])
  })

  it("finds the report in the middle of an answer", () => {
    const text = report([line(1)])
    for (const answer of [
      `Done!\n\`\`\`json\n${text}\n\`\`\`\nEnjoy {your} meal.`,
      `Here it is: ${text} Anything else?`,
      `\`\`\`\n{"a": 1}\n\`\`\`\n\`\`\`json\n${text}\n\`\`\``,
    ]) {
      expect(linesOf(answer)[0]?.product, answer).toBe("Leeks")
    }
  })

  it("takes the last of several reports", () => {
    const answer = ["First", "Second"]
      .map((product) => report([line(1, { product })]))
      .map((text) => `\`\`\`json\n${text}\n\`\`\``)
      .join("\n")
    expect(linesOf(answer)[0]?.product).toBe("Second")
  })

  it("refuses what is not the report of this cart", () => {
    const other = report([line(1)], {
      run: "00000000-0000-4000-8000-000000000000",
    })
    expect(readReport(other, run)).toEqual({ ok: false, error: "OTHER_LIST" })
    for (const answer of [
      "",
      "I am done.",
      "{}",
      "[]",
      "{ broken",
      "} {",
      report([], { format: "other" }),
      report([], { lines: "none" }),
    ]) {
      expect(readReport(answer, run), answer).toEqual({
        ok: false,
        error: "NOT_A_REPORT",
      })
    }
  })

  it("leaves to decide what is absent, repeated or unreadable", () => {
    const problems = (...lines: unknown[]) =>
      linesOf(report(lines)).map(({ status, problem }) => [status, problem])
    const absent = ["to_decide", "absent"]
    expect(problems()).toEqual([absent, absent])
    expect(problems(line(3), line("1"), null, "x")).toEqual([absent, absent])
    expect(problems(line(1), line(1, { count: 1 }))[0]).toEqual([
      "to_decide",
      "repeated",
    ])
    for (const change of [
      { status: "done" },
      { product: null },
      { product: " " },
      { count: null },
      { count: 0 },
      { count: 1.5 },
      { count: 1000 },
      { price: -1 },
      { price: "cheap" },
    ]) {
      expect(problems(line(1, change))[0], JSON.stringify(change)).toEqual([
        "to_decide",
        "unreadable",
      ])
    }
  })

  it("forgives how numbers and texts are written", () => {
    expect(first({ price: "1,99 €", count: "2" })).toMatchObject({
      price: 1.99,
      count: 2,
      problem: null,
    })
    expect(first({ price: undefined, brand: undefined })).toMatchObject({
      price: null,
      brand: null,
      problem: null,
    })
    expect(first({ product: `a\n\u0000b ${"c".repeat(300)}` })?.product).toBe(
      `a b ${"c".repeat(196)}`
    )
  })

  it("drops a link that is not one to a website", () => {
    for (const url of ["javascript:alert(1)", "/leeks", "", null]) {
      expect(first({ url }), String(url)).toMatchObject({
        url: null,
        problem: null,
      })
    }
  })
})
