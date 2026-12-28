import { useId, useRef, useState } from "react"
import {
  AmountFields,
  emptyAmount,
  parseAmount,
} from "@/components/amount-fields"
import { stockDraftOf } from "@/components/stock-fields"
import { Button } from "@/components/ui/button"
import { FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import type { Formatter } from "@/lib/regional"
import { barcodeOf } from "@/pantry/barcode"
import { amountLabel } from "@/pantry/labels"
import type { LinkInput, ScanResult } from "@/pantry/pantry.schema"
import { m } from "@/paraglide/messages"
import { limits } from "@/recipes/recipes.schema"

export type ScanActions = {
  scan: (code: string) => Promise<ScanResult>
  /** Null when the product has changed since: only the code is corrected. */
  link: (input: LinkInput) => Promise<ScanResult | null>
  /** False when the product has changed since. */
  undo: (movement: number) => Promise<boolean>
}

type Scan = {
  id: number
  code: string
  result: ScanResult | { status: "pending" } | { status: "failed" }
}

const reasons = {
  not_found: m.scan_not_found,
  unavailable: m.scan_unavailable,
  store: m.scan_store,
}

/** What passes in front of the camera, the last one first. */
export function ScanSession({
  names,
  format,
  actions,
  camera,
}: {
  /** Those of the ingredients, to type less. */
  names: string[]
  format: Formatter
  actions: ScanActions
  camera: (onCode: (code: string) => void) => React.ReactNode
}) {
  const id = useId()
  const [scans, setScans] = useState<Scan[]>([])
  const [notice, setNotice] = useState("")
  const nextId = useRef(0)

  const update = (id: number, result: Scan["result"]) =>
    setScans((scans) =>
      scans.map((scan) => (scan.id === id ? { ...scan, result } : scan))
    )
  const remove = (id: number) =>
    setScans((scans) => scans.filter((scan) => scan.id !== id))

  async function look(id: number, code: string) {
    update(id, { status: "pending" })
    try {
      const result = await actions.scan(code)
      update(id, result)
      if (result.status === "added") {
        setNotice(m.pantry_added({ name: result.name }))
      }
    } catch {
      update(id, { status: "failed" })
    }
  }

  /** The camera goes on while the product is looked for. */
  function add(code: string) {
    const id = nextId.current++
    setNotice("")
    setScans((scans) => [{ id, code, result: { status: "pending" } }, ...scans])
    void look(id, code)
  }

  /** Says whether it worked. */
  async function link(scan: Scan, input: Omit<LinkInput, "code" | "movement">) {
    const { id, code, result } = scan
    const movement = result.status === "added" ? result.movement : null
    try {
      const linked = await actions.link({ ...input, code, movement })
      if (linked) {
        update(id, linked)
        setNotice(m.pantry_added({ name: input.name }))
      } else {
        remove(id)
        setNotice(m.scan_link_changed({ name: input.name }))
      }
      // Scanned twice, but only asked about once.
      for (const other of scans) {
        if (
          other.id !== id &&
          other.code === code &&
          other.result.status === "unknown" &&
          other.result.reason !== "store"
        ) {
          void look(other.id, code)
        }
      }
      return true
    } catch {
      return false
    }
  }

  async function undo(scan: Scan, movement: number, name: string) {
    try {
      const isUndone = await actions.undo(movement)
      remove(scan.id)
      setNotice(isUndone ? m.scan_undone({ name }) : m.pantry_undo_refused())
      return true
    } catch {
      return false
    }
  }

  return (
    <>
      {camera(add)}
      <TypeCode onCode={add} />
      <p role="status" className="text-sm text-muted-foreground empty:hidden">
        {notice}
      </p>
      {scans.length > 0 && (
        <section aria-labelledby={id} className="flex flex-col gap-2">
          <h2 id={id} className="font-semibold">
            {m.scan_list()}
          </h2>
          <ul className="divide-y divide-border-soft rounded-2xl border border-border-soft bg-card px-4">
            {scans.map((scan) => (
              <ScanRow
                key={scan.id}
                scan={scan}
                names={names}
                format={format}
                onRetry={() => void look(scan.id, scan.code)}
                onRemove={() => remove(scan.id)}
                onLink={(input) => link(scan, input)}
                onUndo={(movement, name) => undo(scan, movement, name)}
              />
            ))}
          </ul>
        </section>
      )}
    </>
  )
}

/** Without a camera, or when the bars are damaged. */
function TypeCode({ onCode }: { onCode: (code: string) => void }) {
  const id = useId()
  const [text, setText] = useState("")
  const [isWrong, setIsWrong] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  return (
    <form
      noValidate
      className="flex flex-col gap-1"
      onSubmit={(event) => {
        event.preventDefault()
        const code = barcodeOf(text)
        setIsWrong(!code)
        input.current?.focus()
        if (!code) return
        onCode(code)
        setText("")
      }}
    >
      <FieldLabel htmlFor={id}>{m.scan_code_label()}</FieldLabel>
      <div className="flex gap-2">
        <Input
          ref={input}
          id={id}
          value={text}
          inputMode="numeric"
          autoComplete="off"
          enterKeyHint="done"
          maxLength={20}
          aria-invalid={isWrong ? true : undefined}
          aria-describedby={isWrong ? `${id}-problem` : undefined}
          onChange={(event) => setText(event.target.value)}
        />
        <Button type="submit" variant="outline" className="h-11 px-5">
          {m.shopping_add()}
        </Button>
      </div>
      <p
        id={`${id}-problem`}
        aria-live="polite"
        className="text-sm text-destructive empty:hidden"
      >
        {isWrong && m.scan_code_invalid()}
      </p>
    </form>
  )
}

function ScanRow({
  scan: { code, result },
  names,
  format,
  onRetry,
  onRemove,
  onLink,
  onUndo,
}: {
  scan: Scan
  names: string[]
  format: Formatter
  onRetry: () => void
  onRemove: () => void
  onLink: (input: Omit<LinkInput, "code" | "movement">) => Promise<boolean>
  onUndo: (movement: number, name: string) => Promise<boolean>
}) {
  const id = useId()
  const [isOpen, setIsOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)

  async function run(action: () => Promise<boolean>) {
    if (busy) return
    setBusy(true)
    setFailed(false)
    const isDone = await action()
    setBusy(false)
    setFailed(!isDone)
    if (isDone) setIsOpen(false)
  }

  const retry = (
    <Button
      variant="ghost"
      className="h-11 px-3 text-primary"
      aria-label={`${m.scan_retry()} (${code})`}
      onClick={onRetry}
    >
      {m.scan_retry()}
    </Button>
  )
  return (
    <li className="flex flex-col gap-2 py-2">
      {result.status === "added" ? (
        <div className="flex items-center gap-1">
          <div className="flex min-h-11 min-w-0 flex-1 flex-col justify-center">
            <span className="text-[15px] font-medium wrap-anywhere">
              {result.name}
            </span>
            <span className="text-sm text-muted-foreground">
              {amountLabel(result.amount, format)}
            </span>
          </div>
          <Button
            variant="ghost"
            className="h-11 px-3 text-primary"
            aria-label={m.scan_correct_named({ name: result.name })}
            aria-expanded={isOpen}
            aria-controls={isOpen ? id : undefined}
            onClick={() => setIsOpen(!isOpen)}
          >
            {m.scan_correct()}
          </Button>
          <Button
            variant="outline"
            className="h-11 px-3"
            aria-label={m.scan_undo_named({ name: result.name })}
            aria-disabled={busy}
            onClick={() => void run(() => onUndo(result.movement, result.name))}
          >
            {m.week_undo()}
          </Button>
        </div>
      ) : (
        <div className="flex min-h-11 items-center gap-1">
          <div className="flex min-w-0 flex-1 flex-col">
            <span className="text-[15px] font-medium">{code}</span>
            <span className="text-sm text-muted-foreground">
              {result.status === "pending"
                ? m.scan_pending()
                : result.status === "failed"
                  ? m.scan_failed()
                  : reasons[result.reason]()}
            </span>
          </div>
          {(result.status === "failed" ||
            (result.status === "unknown" && result.reason === "unavailable")) &&
            retry}
          {result.status !== "pending" && (
            <Button
              variant="ghost"
              className="h-11 px-3"
              aria-label={m.restock_ignore_named({ name: code })}
              aria-disabled={busy}
              onClick={() => {
                if (!busy) onRemove()
              }}
            >
              {m.restock_ignore()}
            </Button>
          )}
        </div>
      )}
      {(result.status === "unknown" ||
        (result.status === "added" && isOpen)) && (
        <LinkForm
          id={id}
          code={code}
          known={result.status === "added" ? result : null}
          names={names}
          format={format}
          busy={busy}
          onLink={(input) => void run(() => onLink(input))}
        />
      )}
      <p role="alert" className="text-sm text-destructive empty:hidden">
        {failed && m.week_failed()}
      </p>
    </li>
  )
}

/** Says what a code is. */
function LinkForm({
  id,
  code,
  known,
  names,
  format,
  busy,
  onLink,
}: {
  id: string
  code: string
  known: Extract<ScanResult, { status: "added" }> | null
  names: string[]
  format: Formatter
  busy: boolean
  onLink: (input: Omit<LinkInput, "code" | "movement">) => void
}) {
  const nameInput = useRef<HTMLInputElement>(null)
  const quantityInput = useRef<HTMLInputElement>(null)
  const [name, setName] = useState(known?.name ?? "")
  const [amount, setAmount] = useState(() =>
    known ? stockDraftOf(known.amount, format).exact : emptyAmount
  )
  const [problem, setProblem] = useState<{
    field: "name" | "quantity"
    text: string
  } | null>(null)
  const problemOf = (field: "name" | "quantity") =>
    problem?.field === field ? `${id}-problem` : undefined
  return (
    <form
      id={id}
      noValidate
      aria-label={m.scan_put_away_named({ code })}
      className="flex flex-col gap-2 pb-1"
      onSubmit={(event) => {
        event.preventDefault()
        if (busy) return
        if (!name.trim()) {
          setProblem({ field: "name", text: m.pantry_name_missing() })
          nameInput.current?.focus()
          return
        }
        const parsed = parseAmount(amount)
        if (!parsed.ok) {
          setProblem({ field: "quantity", text: parsed.problem })
          quantityInput.current?.focus()
          return
        }
        setProblem(null)
        onLink({ name: name.trim(), ...parsed.amount })
      }}
    >
      <div className="flex flex-col gap-1">
        <FieldLabel
          htmlFor={`${id}-name`}
          className="text-xs text-muted-foreground"
        >
          {m.scan_name_label()}
        </FieldLabel>
        <Input
          ref={nameInput}
          id={`${id}-name`}
          list={`${id}-names`}
          value={name}
          maxLength={limits.ingredientName}
          autoComplete="off"
          aria-invalid={problemOf("name") ? true : undefined}
          aria-describedby={problemOf("name")}
          onChange={(event) => setName(event.target.value)}
        />
        <datalist id={`${id}-names`}>
          {names.map((known) => (
            <option key={known} value={known} />
          ))}
        </datalist>
      </div>
      <div className="flex items-end gap-2">
        <AmountFields
          id={id}
          ref={quantityInput}
          draft={amount}
          onChange={setAmount}
          problemId={problemOf("quantity")}
        />
        <Button type="submit" className="h-11 px-5" aria-disabled={busy}>
          {m.scan_put_away()}
        </Button>
      </div>
      <p
        id={`${id}-problem`}
        aria-live="polite"
        className="text-sm text-destructive empty:hidden"
      >
        {problem?.text}
      </p>
    </form>
  )
}
