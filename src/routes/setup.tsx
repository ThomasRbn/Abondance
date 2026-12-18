import { createFileRoute, redirect } from "@tanstack/react-router"
import { useServerFn } from "@tanstack/react-start"
import { useId, useState } from "react"
import { setupFirstAccountFn } from "@/auth/auth.functions"
import {
  PASSWORD_MAX,
  PASSWORD_MIN,
  USERNAME_MAX,
  USERNAME_MIN,
  USERNAME_PATTERN,
} from "@/auth/auth.schema"
import { authErrorMessage } from "@/components/auth-error"
import { LanguageSelect } from "@/components/language-select"
import { Button } from "@/components/ui/button"
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Separator } from "@/components/ui/separator"
import { m } from "@/paraglide/messages"
import { getLocale } from "@/paraglide/runtime"

export const Route = createFileRoute("/setup")({
  beforeLoad: ({ context }) => {
    if (context.auth.hasAccounts) {
      throw redirect({ to: context.auth.user ? "/" : "/sign-in" })
    }
  },
  head: () => ({ meta: [{ title: `${m.auth_setup_title()} · Abondance` }] }),
  component: SetupPage,
})

function SetupPage() {
  const setup = useServerFn(setupFirstAccountFn)
  const usernameId = useId()
  const passwordId = useId()
  const confirmId = useId()

  const [username, setUsername] = useState("")
  const [password, setPassword] = useState("")
  const [confirmPassword, setConfirmPassword] = useState("")
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError(null)

    const trimmed = username.trim()
    if (
      trimmed.length < USERNAME_MIN ||
      trimmed.length > USERNAME_MAX ||
      !USERNAME_PATTERN.test(trimmed)
    ) {
      setError(m.auth_error_username_invalid())
      return
    }
    if (password.length < PASSWORD_MIN || password.length > PASSWORD_MAX) {
      setError(m.auth_error_password_too_short())
      return
    }
    if (password !== confirmPassword) {
      setError(m.auth_error_password_mismatch())
      return
    }

    setSubmitting(true)
    try {
      const result = await setup({
        data: { username: trimmed, password, language: getLocale() },
      })
      if (!result.ok) {
        setError(authErrorMessage(result.error))
        return
      }
      window.location.assign("/")
    } catch {
      setError(m.auth_error_generic())
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <main className="mx-auto flex min-h-svh max-w-md flex-col justify-center gap-8 p-5">
      <div className="flex flex-col gap-2">
        <p className="text-sm font-medium text-muted-foreground">
          {m.home_title()}
        </p>
        <h1 className="text-[32px] font-bold tracking-[-0.02em]">
          {m.auth_setup_title()}
        </h1>
        <p className="text-sm text-muted-foreground">
          {m.auth_setup_description()}
        </p>
      </div>

      <form onSubmit={handleSubmit} className="flex flex-col gap-6" noValidate>
        <FieldGroup>
          <Field>
            <FieldLabel htmlFor={usernameId}>
              {m.auth_username_label()}
            </FieldLabel>
            <Input
              id={usernameId}
              type="text"
              autoComplete="username"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              value={username}
              onChange={(event) => setUsername(event.target.value)}
              minLength={USERNAME_MIN}
              maxLength={USERNAME_MAX}
              required
            />
            <FieldDescription>{m.auth_username_hint()}</FieldDescription>
          </Field>

          <Field>
            <FieldLabel htmlFor={passwordId}>
              {m.auth_password_label()}
            </FieldLabel>
            <Input
              id={passwordId}
              type="password"
              autoComplete="new-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              minLength={PASSWORD_MIN}
              maxLength={PASSWORD_MAX}
              required
            />
            <FieldDescription>{m.auth_password_hint()}</FieldDescription>
          </Field>

          <Field>
            <FieldLabel htmlFor={confirmId}>
              {m.auth_confirm_password_label()}
            </FieldLabel>
            <Input
              id={confirmId}
              type="password"
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
              minLength={PASSWORD_MIN}
              maxLength={PASSWORD_MAX}
              required
            />
          </Field>
        </FieldGroup>

        <div aria-live="polite" className="min-h-5 text-sm">
          {error && <FieldError>{error}</FieldError>}
        </div>

        <Button
          type="submit"
          className="h-[52px] w-full text-base font-semibold"
          disabled={
            submitting || !username.trim() || !password || !confirmPassword
          }
        >
          {submitting ? m.auth_submitting() : m.auth_setup_submit()}
        </Button>
      </form>

      <Separator />

      <LanguageSelect showDescription={false} />
    </main>
  )
}
