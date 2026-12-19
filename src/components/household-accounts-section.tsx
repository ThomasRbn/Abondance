import { TrashIcon } from "@phosphor-icons/react"
import { useServerFn } from "@tanstack/react-start"
import { useId, useState } from "react"
import { createAccountFn, deleteAccountFn } from "@/auth/auth.functions"
import {
  PASSWORD_MAX,
  PASSWORD_MIN,
  USERNAME_MAX,
  USERNAME_MIN,
  USERNAME_PATTERN,
} from "@/auth/auth.schema"
import type { HouseholdAccount } from "@/auth/auth.service"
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
import { languageName } from "@/lib/locale"
import { m } from "@/paraglide/messages"
import { forgetList } from "@/shopping/saved-list"

export function HouseholdAccountsSection({
  initialAccounts,
  currentUserId,
}: {
  initialAccounts: HouseholdAccount[]
  currentUserId: string
}) {
  const createAccount = useServerFn(createAccountFn)
  const deleteAccount = useServerFn(deleteAccountFn)

  const usernameId = useId()
  const passwordId = useId()
  const confirmId = useId()

  const [accounts, setAccounts] = useState<HouseholdAccount[]>(initialAccounts)
  const [confirmingDeleteId, setConfirmingDeleteId] = useState<string | null>(
    null
  )
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const [listError, setListError] = useState<string | null>(null)

  const [username, setUsername] = useState("")
  const [password, setPassword] = useState("")
  const [confirmPassword, setConfirmPassword] = useState("")
  const [creating, setCreating] = useState(false)
  const [createError, setCreateError] = useState<string | null>(null)
  const [createdMessage, setCreatedMessage] = useState<string | null>(null)

  const canDelete = accounts.length > 1

  async function handleCreate(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setCreateError(null)
    setCreatedMessage(null)

    const trimmed = username.trim()
    if (
      trimmed.length < USERNAME_MIN ||
      trimmed.length > USERNAME_MAX ||
      !USERNAME_PATTERN.test(trimmed)
    ) {
      setCreateError(m.auth_error_username_invalid())
      return
    }
    if (password.length < PASSWORD_MIN || password.length > PASSWORD_MAX) {
      setCreateError(m.auth_error_password_too_short())
      return
    }
    if (password !== confirmPassword) {
      setCreateError(m.auth_error_password_mismatch())
      return
    }

    setCreating(true)
    try {
      const result = await createAccount({
        data: { username: trimmed, password },
      })
      if (!result.ok) {
        setCreateError(authErrorMessage(result.error))
        return
      }
      setAccounts((prev) => [...prev, result.account])
      setUsername("")
      setPassword("")
      setConfirmPassword("")
      setCreatedMessage(
        m.settings_account_added({ username: result.account.username })
      )
    } catch {
      setCreateError(m.auth_error_generic())
    } finally {
      setCreating(false)
    }
  }

  async function handleDelete(userId: string) {
    setListError(null)
    setDeletingId(userId)
    try {
      const result = await deleteAccount({ data: { userId } })
      if (!result.ok) {
        setListError(authErrorMessage(result.error))
        setConfirmingDeleteId(null)
        return
      }
      if (result.deletedSelf) {
        await forgetList()
        window.location.assign("/sign-in")
        return
      }
      setAccounts((prev) => prev.filter((account) => account.id !== userId))
      setConfirmingDeleteId(null)
    } catch {
      setListError(m.auth_error_generic())
    } finally {
      setDeletingId(null)
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <h3 className="text-base font-medium">{m.settings_accounts_title()}</h3>
        <p className="text-sm text-muted-foreground">
          {m.settings_accounts_description()}
        </p>

        <ul className="flex flex-col gap-2 pt-1">
          {accounts.map((account) => {
            const isSelf = account.id === currentUserId
            const isConfirming = confirmingDeleteId === account.id
            const isDeleting = deletingId === account.id

            return (
              <li
                key={account.id}
                className="flex min-h-14 items-center justify-between gap-3 rounded-2xl bg-muted px-4 py-2.5"
              >
                <div className="flex min-w-0 flex-col">
                  <div className="flex items-center gap-2">
                    <span className="truncate font-medium">
                      {account.username}
                    </span>
                    {isSelf && (
                      <span className="rounded-full bg-secondary px-2 py-0.5 text-xs text-muted-foreground">
                        {m.settings_account_you()}
                      </span>
                    )}
                  </div>
                  {account.language && (
                    <span className="text-xs text-muted-foreground">
                      {languageName(account.language)}
                    </span>
                  )}
                </div>

                {isConfirming ? (
                  <div className="flex shrink-0 items-center gap-1.5">
                    <Button
                      type="button"
                      variant="destructive"
                      size="sm"
                      disabled={isDeleting}
                      onClick={() => void handleDelete(account.id)}
                    >
                      {m.settings_account_delete_confirm()}
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={isDeleting}
                      onClick={() => setConfirmingDeleteId(null)}
                    >
                      {m.settings_account_delete_cancel()}
                    </Button>
                  </div>
                ) : (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={!canDelete || deletingId !== null}
                    onClick={() => {
                      setListError(null)
                      setConfirmingDeleteId(account.id)
                    }}
                    aria-label={`${m.settings_account_delete()} ${account.username}`}
                  >
                    <TrashIcon aria-hidden="true" />
                    {m.settings_account_delete()}
                  </Button>
                )}
              </li>
            )
          })}
        </ul>

        {!canDelete && (
          <p className="text-xs text-muted-foreground">
            {m.settings_account_last_hint()}
          </p>
        )}

        <div aria-live="polite" className="min-h-5 text-sm">
          {listError && <FieldError>{listError}</FieldError>}
        </div>
      </div>

      <form onSubmit={handleCreate} className="flex flex-col gap-4" noValidate>
        <h3 className="text-base font-medium">
          {m.settings_account_add_title()}
        </h3>
        <FieldGroup>
          <Field>
            <FieldLabel htmlFor={usernameId}>
              {m.auth_username_label()}
            </FieldLabel>
            <Input
              id={usernameId}
              type="text"
              autoComplete="off"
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
          {createError && <FieldError>{createError}</FieldError>}
          {createdMessage && (
            <span className="text-muted-foreground">{createdMessage}</span>
          )}
        </div>

        <Button
          type="submit"
          variant="secondary"
          className="h-11 w-full text-sm font-medium"
          disabled={
            creating || !username.trim() || !password || !confirmPassword
          }
        >
          {creating ? m.auth_submitting() : m.settings_account_add_submit()}
        </Button>
      </form>
    </div>
  )
}
