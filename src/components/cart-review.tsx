import { cn } from "cn"
import { useEffect, useId, useRef, useState } from "react"
import {
  type CartRun,
  type LineInput,
  limits,
  lineInputSchema,
  type ReportInput,
} from "@/cart/cart.schema"
import { isBought, type LineStatus, lineStatuses } from "@/cart/names"
import { needLabel } from "@/cart/prompt"
import type { LineProblem, ReportLine } from "@/cart/report"
import { Button, buttonVariants } from "@/components/ui/button"
import { FieldError, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select"
import type { Formatter } from "@/lib/regional"
import { m } from "@/paraglide/messages"
import { parseQuantity } from "@/recipes/draft"

const statusLabels: Record<LineStatus, () => string> = {
  added: m.cart_status_added,
  substituted: m.cart_status_substituted,
  missing: m.cart_status_missing,
  to_decide: m.cart_status_to_decide,
}
const problemLabels: Record<LineProblem, () => string> = {
  absent: m.cart_problem_absent,
  repeated: m.cart_problem_repeated,
  unreadable: m.cart_problem_unreadable,
}

/** A line as typed. */
type Draft = Pick<ReportLine, "position" | "status" | "url" | "reason"> & {
  product: string
  brand: string
  size: string
  count: string
  price: string
}

const draftOf = (line: ReportLine, format: Formatter): Draft => ({
  position: line.position,
  status: line.status,
  url: line.url,
  reason: line.reason,
  product: line.product ?? "",
  brand: line.brand ?? "",
  size: line.size ?? "",
  count: String(line.count ?? ""),
  price:
    line.price === null
      ? ""
      : format.number(line.price, {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
          useGrouping: false,
        }),
})

/** Free is a price, unlike an amount of nothing. */
const priceOf = (text: string) =>
  /^\s*0+([.,]0*)?\s*$/.test(text) ? 0 : parseQuantity(text)

/** The line, or what is wrong with it. */
function readDraft(draft: Draft): LineInput | { problem: string } {
  const { position, status, reason } = draft
  // Nothing is in the cart: what the product was does not matter.
  if (!isBought(status)) {
    return {
      position,
      status,
      reason,
      product: null,
      brand: null,
      size: null,
      count: null,
      price: null,
      url: null,
    }
  }
  const price = draft.price.trim() ? priceOf(draft.price) : null
  if (draft.price.trim() && (price === null || price > limits.price)) {
    return { problem: m.cart_error_price() }
  }
  const count = draft.count.trim() ? Number(draft.count) : null
  if (!lineInputSchema.shape.count.safeParse(count).success) {
    return { problem: m.cart_error_count({ max: limits.count }) }
  }
  const line = lineInputSchema.safeParse({
    ...draft,
    product: draft.product.trim() || null,
    brand: draft.brand.trim() || null,
    size: draft.size.trim() || null,
    count,
    price,
  })
  return line.success ? line.data : { problem: m.cart_error_product() }
}

/** What the report says, to compare with the cart before it counts. */
export function CartReview({
  run,
  lines,
  isNew,
  format,
  save,
}: {
  run: CartRun
  lines: ReportLine[]
  /** Just read, rather than saved before. */
  isNew: boolean
  format: Formatter
  save: (report: ReportInput) => Promise<boolean>
}) {
  const id = useId()
  const title = useRef<HTMLHeadingElement>(null)
  const [drafts, setDrafts] = useState(() =>
    lines.map((line) => draftOf(line, format))
  )
  const [showErrors, setShowErrors] = useState(false)
  const [status, setStatus] = useState<
    "idle" | "saving" | "saved" | "closed" | "failed"
  >("idle")

  useEffect(() => {
    if (isNew) title.current?.focus()
  }, [isNew])

  const needs = new Map(run.lines.map((line) => [line.position, line]))
  const problems = new Map(
    lines.map(({ position, problem }) => [position, problem])
  )
  const results = drafts.map(readDraft)
  const bought = results.flatMap((line) =>
    "problem" in line || !isBought(line.status) ? [] : [line]
  )
  const total = format.currency(
    bought.reduce(
      (sum, { count, price }) => sum + (count ?? 0) * (price ?? 0),
      0
    )
  )

  function change(position: number, next: Partial<Draft>) {
    setStatus("idle")
    setDrafts((all) =>
      all.map((draft) =>
        draft.position === position ? { ...draft, ...next } : draft
      )
    )
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (status === "saving") return
    const valid = results.flatMap((line) => ("problem" in line ? [] : [line]))
    setShowErrors(valid.length < results.length)
    if (valid.length < results.length) return
    setStatus("saving")
    try {
      const isSaved = await save({ runId: run.id, lines: valid })
      setStatus(isSaved ? "saved" : "closed")
    } catch {
      setStatus("failed")
    }
  }

  return (
    <form
      noValidate
      aria-labelledby={`${id}-title`}
      className="flex flex-col gap-3"
      onSubmit={(event) => void handleSubmit(event)}
    >
      <h2
        ref={title}
        id={`${id}-title`}
        tabIndex={-1}
        className="text-lg font-semibold outline-none"
      >
        {m.cart_review_title()}
      </h2>
      <p className="text-sm text-muted-foreground">{m.cart_review_hint()}</p>
      <ul className="flex flex-col gap-3">
        {drafts.map((draft, index) => {
          const need = needs.get(draft.position)
          const result = results[index]
          if (!need || !result) return null
          return (
            <Line
              key={draft.position}
              id={`${id}-${draft.position}`}
              name={need.name}
              need={needLabel(need, format)}
              draft={draft}
              problem={problems.get(draft.position) ?? null}
              error={showErrors && "problem" in result ? result.problem : null}
              onChange={(next) => change(draft.position, next)}
            />
          )
        })}
      </ul>
      <p className="text-[15px] font-semibold">
        {bought.some(({ price }) => price === null)
          ? m.cart_total_partial({ amount: total })
          : m.cart_total({ amount: total })}
      </p>
      <Button
        type="submit"
        className="h-13 text-base font-semibold aria-disabled:opacity-50"
        disabled={status === "saving"}
        focusableWhenDisabled
      >
        {m.cart_save()}
      </Button>
      <div aria-live="polite" className="text-sm empty:hidden">
        {status === "saving" && m.settings_saving()}
        {status === "saved" && m.cart_saved()}
        {status === "closed" && (
          <FieldError>{m.cart_error_closed()}</FieldError>
        )}
        {status === "failed" && (
          <FieldError>{m.settings_save_failed()}</FieldError>
        )}
        {showErrors && results.some((line) => "problem" in line) && (
          <FieldError>{m.cart_error_lines()}</FieldError>
        )}
      </div>
      {(run.isDone || status === "saved") && (
        <a
          href={run.store.url}
          target="_blank"
          rel="noreferrer"
          className={cn(
            buttonVariants({ variant: "outline" }),
            "h-auto min-h-11 py-2 text-center whitespace-normal"
          )}
        >
          {m.cart_store_open()}
        </a>
      )}
    </form>
  )
}

function Line({
  id,
  name,
  need,
  draft,
  problem,
  error,
  onChange,
}: {
  id: string
  name: string
  need: string
  draft: Draft
  problem: LineProblem | null
  error: string | null
  onChange: (next: Partial<Draft>) => void
}) {
  const text = (
    field: "product" | "brand" | "size" | "count" | "price",
    label: string,
    props?: React.ComponentProps<typeof Input>
  ) => (
    <div className="flex min-w-0 flex-col gap-1">
      <FieldLabel
        htmlFor={`${id}-${field}`}
        className="text-xs text-muted-foreground"
      >
        {label}
      </FieldLabel>
      <Input
        id={`${id}-${field}`}
        autoComplete="off"
        value={draft[field]}
        aria-describedby={error ? `${id}-error` : undefined}
        onChange={(event) => onChange({ [field]: event.target.value })}
        {...props}
      />
    </div>
  )
  const isUnsure = problem !== null || draft.status === "to_decide"
  return (
    <li
      aria-labelledby={`${id}-name`}
      className={cn(
        "flex flex-col gap-3 rounded-2xl border border-border-soft bg-card p-4",
        isUnsure && "border-warning-ink/30 bg-warning-soft"
      )}
    >
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <h3 id={`${id}-name`} className="font-semibold wrap-anywhere">
            {name}
          </h3>
          <p className="text-sm text-muted-foreground">{need}</p>
        </div>
        <NativeSelect
          aria-label={m.cart_line_status({ name })}
          className="w-36 shrink-0"
          value={draft.status}
          onChange={(event) => {
            const status = lineStatuses[event.target.selectedIndex]
            if (status) onChange({ status })
          }}
        >
          {lineStatuses.map((status) => (
            <NativeSelectOption key={status} value={status}>
              {statusLabels[status]()}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      </div>
      {problem && (
        <p className="text-sm text-warning-ink">{problemLabels[problem]()}</p>
      )}
      {draft.reason && (
        <p className="text-sm wrap-anywhere">
          {m.cart_line_reason({ reason: draft.reason })}
        </p>
      )}
      {isBought(draft.status) && (
        <>
          {text("product", m.cart_line_product(), {
            maxLength: limits.product,
          })}
          <div className="grid grid-cols-2 gap-3">
            {text("brand", m.cart_line_brand(), { maxLength: limits.brand })}
            {text("size", m.cart_line_size(), { maxLength: limits.size })}
            {text("count", m.cart_line_count(), {
              inputMode: "numeric",
              maxLength: 3,
            })}
            {text("price", m.cart_line_price(), {
              inputMode: "decimal",
              maxLength: 20,
            })}
          </div>
          {draft.url && (
            <a
              href={draft.url}
              target="_blank"
              rel="noreferrer"
              className="flex min-h-11 w-fit items-center text-sm underline underline-offset-4"
            >
              {m.cart_line_link()}
            </a>
          )}
        </>
      )}
      {error && <FieldError id={`${id}-error`}>{error}</FieldError>}
    </li>
  )
}
