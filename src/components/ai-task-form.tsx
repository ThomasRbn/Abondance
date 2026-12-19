import { CheckCircleIcon, WarningIcon } from "@phosphor-icons/react"
import { useId, useState } from "react"
import {
  type Provider,
  type TaskChoice,
  type TaskInput,
  type TestReport,
  taskInputSchema,
} from "@/ai/ai.schema"
import type { AiTask } from "@/ai/names"
import { suggestedModels } from "@/ai/presets"
import { aiErrorMessage } from "@/components/ai-error"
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

type Status =
  | { step: "idle" | "saving" | "saved" | "testing" }
  | { step: "failed"; message: string }
  | { step: "tested"; report: TestReport }

/** Which service and models do a task, and whether they can. */
export function AiTaskForm({
  task,
  title,
  testDescription,
  choice,
  providers,
  actions,
}: {
  task: AiTask
  title: string
  testDescription: string
  choice: TaskChoice | null
  providers: Provider[]
  actions: {
    /** False when the service is gone. */
    save: (input: TaskInput) => Promise<boolean>
    test: (task: AiTask) => Promise<TestReport>
    /** Reloads the configuration. */
    onChanged: () => Promise<void>
  }
}) {
  const id = useId()
  const [chosenId, setChosenId] = useState(choice?.providerId ?? "")
  const [model, setModel] = useState(choice?.model ?? "")
  const [fallbackModel, setFallbackModel] = useState(
    choice?.fallbackModel ?? ""
  )
  const [status, setStatus] = useState<Status>({ step: "idle" })

  // The chosen one may have been deleted since.
  const providerId = providers.some((provider) => provider.id === chosenId)
    ? chosenId
    : ""
  const busy = status.step === "saving" || status.step === "testing"
  const changed =
    providerId !== (choice?.providerId ?? "") ||
    (providerId !== "" &&
      (model.trim() !== choice?.model ||
        fallbackModel.trim() !== (choice.fallbackModel ?? "")))

  function chooseProvider(next: string) {
    setChosenId(next)
    setStatus({ step: "idle" })
    // Another service has other models.
    const url = providers.find((provider) => provider.id === next)?.url
    const suggested = url === undefined ? undefined : suggestedModels[url]
    const saved = next !== "" && next === choice?.providerId ? choice : null
    setModel(saved?.model ?? suggested?.model ?? "")
    setFallbackModel(
      saved ? (saved.fallbackModel ?? "") : (suggested?.fallbackModel ?? "")
    )
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const input = taskInputSchema.safeParse({
      task,
      choice: providerId
        ? { providerId, model, fallbackModel: fallbackModel.trim() || null }
        : null,
    })
    if (!input.success) {
      setStatus({ step: "failed", message: m.ai_task_error_input() })
      return
    }
    setStatus({ step: "saving" })
    try {
      const ok = await actions.save(input.data)
      await actions.onChanged()
      setStatus(
        ok
          ? { step: "saved" }
          : { step: "failed", message: m.ai_provider_error_deleted() }
      )
    } catch {
      setStatus({ step: "failed", message: m.settings_save_failed() })
    }
  }

  async function handleTest() {
    setStatus({ step: "testing" })
    try {
      setStatus({ step: "tested", report: await actions.test(task) })
    } catch {
      setStatus({ step: "failed", message: m.auth_error_generic() })
    }
  }

  return (
    <form
      noValidate
      aria-labelledby={`${id}-title`}
      className="flex flex-col gap-4 rounded-2xl border border-border-soft bg-card p-4"
      onSubmit={(event) => void handleSubmit(event)}
    >
      <h3 id={`${id}-title`} className="font-semibold">
        {title}
      </h3>
      <FieldGroup>
        <Field>
          <FieldLabel htmlFor={`${id}-provider`}>
            {m.ai_task_provider_label()}
          </FieldLabel>
          <NativeSelect
            id={`${id}-provider`}
            className="w-full"
            value={providerId}
            disabled={busy}
            onChange={(event) => chooseProvider(event.target.value)}
          >
            <NativeSelectOption value="">{m.ai_task_none()}</NativeSelectOption>
            {providers.map((provider) => (
              <NativeSelectOption key={provider.id} value={provider.id}>
                {provider.name}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </Field>
        {providerId && (
          <>
            <Field>
              <FieldLabel htmlFor={`${id}-model`}>
                {m.ai_task_model_label()}
              </FieldLabel>
              <Input
                id={`${id}-model`}
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                maxLength={200}
                value={model}
                disabled={busy}
                onChange={(event) => {
                  setModel(event.target.value)
                  setStatus({ step: "idle" })
                }}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor={`${id}-fallback`}>
                {m.ai_task_fallback_label()}
              </FieldLabel>
              <Input
                id={`${id}-fallback`}
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                maxLength={200}
                value={fallbackModel}
                disabled={busy}
                onChange={(event) => {
                  setFallbackModel(event.target.value)
                  setStatus({ step: "idle" })
                }}
              />
              <FieldDescription>
                {m.ai_task_fallback_description()}
              </FieldDescription>
            </Field>
          </>
        )}
      </FieldGroup>

      {/* Only what is saved can be tested. */}
      {changed ? (
        <Button type="submit" className="h-11" disabled={busy}>
          {m.recipe_edit_save()}
        </Button>
      ) : (
        choice && (
          <div className="flex flex-col gap-2">
            <Button
              type="button"
              variant="secondary"
              className="h-11"
              disabled={busy}
              onClick={() => void handleTest()}
            >
              {m.ai_test()}
            </Button>
            <p className="text-sm text-muted-foreground">{testDescription}</p>
          </div>
        )
      )}

      <div aria-live="polite" className="text-sm empty:hidden">
        {status.step === "saving" && m.settings_saving()}
        {status.step === "saved" && m.settings_saved()}
        {status.step === "testing" && m.ai_testing()}
        {status.step === "failed" && <FieldError>{status.message}</FieldError>}
        {status.step === "tested" && <Report report={status.report} />}
      </div>
    </form>
  )
}

function Report({ report }: { report: TestReport }) {
  if (!report.ok) return <FieldError>{aiErrorMessage(report.error)}</FieldError>
  return (
    <ul className="flex flex-col gap-2">
      {report.results.map(({ model, error, detail }) => (
        <li key={model} className="flex gap-2">
          {error ? (
            <WarningIcon
              aria-hidden="true"
              className="mt-0.5 size-4 shrink-0 text-destructive"
            />
          ) : (
            <CheckCircleIcon
              aria-hidden="true"
              className="mt-0.5 size-4 shrink-0 text-primary"
            />
          )}
          <div className="flex min-w-0 flex-col wrap-anywhere">
            <span>
              {error
                ? m.ai_test_failed({ model, error: aiErrorMessage(error) })
                : m.ai_test_passed({ model })}
            </span>
            {detail && <span className="text-muted-foreground">{detail}</span>}
          </div>
        </li>
      ))}
    </ul>
  )
}
