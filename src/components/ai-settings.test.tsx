// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { Provider, TaskChoice, TestReport } from "@/ai/ai.schema"
import { geminiUrl } from "@/ai/presets"
import { overwriteGetLocale } from "@/paraglide/runtime"
import { AiProviders } from "./ai-providers"
import { AiTaskForm } from "./ai-task-form"

beforeEach(() => overwriteGetLocale(() => "en"))
afterEach(cleanup)

const gemini: Provider = {
  id: "00000000-0000-4000-8000-000000000001",
  name: "Google Gemini",
  url: geminiUrl,
  hasKey: true,
}
const local: Provider = {
  id: "00000000-0000-4000-8000-000000000002",
  name: "Ollama",
  url: "http://192.168.1.10:11434/v1",
  hasKey: false,
}

const button = (name: string) => screen.getByRole("button", { name })
const field = (name: string) => screen.getByLabelText<HTMLInputElement>(name)

describe("AiProviders", () => {
  function show(providers: Provider[]) {
    const actions = {
      save: vi.fn().mockResolvedValue({ ok: true, id: gemini.id }),
      remove: vi.fn().mockResolvedValue(undefined),
      onChanged: vi.fn().mockResolvedValue(undefined),
    }
    render(<AiProviders providers={providers} actions={actions} />)
    return { actions, user: userEvent.setup() }
  }

  it("adds Gemini with nothing but a key", async () => {
    const { actions, user } = show([])
    await user.click(button("Add a service"))
    expect(field("API key").type).toBe("password")
    await user.type(field("API key"), " my-key ")
    await user.click(button("Save the service"))
    expect(actions.save).toHaveBeenCalledExactlyOnceWith({
      id: null,
      name: "Google Gemini",
      url: geminiUrl,
      key: "my-key",
    })
    expect(actions.onChanged).toHaveBeenCalledOnce()
    expect(screen.queryByLabelText("API key")).toBeNull()
  })

  it("asks for the address of a local model", async () => {
    const { actions, user } = show([])
    await user.click(button("Add a service"))
    await user.selectOptions(field("Type"), "local")
    await user.click(button("Save the service"))
    expect(screen.getByRole("alert").textContent).toContain("address")
    expect(actions.save).not.toHaveBeenCalled()
    await user.type(field("Address"), local.url)
    await user.click(button("Save the service"))
    expect(actions.save).toHaveBeenCalledExactlyOnceWith({
      id: null,
      name: "Ollama",
      url: local.url,
      key: null,
    })
  })

  it("keeps the saved key unless another is typed", async () => {
    const { actions, user } = show([gemini])
    actions.save.mockResolvedValueOnce({ ok: false, error: "KEY_NEEDED" })
    await user.click(button("Edit Google Gemini"))
    expect(field("API key").value).toBe("")
    await user.click(button("Save the service"))
    expect(actions.save).toHaveBeenCalledWith(
      expect.objectContaining({ id: gemini.id, key: null })
    )
    expect(screen.getByRole("alert").textContent).toBe(
      "The address has changed: enter the key again."
    )
  })

  it("asks before it deletes a service", async () => {
    const { actions, user } = show([gemini])
    await user.click(button("Delete Google Gemini"))
    expect(actions.remove).not.toHaveBeenCalled()
    await user.click(button("Delete"))
    expect(actions.remove).toHaveBeenCalledExactlyOnceWith(gemini.id)
  })
})

describe("AiTaskForm", () => {
  const chosen: TaskChoice = {
    providerId: gemini.id,
    model: "first",
    fallbackModel: "second",
  }

  function show(choice: TaskChoice | null, providers = [gemini, local]) {
    const actions = {
      save: vi.fn().mockResolvedValue(true),
      test: vi.fn<() => Promise<TestReport>>(),
      onChanged: vi.fn().mockResolvedValue(undefined),
    }
    const element = (next: TaskChoice | null, list: Provider[]) => (
      <AiTaskForm
        task="read_recipe"
        title="Read"
        testDescription="Sample"
        choice={next}
        providers={list}
        actions={actions}
      />
    )
    const { rerender } = render(element(choice, providers))
    return {
      actions,
      user: userEvent.setup(),
      update: (next: TaskChoice | null, list = providers) =>
        rerender(element(next, list)),
    }
  }

  it("suggests models for Gemini, and none for a local service", async () => {
    const { actions, user } = show(null)
    expect(screen.queryByRole("button")).toBeNull()
    await user.selectOptions(field("Service"), gemini.id)
    expect(field("Model").value).toMatch(/^gemini-/)
    await user.selectOptions(field("Service"), local.id)
    expect(field("Model").value).toBe("")
    await user.click(button("Save"))
    expect(screen.getByRole("alert").textContent).toBe("Enter a model.")
    await user.type(field("Model"), "vision")
    await user.click(button("Save"))
    expect(actions.save).toHaveBeenCalledExactlyOnceWith({
      task: "read_recipe",
      choice: { providerId: local.id, model: "vision", fallbackModel: null },
    })
  })

  it("tests what is saved, and says what each model did", async () => {
    const { actions, user } = show(chosen)
    actions.test.mockResolvedValueOnce({
      ok: true,
      results: [
        { model: "first", error: null, detail: null },
        { model: "second", error: "UNKNOWN_MODEL", detail: "No such model" },
      ],
    })
    await user.click(button("Test"))
    const items = screen.getAllByRole("listitem")
    expect(items[0]?.textContent).toBe("first: everything works.")
    expect(items[1]?.textContent).toMatch(/^second: .*No such model$/)
    await user.type(field("Model"), "!")
    expect(screen.queryByRole("button", { name: "Test" })).toBeNull()
    expect(screen.queryByRole("listitem")).toBeNull()
  })

  it("goes back to no AI when its service is deleted", () => {
    const { update } = show(chosen)
    update(null, [local])
    expect(field("Service").value).toBe("")
    expect(screen.queryByRole("button")).toBeNull()
  })
})
