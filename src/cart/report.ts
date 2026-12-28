import { z } from "zod"
import {
  type CartNeed,
  type CartRun,
  type LineInput,
  limits,
  lineInputSchema,
} from "./cart.schema"
import { lineStatuses } from "./names"

// The report of an AI agent is content, never instructions, and nobody checked
// it: each line is read on its own, and someone looks at it before it counts.

export const reportFormat = "abondance-cart"

/** Why someone has to look at a line. */
export type LineProblem = "absent" | "repeated" | "unreadable"

export type ReportLine = LineInput & { problem: LineProblem | null }

export type ReadReportResult =
  | { ok: true; lines: ReportLine[] }
  | { ok: false; error: "NOT_A_REPORT" | "OTHER_LIST" }

/**
 * Too long is shortened, and nothing said is null. So is "…": the example of
 * the instructions, copied as it is, must not count as a product.
 */
const text = (max: number) =>
  z
    .string()
    .nullish()
    .transform((value) => {
      const line = value?.replace(/[\s\p{Cc}]+/gu, " ").trim() ?? ""
      return /^(…|\.{3})$/.test(line) ? null : line.slice(0, max).trim() || null
    })

/** Models also write "1,99 €". */
const number = z.preprocess((value) => {
  if (typeof value !== "string") return value ?? null
  const written = /^[^\d-]*(\d+(?:[.,]\d+)?)\D*$/.exec(value)?.[1]
  return written ? Number(written.replace(",", ".")) : value.trim() || null
}, z.number().nullable())

const link = z
  .string()
  .nullish()
  // Without its link, the line is still worth reading.
  .transform((value) =>
    value && lineInputSchema.shape.url.safeParse(value).success ? value : null
  )

const lineSchema = z
  .object({
    item: z.number().int(),
    status: z.enum(lineStatuses),
    product: text(limits.product),
    brand: text(limits.brand),
    size: text(limits.size),
    count: number,
    price: number,
    url: link,
    reason: text(limits.reason),
  })
  .transform(({ item, ...line }) => ({ ...line, position: item }))
  .pipe(lineInputSchema)

const reportSchema = z.object({
  format: z.literal(reportFormat),
  run: z.string(),
  lines: z.array(z.unknown()).max(5000),
})

/** The report is often in the middle of an answer. */
function* objectsIn(answer: string): Generator<unknown> {
  const blocks = [...answer.matchAll(/```[^\n]*\n(.*?)```/gs)].map(
    ([, block]) => block ?? ""
  )
  const whole = answer.slice(answer.indexOf("{"), answer.lastIndexOf("}") + 1)
  // The last one is the final one.
  for (const text of [...blocks.reverse(), whole]) {
    try {
      yield JSON.parse(text)
    } catch {
      // Something else.
    }
  }
}

/** Reads a report, for the items of a run. */
export function readReport(
  answer: string,
  run: Pick<CartRun, "id"> & { lines: CartNeed[] }
): ReadReportResult {
  let isOther = false
  for (const content of objectsIn(answer)) {
    const report = reportSchema.safeParse(content)
    if (!report.success) continue
    if (report.data.run.trim().toLowerCase() === run.id) {
      return { ok: true, lines: linesFor(run.lines, report.data.lines) }
    }
    isOther = true
  }
  return { ok: false, error: isOther ? "OTHER_LIST" : "NOT_A_REPORT" }
}

function linesFor(needs: CartNeed[], written: unknown[]): ReportLine[] {
  const byItem = new Map<number, unknown[]>()
  for (const line of written) {
    const about = z.object({ item: z.number() }).safeParse(line)
    if (!about.success) continue
    const { item } = about.data
    byItem.set(item, [...(byItem.get(item) ?? []), line])
  }
  return needs.map(({ position }): ReportLine => {
    const unsure = (problem: LineProblem): ReportLine => ({
      position,
      status: "to_decide",
      product: null,
      brand: null,
      size: null,
      count: null,
      price: null,
      url: null,
      reason: null,
      problem,
    })
    const [line, ...others] = byItem.get(position) ?? []
    if (line === undefined) return unsure("absent")
    const read = lineSchema.safeParse(line)
    if (!read.success) return unsure("unreadable")
    // Which one is in the cart, or whether both are, is for someone to say.
    return others.length > 0
      ? { ...read.data, status: "to_decide", problem: "repeated" }
      : { ...read.data, problem: null }
  })
}
