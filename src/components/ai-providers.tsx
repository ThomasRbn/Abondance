import { PencilSimpleIcon, PlusIcon, TrashIcon } from "@phosphor-icons/react"
import { useId, useState } from "react"
import {
  type Provider,
  type ProviderInput,
  providerInputSchema,
  type SaveProviderResult,
} from "@/ai/ai.schema"
import { type Preset, presets } from "@/ai/presets"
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
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select"
import { m } from "@/paraglide/messages"

type Actions = {
  save: (input: ProviderInput) => Promise<SaveProviderResult>
  remove: (id: string) => Promise<void>
  /** Reloads the configuration. */
  onChanged: () => Promise<void>
}

/** The AI services of the household. A saved key is never shown again. */
export function AiProviders({
  providers,
  actions,
}: {
  providers: Provider[]
  actions: Actions
}) {
  /** The id of the one being edited, or "new". */
  const [editing, setEditing] = useState<string | null>(null)
  const close = () => setEditing(null)

  return (
    <div className="flex flex-col gap-3">
      {providers.length === 0 && editing === null && (
        <p className="text-sm text-muted-foreground">
          {m.ai_providers_empty()}
        </p>
      )}
      <ul className="flex flex-col gap-3 empty:hidden">
        {providers.map((provider) => (
          <li key={provider.id} className="rounded-2xl bg-muted px-4 py-3">
            {editing === provider.id ? (
              <ProviderForm
                provider={provider}
                actions={actions}
                onClose={close}
              />
            ) : (
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 flex-col">
                  <span className="font-medium wrap-anywhere">
                    {provider.name}
                  </span>
                  <span className="text-sm text-muted-foreground">
                    {provider.hasKey
                      ? m.ai_provider_has_key()
                      : m.ai_provider_no_key()}
                  </span>
                </div>
                <div className="flex shrink-0">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="size-11"
                    aria-label={m.ai_provider_edit({ name: provider.name })}
                    onClick={() => setEditing(provider.id)}
                  >
                    <PencilSimpleIcon aria-hidden="true" />
                  </Button>
                  <DeleteProvider provider={provider} actions={actions} />
                </div>
              </div>
            )}
          </li>
        ))}
      </ul>
      {editing === "new" ? (
        <div className="rounded-2xl bg-muted px-4 py-3">
          <ProviderForm provider={null} actions={actions} onClose={close} />
        </div>
      ) : (
        <Button
          type="button"
          variant="secondary"
          className="h-11 w-full"
          onClick={() => setEditing("new")}
        >
          <PlusIcon aria-hidden="true" />
          {m.ai_provider_add()}
        </Button>
      )}
    </div>
  )
}

