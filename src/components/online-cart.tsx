import { useId, useRef, useState } from "react"
import type { CartRun, ReportInput } from "@/cart/cart.schema"
import { cartPrompt } from "@/cart/prompt"
import { type ReportLine, readReport } from "@/cart/report"
import { CartReview } from "@/components/cart-review"
import { Button } from "@/components/ui/button"
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from "@/components/ui/field"
import { Textarea } from "@/components/ui/textarea"
import type { Formatter } from "@/lib/regional"
import { m } from "@/paraglide/messages"
import type { StoreSettings } from "@/store/store.schema"

export type CartActions = {
  start: () => Promise<void>
  /** False when the cart is no longer the current one. */
  save: (report: ReportInput) => Promise<boolean>
}

/** What a saved report says, to correct it again. */
const savedLines = (run: CartRun): ReportLine[] =>
  run.lines.map(({ name, amounts, vague, status, ...line }) => ({
    ...line,
    status: status ?? "to_decide",
    problem: null,
  }))

/** Has an AI agent fill the cart: the instructions, then its report. */
export function OnlineCart({
  run,
  settings,
  left,
  currency,
  format,
  actions,
}: {
  run: CartRun | null
  settings: StoreSettings
  /** How many items are still to buy. */
  left: number
  currency: string
  format: Formatter
  actions: CartActions
}) {
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)

  async function start() {
    setBusy(true)
    setFailed(false)
    try {
      await actions.start()
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-col gap-8 pb-12">
      {run && (
        <CurrentRun
          key={run.id}
          run={run}
          prompt={cartPrompt(run, settings, currency, format)}
          format={format}
          save={actions.save}
        />
      )}
      <div className="flex flex-col gap-2">
        {left === 0 ? (
          <p className="text-[15px]">{m.cart_nothing_left()}</p>
        ) : (
          settings.store && (
            <>
              <Button
                variant={run ? "outline" : "default"}
                className="h-13 text-base font-semibold aria-disabled:opacity-50"
                disabled={busy}
                focusableWhenDisabled
                onClick={() => void start()}
              >
                {run ? m.cart_start_again() : m.cart_start()}
              </Button>
              {run && (
                <p className="text-sm text-muted-foreground">
                  {m.cart_start_again_hint()}
                </p>
              )}
            </>
          )
        )}
        <div aria-live="assertive" className="text-sm text-destructive">
          {failed && m.week_failed()}
        </div>
      </div>
    </div>
  )
}

function CurrentRun({
  run,
  prompt,
  format,
  save,
}: {
  run: CartRun
  prompt: string
  format: Formatter
  save: CartActions["save"]
}) {
  const id = useId()
  const promptField = useRef<HTMLTextAreaElement>(null)
  const [copied, setCopied] = useState<boolean | null>(null)
  const [answer, setAnswer] = useState("")
  const [problem, setProblem] = useState<string | null>(null)
  // Each reading starts the review again.
  const [review, setReview] = useState(() => ({
    reading: 0,
    lines: run.isDone ? savedLines(run) : null,
  }))

  async function copy() {
    try {
      await navigator.clipboard.writeText(prompt)
      setCopied(true)
    } catch {
      // Refused, or not over HTTPS.
      promptField.current?.select()
      setCopied(false)
    }
  }

  function read(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const result = readReport(answer, run)
    if (!result.ok) {
      setProblem(
        result.error === "OTHER_LIST"
          ? m.cart_report_error_other()
          : m.cart_report_error_not()
      )
      return
    }
    setProblem(null)
    setAnswer("")
    setReview(({ reading }) => ({ reading: reading + 1, lines: result.lines }))
  }

  return (
    <>
      <section
        aria-labelledby={`${id}-prompt-title`}
        className="flex flex-col gap-3"
      >
        <h2 id={`${id}-prompt-title`} className="text-lg font-semibold">
          {m.cart_prompt_step()}
        </h2>
        <p className="text-sm text-muted-foreground">{m.cart_prompt_hint()}</p>
        <Textarea
          ref={promptField}
          readOnly
          aria-label={m.cart_prompt_label()}
          className="field-sizing-fixed h-56 overflow-y-auto text-sm"
          value={prompt}
        />
        <Button className="h-11" onClick={() => void copy()}>
          {m.cart_copy()}
        </Button>
        <p role="status" className="text-sm empty:hidden">
          {copied !== null && (copied ? m.cart_copied() : m.cart_copy_failed())}
        </p>
      </section>

      <section
        aria-labelledby={`${id}-report-title`}
        className="flex flex-col gap-3"
      >
        <h2 id={`${id}-report-title`} className="text-lg font-semibold">
          {m.cart_report_step()}
        </h2>
        <form noValidate className="flex flex-col gap-3" onSubmit={read}>
          <Field>
            <FieldLabel htmlFor={`${id}-answer`}>
              {m.cart_report_label()}
            </FieldLabel>
            <Textarea
              id={`${id}-answer`}
              className="field-sizing-fixed h-32 overflow-y-auto"
              spellCheck={false}
              value={answer}
              aria-invalid={problem !== null}
              aria-describedby={`${id}-answer-hint ${id}-answer-problem`}
              onChange={(event) => {
                setAnswer(event.target.value)
                setProblem(null)
              }}
            />
            <FieldDescription id={`${id}-answer-hint`}>
              {m.cart_report_hint()}
            </FieldDescription>
          </Field>
          <div id={`${id}-answer-problem`} className="empty:hidden">
            {problem && <FieldError>{problem}</FieldError>}
          </div>
          <Button type="submit" variant="secondary" className="h-11">
            {m.cart_report_read()}
          </Button>
        </form>
      </section>

      {review.lines && (
        <CartReview
          key={review.reading}
          run={run}
          lines={review.lines}
          isNew={review.reading > 0}
          format={format}
          save={save}
        />
      )}
    </>
  )
}
