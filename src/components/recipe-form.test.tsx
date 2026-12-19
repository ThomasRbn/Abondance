// @vitest-environment happy-dom
import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { overwriteGetLocale } from "@/paraglide/runtime"
import { emptyDraft, type RecipeDraft } from "@/recipes/draft"
import type { RecipeInput, SaveRecipeResult } from "@/recipes/recipes.schema"
import { RecipeForm } from "./recipe-form"

const save =
  vi.fn<(recipe: RecipeInput, approve: boolean) => Promise<SaveRecipeResult>>()
const onSaved = vi.fn<(id: string, approve: boolean) => Promise<void>>()
let blocker: { shouldBlockFn: () => boolean; enableBeforeUnload: () => boolean }

vi.mock("@tanstack/react-router", () => ({
  useBlocker: (options: typeof blocker) => {
    blocker = options
  },
}))

function setup(
  changes: Partial<RecipeDraft> = {},
  review: { toCheck: string[] } | null = null,
  comparison: React.ComponentProps<typeof RecipeForm>["comparison"] = null
) {
  render(
    <RecipeForm
      initial={{ ...emptyDraft(4), ...changes }}
      appliances={["Four"]}
      ingredients={[
        { name: "Farine", synonyms: [] },
        { name: "Ail", synonyms: ["Gousse d’ail"] },
      ]}
      review={review}
      comparison={comparison}
      save={save}
      onSaved={onSaved}
    />
  )
  return userEvent.setup()
}

const ingredients = (...names: string[]) =>
  names.map((name, index) => ({
    key: index + 1,
    name,
    quantity: "",
    unit: "" as const,
  }))
const names = () =>
  screen.getAllByLabelText<HTMLInputElement>("Nom").map((input) => input.value)
const submit = () => screen.getByRole("button", { name: /Enregistrer/ })
const title = () => screen.getByLabelText<HTMLInputElement>("Titre")

beforeEach(() => {
  overwriteGetLocale(() => "fr")
  save.mockReset()
  save.mockResolvedValue({ ok: true, id: "new-id" })
  onSaved.mockReset()
  onSaved.mockResolvedValue()
})

afterEach(cleanup)

