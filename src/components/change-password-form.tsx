import { useServerFn } from "@tanstack/react-start"
import { useId, useState } from "react"
import { changePasswordFn } from "@/auth/auth.functions"
import { PASSWORD_MAX, PASSWORD_MIN } from "@/auth/auth.schema"
import { authErrorMessage } from "@/components/auth-error"
import { Button } from "@/components/ui/button"
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { m } from "@/paraglide/messages"

export function ChangePasswordForm() {
  const changePassword = useServerFn(changePasswordFn)
  const currentId = useId()
  const nextId = useId()
  const confirmId = useId()

  const [currentPassword, setCurrentPassword] = useState("")
  const [newPassword, setNewPassword] = useState("")
  const [confirmPassword, setConfirmPassword] = useState("")
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [updated, setUpdated] = useState(false)

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError(null)
    setUpdated(false)

    if (
      newPassword.length < PASSWORD_MIN ||
      newPassword.length > PASSWORD_MAX
    ) {
      setError(m.auth_error_password_too_short())
      return
    }
    if (newPassword !== confirmPassword) {
      setError(m.auth_error_password_mismatch())
      return
    }

    setSubmitting(true)
    try {
      const result = await changePassword({
        data: { currentPassword, newPassword },
      })
      if (!result.ok) {
        setError(authErrorMessage(result.error))
        return
      }
      setCurrentPassword("")
      setNewPassword("")
      setConfirmPassword("")
      setUpdated(true)
    } catch {
      setError(m.auth_error_generic())
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4" noValidate>
      <h3 className="text-base font-medium">{m.settings_password_title()}</h3>
      <FieldGroup>
        <Field>
          <FieldLabel htmlFor={currentId}>
            {m.settings_current_password_label()}
          </FieldLabel>
          <Input
            id={currentId}
            type="password"
            autoComplete="current-password"
            value={currentPassword}
            onChange={(event) => setCurrentPassword(event.target.value)}
            required
          />
        </Field>

        <Field>
          <FieldLabel htmlFor={nextId}>
            {m.settings_new_password_label()}
          </FieldLabel>
          <Input
            id={nextId}
            type="password"
            autoComplete="new-password"
            value={newPassword}
            onChange={(event) => setNewPassword(event.target.value)}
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
        {updated && (
          <span className="text-muted-foreground">
            {m.settings_password_updated()}
          </span>
        )}
      </div>

      <Button
        type="submit"
        variant="secondary"
        className="h-11 w-full text-sm font-medium"
        disabled={
          submitting || !currentPassword || !newPassword || !confirmPassword
        }
      >
        {submitting ? m.auth_submitting() : m.settings_password_submit()}
      </Button>
    </form>
  )
}
