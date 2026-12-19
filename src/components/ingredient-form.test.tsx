// @vitest-environment happy-dom
import { cleanup, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { emptyDraft, type IngredientDraft } from "@/ingredients/draft"
import type {
  IngredientInput,
  SaveIngredientResult,
} from "@/ingredients/ingredients.schema"
import { overwriteGetLocale } from "@/paraglide/runtime"
import { IngredientForm } from "./ingredient-form"

const save =
  vi.fn<(ingredient: IngredientInput) => Promise<SaveIngredientResult>>()
const onSaved = vi.fn<() => Promise<void>>()
const onDirtyChange = vi.fn<(dirty: boolean) => void>()
let blocker: { shouldBlockFn: () => boolean; enableBeforeUnload: () => boolean }

vi.mock("@tanstack/react-router", () => ({
  useBlocker: (options: typeof blocker) => {
    blocker = options
  },
}))

function setup(changes: Partial<IngredientDraft> = {}) {
  render(
    <IngredientForm
      initial={{ ...emptyDraft, ...changes }}
      save={save}
      onSaved={onSaved}
      onDirtyChange={onDirtyChange}
    />
  )
  return userEvent.setup()
}

const name = () => screen.getByLabelText<HTMLInputElement>("Nom")
const synonym = () => screen.getByLabelText<HTMLInputElement>("Ajouter un nom")
const piece = () => screen.getByLabelText("Une pièce pèse (g)")
const submit = () => screen.getByRole("button", { name: /Enregistrer/ })

beforeEach(() => {
  overwriteGetLocale(() => "fr")
  save.mockReset()
  save.mockResolvedValue({ ok: true, id: "new-id" })
  onSaved.mockReset()
  onSaved.mockResolvedValue()
  onDirtyChange.mockReset()
})

afterEach(cleanup)

describe("IngredientForm", () => {
  it("saves what is typed, with the synonym left in its field", async () => {
    const user = setup()
    await user.type(name(), "Oignon")
    await user.selectOptions(screen.getByLabelText("Rayon"), "produce")
    await user.type(synonym(), "Cive{Enter}")
    expect(save).not.toHaveBeenCalled()
    expect(synonym().value).toBe("")
    await user.type(synonym(), "Oignon jaune")
    await user.type(piece(), "92,5")
    await user.click(screen.getByRole("checkbox", { name: "Produit de base" }))
    await user.click(submit())
    expect(save).toHaveBeenCalledWith({
      name: "Oignon",
      aisle: "produce",
      staple: true,
      synonyms: ["Cive", "Oignon jaune"],
      pieceGrams: 92.5,
      gramsPer100Ml: null,
    })
    expect(onSaved).toHaveBeenCalledOnce()
  })

  it("removes a synonym and keeps the focus in the form", async () => {
    const user = setup({ name: "Oignon", synonyms: ["Cive", "Échalote"] })
    await user.click(screen.getByRole("button", { name: "Retirer Cive" }))
    expect(document.activeElement).toBe(synonym())
    await user.click(submit())
    expect(save.mock.calls[0]?.[0].synonyms).toEqual(["Échalote"])
  })

  it("points at the first error, then lets it be fixed", async () => {
    const user = setup()
    await user.type(piece(), "lourd")
    await user.click(submit())
    expect(save).not.toHaveBeenCalled()
    await waitFor(() => expect(document.activeElement).toBe(name()))
    expect(screen.getByText("Indiquez un nom.")).toBeTruthy()
    await user.type(name(), "Riz")
    expect(screen.queryByText("Indiquez un nom.")).toBeNull()
    expect(piece().getAttribute("aria-invalid")).toBe("true")
  })

  it.each([
    [{ ok: false, error: "CHANGED" }, /modifié cet ingrédient/],
    [{ ok: false, error: "DELETED" }, /n’existe plus/],
    [
      { ok: false, error: "NAME_TAKEN", name: "Cive", owner: "Oignon" },
      /Cive.*appartient déjà à.*Oignon/,
    ],
  ] as [SaveIngredientResult, RegExp][])(
    "explains a refusal and keeps the text: %j",
    async (answer, message) => {
      save.mockResolvedValue(answer)
      const user = setup()
      await user.type(name(), "Cive")
      await user.click(submit())
      expect(await screen.findByText(message)).toBeTruthy()
      expect(name().value).toBe("Cive")
      expect(onSaved).not.toHaveBeenCalled()
    }
  )

  it("can be saved again after a failure", async () => {
    save.mockRejectedValueOnce(new Error("offline"))
    const user = setup({ name: "Riz" })
    await user.click(submit())
    expect(await screen.findByText(/L’enregistrement a échoué/)).toBeTruthy()
    await user.click(submit())
    expect(onSaved).toHaveBeenCalledOnce()
  })

  it("only holds back when something would be lost", async () => {
    const confirm = vi.fn(() => false)
    vi.stubGlobal("confirm", confirm)
    const user = setup({ name: "Riz" })
    expect(blocker.shouldBlockFn()).toBe(false)
    await user.type(synonym(), "B")
    expect(onDirtyChange).toHaveBeenLastCalledWith(true)
    expect(blocker.shouldBlockFn()).toBe(true)
    expect(blocker.enableBeforeUnload()).toBe(true)
    await user.clear(synonym())
    expect(onDirtyChange).toHaveBeenLastCalledWith(false)
    expect(confirm).toHaveBeenCalledOnce()
    vi.unstubAllGlobals()
  })
})