describe("RecipeForm", () => {
  it("saves a recipe typed with the keyboard", async () => {
    const user = setup()
    await user.type(title(), "Crêpes")
    await user.type(screen.getByLabelText("Nom"), "Farine{Enter}Lait")
    expect(names()).toEqual(["Farine", "Lait"])
    const [quantity] = screen.getAllByLabelText("Quantité")
    const [unit] = screen.getAllByLabelText("Unité")
    if (!quantity || !unit) throw new Error("no row")
    await user.type(quantity, "1/2")
    await user.selectOptions(unit, "kg")
    await user.type(screen.getByLabelText("Que faire ?"), "Mélanger.")
    await user.click(
      screen.getByRole("button", { name: "Réglages de l’appareil" })
    )
    await user.type(screen.getByLabelText("Vitesse"), "Turbo")
    await user.type(screen.getByLabelText("Secondes"), "10")
    await user.click(submit())

    expect(save).toHaveBeenCalledExactlyOnceWith(
      {
        title: "Crêpes",
        servings: 4,
        duration: null,
        appliance: null,
        source: null,
        notes: null,
        ingredients: [
          { name: "Farine", quantity: 0.5, unit: "kg" },
          { name: "Lait", quantity: null, unit: null },
        ],
        steps: [
          {
            text: "Mélanger.",
            appliance: null,
            temperature: null,
            speed: "Turbo",
            duration: 10,
            program: null,
          },
        ],
      },
      false
    )
    expect(onSaved).toHaveBeenCalledExactlyOnceWith("new-id", false)
  })

  it("shows what is wrong, goes to the first error, and clears it once fixed", async () => {
    const user = setup()
    await user.click(submit())
    expect(save).not.toHaveBeenCalled()
    expect(screen.getByText("Donnez un titre à la recette.")).toBeTruthy()
    await waitFor(() => expect(document.activeElement).toBe(title()))
    expect(title().getAttribute("aria-describedby")).toBe("recipe-title-error")
    await user.type(title(), "Soupe")
    expect(screen.queryByText("Donnez un titre à la recette.")).toBeNull()
    expect(title().getAttribute("aria-invalid")).toBeNull()
  })

  it("opens the settings that hold an error", async () => {
    const user = setup({ title: "Soupe" })
    const toggle = screen.getByRole("button", {
      name: "Réglages de l’appareil",
    })
    await user.type(screen.getByLabelText("Que faire ?"), "Cuire")
    await user.click(toggle)
    await user.type(screen.getByLabelText("Température (°C)"), "999")
    await user.click(toggle)
    expect(toggle.getAttribute("aria-expanded")).toBe("false")
    await user.click(submit())
    expect(toggle.getAttribute("aria-expanded")).toBe("true")
    expect(screen.getByText("Indiquez un nombre entre 1 et 500.")).toBeTruthy()
  })

  it("reorders rows, keeping the focus on a button that works", async () => {
    const user = setup({ ingredients: ingredients("A", "B", "C") })
    const button = (name: RegExp) => screen.getByRole("button", { name })
    await user.click(button(/Descendre.*Ingrédient 1/))
    expect(names()).toEqual(["B", "A", "C"])
    await user.keyboard("{Enter}")
    expect(names()).toEqual(["B", "C", "A"])
    expect(document.activeElement).toBe(button(/Monter.*Ingrédient 3/))
    expect(button(/Monter.*Ingrédient 1/)).toHaveProperty("disabled", true)
  })

  it("brings back a removed row where it was", async () => {
    const user = setup({ ingredients: ingredients("A", "B", "C") })
    await user.click(
      screen.getByRole("button", { name: /Retirer.*Ingrédient 2/ })
    )
    expect(names()).toEqual(["A", "C"])
    await user.click(screen.getByRole("button", { name: "Annuler" }))
    expect(names()).toEqual(["A", "B", "C"])
    expect(screen.queryByText("Ingrédient retiré.")).toBeNull()
  })

  it("does not offer to undo the removal of an empty row", async () => {
    const user = setup()
    await user.click(screen.getByRole("button", { name: /Retirer.*Étape 1/ }))
    expect(screen.queryByText("Étape retirée.")).toBeNull()
  })

  it("keeps what was typed when saving fails, and can try again", async () => {
    save.mockRejectedValueOnce(new Error("Network error"))
    const user = setup({ title: "Soupe" })
    await user.click(submit())
    expect(await screen.findByText(/L’enregistrement a échoué/)).toBeTruthy()
    expect(title().value).toBe("Soupe")
    await user.click(submit())
    expect(onSaved).toHaveBeenCalledOnce()
  })

  it.each([
    ["CHANGED", /modifié cette recette entre-temps/],
    ["DELETED", /supprimé cette recette entre-temps/],
  ] as const)("explains a recipe %s by someone else", async (error, text) => {
    save.mockResolvedValue({ ok: false, error })
    const user = setup({ title: "Soupe" })
    await user.click(submit())
    expect(await screen.findByText(text)).toBeTruthy()
    expect(onSaved).not.toHaveBeenCalled()
  })

  it("saves once when tapped twice", async () => {
    let finish: (result: SaveRecipeResult) => void = () => {}
    save.mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = resolve
        })
    )
    const user = setup({ title: "Soupe" })
    await user.dblClick(submit())
    expect(
      screen.getByRole("button", { name: "Enregistrement…" })
    ).toHaveProperty("disabled", true)
    finish({ ok: true, id: "new-id" })
    await waitFor(() => expect(onSaved).toHaveBeenCalledOnce())
    expect(save).toHaveBeenCalledOnce()
  })

  it("asks before leaving only when something was typed", async () => {
    const confirm = vi.fn(() => false)
    vi.stubGlobal("confirm", confirm)
    const user = setup()
    expect(blocker.shouldBlockFn()).toBe(false)
    expect(confirm).not.toHaveBeenCalled()
    await user.type(title(), "S")
    expect(blocker.enableBeforeUnload()).toBe(true)
    expect(blocker.shouldBlockFn()).toBe(true)
    confirm.mockReturnValue(true)
    expect(blocker.shouldBlockFn()).toBe(false)
    vi.unstubAllGlobals()
  })

  it("approves a recipe, or saves it for later", async () => {
    const user = setup({ title: "Flan" }, { toCheck: [] })
    await user.click(screen.getByRole("button", { name: "Finir plus tard" }))
    expect(save.mock.lastCall?.[1]).toBe(false)
    expect(onSaved).toHaveBeenLastCalledWith("new-id", false)
    cleanup()
    const again = setup({ title: "Flan" }, { toCheck: [] })
    await again.click(screen.getByRole("button", { name: "Approuver" }))
    expect(save.mock.lastCall?.[1]).toBe(true)
    expect(onSaved).toHaveBeenLastCalledWith("new-id", true)
  })

  it("suggests the known ingredient that a name could be", async () => {
    const rows = ingredients("Farines", "ails frais", "Curry", "gousse d'ail")
    const user = setup({ ingredients: rows }, { toCheck: [] })
    expect(screen.getAllByText("Nouvel ingrédient.")).toHaveLength(2)
    await user.click(screen.getByRole("button", { name: /^Utiliser/ }))
    expect(names()).toEqual(["Farines", "Ail", "Curry", "gousse d'ail"])
    expect(screen.getAllByText("Nouvel ingrédient.")).toHaveLength(1)
  })

  it("says nothing of new ingredients outside a review", () => {
    setup({ ingredients: ingredients("Curry") })
    expect(screen.queryByText("Nouvel ingrédient.")).toBeNull()
  })

  it("highlights suspicious values until they are corrected", async () => {
    const rows = ingredients("Sel", "Curry").map((row) => ({
      ...row,
      quantity: row.name === "Sel" ? "5" : "1",
      unit: row.name === "Sel" ? ("kg" as const) : ("" as const),
    }))
    const user = setup(
      { title: "Flan", ingredients: rows },
      { toCheck: ["Curry : 1 sachet"] }
    )
    const [salt] = screen.getAllByLabelText<HTMLInputElement>("Quantité")
    const unit = screen.getAllByLabelText<HTMLSelectElement>("Unité")[1]
    if (!salt || !unit) throw new Error("no row")
    const reasonOf = (field: HTMLElement) =>
      document.getElementById(field.getAttribute("aria-describedby") ?? "")
        ?.textContent
    expect(reasonOf(salt)).toBe("Valeur inhabituelle.")
    expect(reasonOf(unit)).toContain("1 sachet")

    // Goes round the fields, as some may be right.
    const next = screen.getByRole("button", { name: "2 valeurs à vérifier" })
    for (const field of [salt, unit, salt]) {
      await user.click(next)
      expect(document.activeElement).toBe(field)
    }
    await user.clear(salt)
    await user.type(salt, "0,01")
    expect(salt.dataset.suspicious).toBeUndefined()
    await user.selectOptions(unit, "g")
    expect(screen.queryByRole("button", { name: /à vérifier/ })).toBeNull()
  })

  it("approves a recipe with suspicious values", async () => {
    const rows = ingredients("Sel").map((row) => ({
      ...row,
      quantity: "5",
      unit: "kg" as const,
    }))
    const user = setup({ title: "Flan", ingredients: rows }, { toCheck: [] })
    await user.click(screen.getByRole("button", { name: "Approuver" }))
    expect(save).toHaveBeenCalledOnce()
  })

  it("shows an error rather than a doubt about the same field", async () => {
    const rows = ingredients("Farine").map((row) => ({
      ...row,
      unit: "g" as const,
    }))
    const user = setup({ title: "Flan", ingredients: rows }, { toCheck: [] })
    expect(screen.getByText("Quantité absente.")).toBeTruthy()
    await user.click(screen.getByRole("button", { name: "Approuver" }))
    expect(screen.queryByText("Quantité absente.")).toBeNull()
    expect(screen.getByLabelText("Quantité").getAttribute("aria-invalid")).toBe(
      "true"
    )
    // Nor does it count: there would be nothing to go to.
    expect(screen.queryByRole("button", { name: /à vérifier/ })).toBeNull()
  })

  it("highlights nothing outside a review", () => {
    setup({ ingredients: ingredients("Farine") })
    expect(document.querySelector("[data-suspicious]")).toBeNull()
  })
})

