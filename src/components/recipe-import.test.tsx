// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { overwriteGetLocale } from "@/paraglide/runtime"
import type { ImportActions } from "@/recipes/transfer"
import { RecipeImport } from "./recipe-import"

let blocker: { enableBeforeUnload: () => boolean }
vi.mock("@tanstack/react-router", () => ({
  useBlocker: (options: typeof blocker) => {
    blocker = options
  },
}))

const save = vi.fn<ImportActions["save"]>()
const onImported = vi.fn<() => Promise<void>>()

beforeEach(() => {
  overwriteGetLocale(() => "fr")
  save.mockReset()
  save.mockResolvedValue({ ok: true, id: "new" })
  onImported.mockReset()
  onImported.mockResolvedValue()
})
afterEach(cleanup)

const recipe = (title: string) => ({
  title,
  servings: 2,
  duration: null,
  appliance: null,
  source: null,
  notes: null,
  ingredients: [],
  steps: [],
})
const exportOf = (recipes: unknown[], version = 1) =>
  JSON.stringify({ format: "abondance-recipes", version, recipes })

async function choose(text: string) {
  const user = userEvent.setup()
  render(
    <RecipeImport
      existing={[
        { id: "a", title: "Flan", version: 3 },
        { id: "b", title: "Pizza", version: 1 },
      ]}
      actions={{
        save,
        sendPhoto: async () => 204,
        removePhoto: async () => {},
      }}
      onImported={onImported}
    />
  )
  await user.upload(
    screen.getByLabelText("Choisir un fichier", { selector: "input" }),
    new File([text], "export.json", { type: "application/json" })
  )
  return user
}
const select = (name: string) =>
  screen.getByRole<HTMLSelectElement>("combobox", { name })
const start = () => screen.getByRole("button", { name: /^Importer|^Import en/ })
const replaced = () => save.mock.calls.map(([request]) => request.replace?.id)

describe("RecipeImport", () => {
  it("imports only new recipes unless told otherwise", async () => {
    const user = await choose(exportOf(["Flan", "Dal", "Pizza"].map(recipe)))
    expect(await screen.findByText(/^Nouvelles.: 1 recette\.$/)).toBeTruthy()
    expect(select("Flan").value).toBe("skip")
    await user.click(start())
    expect(await screen.findByText(/^Importées.: 1 recette\.$/)).toBeTruthy()
    expect(screen.getByText(/^Ignorées.: 2 recettes\.$/)).toBeTruthy()
    expect(save).toHaveBeenCalledOnce()
    expect(save.mock.calls[0]?.[0]).toMatchObject({
      recipe: { title: "Dal" },
      replace: null,
    })
    expect(onImported).toHaveBeenCalledOnce()
    expect(screen.queryByRole("button", { name: /^Importer/ })).toBeNull()
  })

  it("replaces all or some of the recipes already there", async () => {
    const user = await choose(exportOf(["Flan", "Pizza"].map(recipe)))
    await screen.findByText("Pour toutes")
    expect(start().getAttribute("aria-disabled")).toBe("true")
    expect(screen.queryByText(/perdront/)).toBeNull()
    await user.selectOptions(select("Pour toutes"), "replace")
    expect(select("Flan").value).toBe("replace")
    expect(screen.getByText(/perdront/)).toBeTruthy()
    await user.selectOptions(select("Pizza"), "copy")
    expect(select("Pour toutes").value).toBe("")
    await user.click(start())
    await screen.findByText(/^Importées.: 2 recettes\.$/)
    expect(replaced()).toEqual(["a", undefined])
  })

  it("names what could not be read or saved", async () => {
    save.mockRejectedValueOnce(new Error("offline"))
    const user = await choose(
      exportOf([recipe("Dal"), { ...recipe("Abîmée"), servings: -1 }])
    )
    expect(await screen.findByText("Abîmée")).toBeTruthy()
    await user.click(start())
    expect(await screen.findByText(/^Pas importées/)).toBeTruthy()
    expect(screen.getByText("Dal")).toBeTruthy()
  })

  it("shows the progress and warns before leaving", async () => {
    let finish = () => {}
    save.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = () => resolve({ ok: true, id: "new" })
      })
    )
    const user = await choose(exportOf(["Dal", "Riz"].map(recipe)))
    await screen.findByText(/^Nouvelles/)
    expect(blocker.enableBeforeUnload()).toBe(false)
    await user.click(start())
    expect(start().textContent).toBe("Import en cours… 0 sur 2")
    expect(blocker.enableBeforeUnload()).toBe(true)
    await user.click(start())
    finish()
    await screen.findByText(/^Importées.: 2 recettes\.$/)
    expect(save).toHaveBeenCalledTimes(2)
    expect(blocker.enableBeforeUnload()).toBe(false)
  })

  it.each([
    ["is read", (text: string) => Promise.resolve(text)],
    ["fails", () => Promise.reject(new Error("unreadable"))],
  ])("keeps the last file chosen when a slower one %s", async (_, end) => {
    const slow = new File([], "slow.json", { type: "application/json" })
    let finish = () => {}
    slow.text = () =>
      new Promise<void>((resolve) => {
        finish = resolve
      }).then(() => end(exportOf(["Riz", "Dal"].map(recipe))))
    const user = await choose(exportOf([recipe("Dal")]))
    await screen.findByText(/^Nouvelles.: 1 recette\.$/)
    const input = screen.getByLabelText("Choisir un fichier", {
      selector: "input",
    })
    await user.upload(input, slow)
    expect(screen.queryByText(/^Nouvelles/)).toBeNull()
    await user.upload(
      input,
      new File([exportOf([recipe("Soupe")])], "fast.json", {
        type: "application/json",
      })
    )
    await screen.findByText(/^Nouvelles.: 1 recette\.$/)
    finish()
    await new Promise((resolve) => setTimeout(resolve))
    expect(screen.getByText(/^Nouvelles.: 1 recette\.$/)).toBeTruthy()
    expect(screen.queryByText(/n’est pas un export/)).toBeNull()
    await user.click(start())
    await screen.findByText(/^Importées/)
    expect(save.mock.calls.map(([r]) => r.recipe.title)).toEqual(["Soupe"])
  })

  it.each([
    ["{", /n’est pas un export/],
    [exportOf([], 2), /version plus récente/],
    [exportOf([]), /ne contient aucune recette/],
  ])("explains why it refuses %j", async (text, message) => {
    await choose(text)
    expect(await screen.findByText(message)).toBeTruthy()
    expect(screen.queryByRole("button", { name: /^Importer/ })).toBeNull()
  })
})
