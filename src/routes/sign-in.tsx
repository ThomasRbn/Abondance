import { createFileRoute, redirect } from "@tanstack/react-router"
import { useServerFn } from "@tanstack/react-start"
import { useId, useState } from "react"
import { signInFn } from "@/auth/auth.functions"
import { PASSWORD_MAX, USERNAME_MAX } from "@/auth/auth.schema"
import { authErrorMessage } from "@/components/auth-error"
import { LanguageSelect } from "@/components/language-select"
import { Button } from "@/components/ui/button"
import {
  Field,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Separator } from "@/components/ui/separator"
import { m } from "@/paraglide/messages"

export const Route = createFileRoute("/sign-in")({
  beforeLoad: ({ context }) => {
    if (!context.auth.hasAccounts) {
      throw redirect({ to: "/setup" })
    }
    if (context.auth.user) {
      throw redirect({ to: "/" })
    }
  },
  head: () => ({ meta: [{ title: `${m.auth_signin_title()} · Abondance` }] }),
  component: SignInPage,
})

function SignInPage() {
  const signIn = useServerFn(signInFn)
  const usernameId = useId()
  const passwordId = useId()

  const [username, setUsername] = useState("")
  const [password, setPassword] = useState("")
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError(null)

    const trimmed = username.trim()
    if (!trimmed || !password) {
      setError(m.auth_error_invalid_credentials())
      return
    }

    setSubmitting(true)
    try {
      const result = await signIn({ data: { username: trimmed, password } })
      if (!result.ok) {
        setError(authErrorMessage(result.error))
        return
      }
      // Full navigation so the user's saved language cookie applies immediately.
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
          {m.auth_signin_title()}
        </h1>
        <p className="text-sm text-muted-foreground">
          {m.auth_signin_description()}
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
              maxLength={USERNAME_MAX}
              required
            />
          </Field>

          <Field>
            <FieldLabel htmlFor={passwordId}>
              {m.auth_password_label()}
            </FieldLabel>
            <Input
              id={passwordId}
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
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
          disabled={submitting || !username.trim() || !password}
        >
          {submitting ? m.auth_submitting() : m.auth_signin_submit()}
        </Button>
      </form>

      <Separator />

      <LanguageSelect showDescription={false} />
    </main>
  )
}