describe("a second reading", () => {
  const close = vi.fn()
  const rows = (...items: [name: string, quantity: string][]) =>
    ingredients(...items.map(([name]) => name)).map((row, index) => ({
      ...row,
      quantity: items[index]?.[1] ?? "",
    }))
  function compare(toCheck: string[] = []) {
    close.mockReset()
    return setup(
      {
        title: "Ma salade",
        notes: "Sans sel",
        ingredients: rows(["Farine", "2"], ["Ail", "1"]),
      },
      { toCheck: [] },
      {
        reading: {
          ...emptyDraft(6),
          title: "Salade",
          ingredients: rows(["farine", "3"], ["Ail", "1"], ["Lait", "4"]),
          steps: [],
        },
        model: "better-model",
        toCheck,
        close,
      }
    )
  }
  const section = () => screen.getByRole("region", { name: "Nouvelle lecture" })
  const differences = () =>
    within(section())
      .queryAllByRole("listitem")
      .map((row) => row.textContent)
  const quantities = () =>
    screen
      .getAllByLabelText<HTMLInputElement>("Quantité")
      .map((input) => input.value)

  it("changes nothing on its own", async () => {
    const user = compare(["Mot flou"])
    expect(section().textContent).toContain("better-model")
    expect(section().textContent).toContain("Mot flou")
    // After the one it is not sure of.
    expect(differences().slice(1)).toHaveLength(4)
    expect(title().value).toBe("Ma salade")
    expect(blocker.shouldBlockFn()).toBe(false)
    await user.click(screen.getByRole("button", { name: "Approuver" }))
    expect(save.mock.calls[0]?.[0]).toMatchObject({ title: "Ma salade" })
  })

  it("takes one difference, then undoes it", async () => {
    const user = compare()
    await user.click(screen.getByRole("button", { name: "Reprendre : Farine" }))
    expect(quantities()).toEqual(["3", "1"])
    // The other corrections stay, and the next one is at hand.
    expect(title().value).toBe("Ma salade")
    expect(differences()).toHaveLength(3)
    expect(document.activeElement?.textContent).toBe("Nouvelle lecture")
    await user.click(within(section()).getByRole("button", { name: "Annuler" }))
    expect(quantities()).toEqual(["2", "1"])
    expect(differences()).toHaveLength(4)
  })

  it("compares with what is being typed", async () => {
    const user = compare()
    await user.clear(title())
    await user.type(title(), "Salade")
    expect(differences().join()).not.toContain("Ma salade")
    expect(differences()).toHaveLength(3)
  })

  it("takes everything but what the reading does not have", async () => {
    const user = compare()
    await user.click(screen.getByRole("button", { name: "Tout reprendre" }))
    expect(title().value).toBe("Salade")
    expect(names()).toEqual(["Farine", "Ail", "Lait"])
    expect(quantities()).toEqual(["3", "1", "4"])
    expect(screen.getByLabelText<HTMLTextAreaElement>("Notes").value).toBe(
      "Sans sel"
    )
    expect(differences()).toEqual([])
    expect(section().textContent).toContain("a lu la même chose")
    // Typing after that can no longer be undone by accident.
    await user.type(title(), " !")
    expect(
      within(section()).queryByRole("button", { name: "Annuler" })
    ).toBeNull()
  })

  it("can be closed", async () => {
    const user = compare()
    await user.click(
      screen.getByRole("button", { name: "Fermer la comparaison" })
    )
    expect(close).toHaveBeenCalledOnce()
  })
})
