import { SpinnerIcon } from "@phosphor-icons/react"
import { Link } from "@tanstack/react-router"
import { cn } from "cn"
import { useId, useRef, useState } from "react"
import { Button, buttonVariants } from "@/components/ui/button"
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { m } from "@/paraglide/messages"
import { type LinkError, type LinkResult, linkIn } from "@/recipes/link"
import { limits } from "@/recipes/recipes.schema"

const errorMessages: Record<LinkError | "FAILED", () => string> = {
  INVALID: m.link_import_error_invalid,
  BLOCKED: m.link_import_error_blocked,
  UNREACHABLE: m.link_import_error_unreachable,
  REFUSED: m.link_import_error_refused,
  NOT_A_PAGE: m.link_import_error_not_a_page,
  NO_RECIPE: m.link_import_error_no_recipe,
  FAILED: m.import_action_failed,
}

/** Creates a recipe to review from the link of a web page. */
export function RecipeLinkImport({
  read,
  onRead,
}: {
  read: (link: string) => Promise<LinkResult>
  onRead: (recipeId: string) => Promise<void>
}) {
  const id = useId()
  const input = useRef<HTMLInputElement>(null)
  const [link, setLink] = useState("")
  const [isReading, setIsReading] = useState(false)
  const [error, setError] = useState<LinkError | "FAILED" | null>(null)
  const isWrong = error === "INVALID" || error === "BLOCKED"
  // Everything that a screenshot of the page gets around.
  const canUsePhotos = error !== null && !isWrong && error !== "FAILED"

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault()
    if (isReading) return
    setError(null)
    if (!linkIn(link)) {
      setError("INVALID")
      input.current?.focus()
      return
    }
    setIsReading(true)
    try {
      const result = await read(link)
      if (result.ok) return await onRead(result.recipeId)
      setError(result.error)
    } catch {
      setError("FAILED")
    }
    setIsReading(false)
  }

  return (
    <form noValidate onSubmit={handleSubmit} className="flex flex-col gap-4">
      <Field data-invalid={isWrong || undefined}>
        <FieldLabel htmlFor={`${id}-link`}>{m.link_import_label()}</FieldLabel>
        <Input
          ref={input}
          id={`${id}-link`}
          type="url"
          inputMode="url"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          maxLength={limits.source}
          value={link}
          readOnly={isReading}
          aria-invalid={isWrong || undefined}
          aria-describedby={`${id}-hint${error ? ` ${id}-error` : ""}`}
          onChange={(event) => setLink(event.target.value)}
        />
        <FieldDescription id={`${id}-hint`}>
          {m.link_import_description()}
        </FieldDescription>
      </Field>
      <div role="alert" id={`${id}-error`} className="empty:hidden">
        {error && (
          <p className="text-sm text-destructive">{errorMessages[error]()}</p>
        )}
      </div>
      {canUsePhotos && (
        <div className="flex flex-col gap-3 rounded-2xl bg-secondary px-4 py-3">
          <p>{m.link_import_screenshots()}</p>
          <Link
            to="/recipes/import"
            className={cn(
              buttonVariants({ variant: "outline" }),
              "h-auto min-h-11 w-fit px-5 py-2 whitespace-normal"
            )}
          >
            {m.link_import_use_screenshots()}
          </Link>
        </div>
      )}
      <Button
        type="submit"
        aria-disabled={isReading}
        className="h-11 w-fit px-5"
      >
        {isReading && (
          <SpinnerIcon
            aria-hidden="true"
            className="size-4 animate-spin motion-reduce:animate-none"
          />
        )}
        {isReading ? m.link_import_reading() : m.link_import_read()}
      </Button>
    </form>
  )
}
