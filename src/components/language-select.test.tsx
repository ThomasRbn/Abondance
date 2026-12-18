// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import {
  type Locale,
  overwriteGetLocale,
  overwriteSetLocale,
} from "@/paraglide/runtime"
import { LanguageSelect } from "./language-select"

const setLocale = vi.fn<(locale: Locale) => void>()

beforeEach(() => {
  setLocale.mockReset()
  overwriteGetLocale(() => "fr")
  overwriteSetLocale(setLocale)
})

afterEach(cleanup)

describe("LanguageSelect", () => {
  it("shows the current language", () => {
    render(<LanguageSelect />)
    expect(screen.getByLabelText<HTMLSelectElement>("Langue").value).toBe("fr")
  })

  it("names each language in itself, marked with its language", () => {
    render(<LanguageSelect />)
    const english = screen.getByRole<HTMLOptionElement>("option", {
      name: "English",
    })
    expect(english.lang).toBe("en")
    expect(screen.getByRole("option", { name: "Français" })).toBeTruthy()
  })

  it("switches language when another is chosen", async () => {
    render(<LanguageSelect />)
    await userEvent.selectOptions(screen.getByLabelText("Langue"), "en")
    expect(setLocale).toHaveBeenCalledWith("en")
  })

  it("ignores a value that is not a supported language", async () => {
    render(<LanguageSelect />)
    const select = screen.getByLabelText<HTMLSelectElement>("Langue")
    // A tampered page could add an option.
    const option = document.createElement("option")
    option.value = "xx"
    select.append(option)
    await userEvent.selectOptions(select, "xx")
    expect(setLocale).not.toHaveBeenCalled()
  })

  it("persists to the account before switching when persist is provided", async () => {
    const persist = vi.fn().mockResolvedValue({ language: "en" })
    render(<LanguageSelect persist={persist} />)
    await userEvent.selectOptions(screen.getByLabelText("Langue"), "en")
    expect(persist).toHaveBeenCalledWith("en")
    expect(setLocale).toHaveBeenCalledWith("en")
  })

  it("reverts and shows an error when persisting fails", async () => {
    const persist = vi.fn().mockRejectedValue(new Error("offline"))
    render(<LanguageSelect persist={persist} />)
    await userEvent.selectOptions(screen.getByLabelText("Langue"), "en")
    expect(persist).toHaveBeenCalledWith("en")
    expect(setLocale).not.toHaveBeenCalled()
    expect(screen.getByLabelText<HTMLSelectElement>("Langue").value).toBe("fr")
    expect(screen.getByText(/Impossible d’enregistrer/)).toBeTruthy()
  })
})