function ProviderForm({
  provider,
  actions,
  onClose,
}: {
  provider: Provider | null
  actions: Actions
  onClose: () => void
}) {
  const id = useId()
  const [preset, setPreset] = useState<Preset>("gemini")
  const [name, setName] = useState(provider?.name ?? presets.gemini.name)
  const [url, setUrl] = useState(provider?.url ?? presets.gemini.url)
  const [key, setKey] = useState("")
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const input = providerInputSchema.safeParse({
      id: provider?.id ?? null,
      name,
      url: url.trim(),
      key: key.trim() || null,
    })
    if (!input.success) {
      setError(m.ai_provider_error_input())
      return
    }
    setError(null)
    setSaving(true)
    try {
      const result = await actions.save(input.data)
      if (!result.ok) {
        setError(
          result.error === "KEY_NEEDED"
            ? m.ai_provider_error_key_needed()
            : m.ai_provider_error_deleted()
        )
        return
      }
      await actions.onChanged()
      onClose()
    } catch {
      setError(m.settings_save_failed())
    } finally {
      setSaving(false)
    }
  }

  return (
    <form
      noValidate
      autoComplete="off"
      className="flex flex-col gap-4 py-1"
      onSubmit={(event) => void handleSubmit(event)}
    >
      <FieldGroup>
        {!provider && (
          <Field>
            <FieldLabel htmlFor={`${id}-preset`}>
              {m.ai_provider_kind_label()}
            </FieldLabel>
            <NativeSelect
              id={`${id}-preset`}
              className="w-full"
              value={preset}
              onChange={(event) => {
                const next = event.target.value as Preset
                setPreset(next)
                setName(presets[next].name)
                setUrl(presets[next].url)
              }}
            >
              <NativeSelectOption value="gemini">
                {presets.gemini.name}
              </NativeSelectOption>
              <NativeSelectOption value="local">
                {m.ai_provider_kind_local()}
              </NativeSelectOption>
              <NativeSelectOption value="other">
                {m.ai_provider_kind_other()}
              </NativeSelectOption>
            </NativeSelect>
          </Field>
        )}
        <Field>
          <FieldLabel htmlFor={`${id}-name`}>
            {m.ai_provider_name_label()}
          </FieldLabel>
          <Input
            id={`${id}-name`}
            value={name}
            maxLength={100}
            onChange={(event) => setName(event.target.value)}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor={`${id}-url`}>
            {m.ai_provider_url_label()}
          </FieldLabel>
          <Input
            id={`${id}-url`}
            type="url"
            inputMode="url"
            placeholder="http://192.168.1.10:11434/v1"
            value={url}
            maxLength={500}
            onChange={(event) => setUrl(event.target.value)}
          />
          <FieldDescription>{m.ai_provider_url_description()}</FieldDescription>
        </Field>
        <Field>
          <FieldLabel htmlFor={`${id}-key`}>
            {m.ai_provider_key_label()}
          </FieldLabel>
          <Input
            id={`${id}-key`}
            type="password"
            // Browsers ignore "off" here, and would fill in the password.
            autoComplete="new-password"
            value={key}
            maxLength={1000}
            onChange={(event) => setKey(event.target.value)}
          />
          <FieldDescription>
            {provider?.hasKey
              ? m.ai_provider_key_keep()
              : m.ai_provider_key_description()}
          </FieldDescription>
        </Field>
      </FieldGroup>
      <div aria-live="polite" className="text-sm empty:hidden">
        {error && <FieldError>{error}</FieldError>}
      </div>
      <div className="flex gap-2">
        <Button type="submit" className="h-11 flex-1" disabled={saving}>
          {saving ? m.settings_saving() : m.ai_provider_save()}
        </Button>
        <Button
          type="button"
          variant="ghost"
          className="h-11"
          disabled={saving}
          onClick={onClose}
        >
          {m.recipe_delete_cancel()}
        </Button>
      </div>
    </form>
  )
}

function DeleteProvider({
  provider,
  actions,
}: {
  provider: Provider
  actions: Actions
}) {
  const [open, setOpen] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [failed, setFailed] = useState(false)

  async function handleDelete() {
    setDeleting(true)
    setFailed(false)
    try {
      await actions.remove(provider.id)
      await actions.onChanged()
      setOpen(false)
    } catch {
      setFailed(true)
    } finally {
      setDeleting(false)
    }
  }

  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        setFailed(false)
      }}
    >
      <AlertDialogTrigger
        render={
          <Button
            variant="ghost"
            size="icon"
            className="size-11 text-destructive"
            aria-label={`${m.settings_account_delete()} ${provider.name}`}
          />
        }
      >
        <TrashIcon aria-hidden="true" />
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle className="wrap-anywhere">
            {m.ai_provider_delete_title({ name: provider.name })}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {m.ai_provider_delete_description()}
          </AlertDialogDescription>
          <div aria-live="assertive" className="text-sm text-destructive">
            {failed && m.recipe_delete_failed()}
          </div>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel className="h-11" disabled={deleting}>
            {m.recipe_delete_cancel()}
          </AlertDialogCancel>
          <Button
            variant="destructive"
            className="h-11"
            disabled={deleting}
            onClick={() => void handleDelete()}
          >
            {m.recipe_delete_confirm()}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
