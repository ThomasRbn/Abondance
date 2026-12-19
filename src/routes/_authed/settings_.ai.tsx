import { createFileRoute, Link, useRouter } from "@tanstack/react-router"
import { useServerFn } from "@tanstack/react-start"
import {
  deleteProviderFn,
  getAiSettings,
  saveProviderFn,
  saveTaskFn,
  testTaskFn,
} from "@/ai/ai.functions"
import type { AiTask } from "@/ai/names"
import { AiProviders } from "@/components/ai-providers"
import { AiTaskForm } from "@/components/ai-task-form"
import { BackLabel, backLinkClass, EditPage } from "@/components/edit-page"
import { m } from "@/paraglide/messages"

export const Route = createFileRoute("/_authed/settings_/ai")({
  loader: () => getAiSettings(),
  head: () => ({ meta: [{ title: `${m.ai_title()} · Abondance` }] }),
  component: AiSettingsPage,
})

const taskTexts: Record<
  AiTask,
  { title: () => string; testDescription: () => string }
> = {
  read_recipe: {
    title: m.ai_task_read_recipe,
    testDescription: m.ai_test_read_recipe_description,
  },
  choose_product: {
    title: m.ai_task_choose_product,
    testDescription: m.ai_test_choose_product_description,
  },
}

function AiSettingsPage() {
  const router = useRouter()
  const { providers, tasks } = Route.useLoaderData()
  const saveProvider = useServerFn(saveProviderFn)
  const removeProvider = useServerFn(deleteProviderFn)
  const saveTask = useServerFn(saveTaskFn)
  const test = useServerFn(testTaskFn)
  const onChanged = () => router.invalidate({ sync: true })

  return (
    <EditPage
      title={m.ai_title()}
      back={
        <Link to="/settings" className={backLinkClass}>
          <BackLabel>{m.settings_title()}</BackLabel>
        </Link>
      }
    >
      <p className="text-sm text-muted-foreground">{m.ai_description()}</p>
      <section
        aria-labelledby="ai-providers-title"
        className="flex flex-col gap-3 pb-4"
      >
        <h2 id="ai-providers-title" className="text-lg font-semibold">
          {m.ai_providers_title()}
        </h2>
        <AiProviders
          providers={providers}
          actions={{
            save: (input) => saveProvider({ data: input }),
            remove: (id) => removeProvider({ data: { id } }),
            onChanged,
          }}
        />
      </section>
      {providers.length > 0 && (
        <section
          aria-labelledby="ai-tasks-title"
          className="flex flex-col gap-3 pb-12"
        >
          <h2 id="ai-tasks-title" className="text-lg font-semibold">
            {m.ai_tasks_title()}
          </h2>
          {tasks.map(({ task, choice }) => (
            <AiTaskForm
              key={task}
              task={task}
              title={taskTexts[task].title()}
              testDescription={taskTexts[task].testDescription()}
              choice={choice}
              providers={providers}
              actions={{
                save: (input) => saveTask({ data: input }),
                test: (name) => test({ data: { task: name } }),
                onChanged,
              }}
            />
          ))}
        </section>
      )}
    </EditPage>
  )
}
