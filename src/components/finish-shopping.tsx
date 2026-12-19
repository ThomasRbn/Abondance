import { useState } from "react"
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import { m } from "@/paraglide/messages"

/** Ends the shopping, after saying what stays to buy. */
export function FinishShopping({
  left,
  onFinish,
}: {
  /** How many items stay to buy. */
  left: number
  onFinish: () => Promise<boolean>
}) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)

  async function finish() {
    setBusy(true)
    setFailed(false)
    const isDone = await onFinish()
    setFailed(!isDone)
    setBusy(false)
    if (isDone) setOpen(false)
  }

  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        setFailed(false)
      }}
    >
      <AlertDialogTrigger render={<Button className="h-13 text-base" />}>
        {m.shopping_finish()}
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{m.shopping_finish_title()}</AlertDialogTitle>
          <AlertDialogDescription>
            {left === 0
              ? m.shopping_finish_all()
              : left === 1
                ? m.shopping_finish_left_one()
                : m.shopping_finish_left_other({ count: left })}
          </AlertDialogDescription>
          <div aria-live="assertive" className="text-sm text-destructive">
            {failed && m.week_failed()}
          </div>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel className="h-11" disabled={busy}>
            {m.shopping_cancel()}
          </AlertDialogCancel>
          <Button
            className="h-11"
            disabled={busy}
            onClick={() => void finish()}
          >
            {m.shopping_finish_confirm()}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
