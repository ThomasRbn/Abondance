// @vitest-environment happy-dom
import { act, cleanup, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { RegionalSettings } from "@/lib/regional"
import { overwriteGetLocale } from "@/paraglide/runtime"
import { RegionalSettingsForm } from "./regional-settings-form"

const save = vi.fn<(input: { data: RegionalSettings }) => Promise<unknown>>()
const invalidate = vi.fn<() => Promise<void>>()

vi.mock("@tanstack/react-router", () => ({
  useRouter: () => ({ invalidate }),
}))
vi.mock("@tanstack/react-start", () => ({
  useServerFn: () => save,
}))
vi.mock("@/settings/settings.functions", () => ({
  updateRegionalSettings: {},
}))

/** A save the test finishes when it wants, to control the order of answers. */
function pendingSave() {
  let resolve: () => void = () => {}
  let reject: (error: Error) => void = () => {}
  const promise = new Promise<unknown>((ok, fail) => {
    resolve = () => ok({})
    reject = fail
  })
  save.mockImplementationOnce(() => promise)
  return {
    succeed: () => act(async () => resolve()),
    fail: () => act(async () => reject(new Error("Network error"))),
  }
}

const regions = [
  { code: "BE", name: "Belgique" },
  { code: "CH", name: "Suisse" },
  { code: "FR", name: "France" },
  { code: "US", name: "États-Unis" },
]
const currencies = [
  { code: "CHF", name: "Franc suisse" },
  { code: "EUR", name: "Euro" },
  { code: "USD", name: "Dollar des États-Unis" },
]

function setup(initial: RegionalSettings = { region: "FR", currency: "EUR" }) {
  const user = userEvent.setup()
  render(
    <RegionalSettingsForm
      initial={initial}
      regions={regions}
      currencies={currencies}
      preview="jeudi 24 décembre 2026 · 1 234,50 €"
    />
  )
  const region = screen.getByLabelText<HTMLSelectElement>("Pays ou région")
  const currency = screen.getByLabelText<HTMLSelectElement>("Devise")
  const status = () =>
    region.closest("[data-slot=field-group]")?.querySelector("[aria-live]")
      ?.textContent ?? ""
  return {
    user,
    region,
    currency,
    status,
    chooseRegion: (code: string) => user.selectOptions(region, code),
    chooseCurrency: (code: string) => user.selectOptions(currency, code),
  }
}

beforeEach(() => {
  overwriteGetLocale(() => "fr")
  save.mockReset()
  invalidate.mockReset()
  invalidate.mockResolvedValue()
})

afterEach(cleanup)

describe("RegionalSettingsForm", () => {
  it("shows the saved values and the preview", () => {
    const form = setup({ region: "CH", currency: "CHF" })
    expect(form.region.value).toBe("CH")
    expect(form.currency.value).toBe("CHF")
    expect(screen.getByText("jeudi 24 décembre 2026 · 1 234,50 €")).toBeTruthy()
    expect(
      screen.getByRole("option", { name: "Franc suisse (CHF)" })
    ).toBeTruthy()
    expect(form.status()).toBe("")
  })

  it("saves a change at once, then reloads the preview", async () => {
    const form = setup()
    const request = pendingSave()
    await form.chooseRegion("BE")

    expect(save).toHaveBeenCalledWith({
      data: { region: "BE", currency: "EUR" },
    })
    expect(form.region.value).toBe("BE")
    expect(form.status()).toBe("Enregistrement…")

    await request.succeed()
    expect(invalidate).toHaveBeenCalledTimes(1)
    expect(invalidate).toHaveBeenCalledWith({ sync: true })
    expect(form.status()).toBe("Enregistré")
  })

  it("sends both values with each change", async () => {
    const form = setup()
    save.mockResolvedValue({})
    await form.chooseRegion("CH")
    await form.chooseCurrency("CHF")
    expect(save.mock.calls.map(([input]) => input.data)).toEqual([
      { region: "CH", currency: "EUR" },
      { region: "CH", currency: "CHF" },
    ])
  })

  it("goes back to the saved values when a save fails", async () => {
    const form = setup()
    const request = pendingSave()
    await form.chooseCurrency("USD")
    expect(form.currency.value).toBe("USD")

    await request.fail()
    expect(form.currency.value).toBe("EUR")
    expect(form.status()).toMatch(/Impossible d’enregistrer/)
    expect(invalidate).not.toHaveBeenCalled()
  })

  it("announces the outcome in a polite live region", async () => {
    const form = setup()
    save.mockRejectedValueOnce(new Error("500"))
    await form.chooseRegion("US")
    expect(form.status()).toMatch(/Impossible/)
    expect(
      screen
        .getByText(/Impossible/)
        .closest("[aria-live]")
        ?.getAttribute("aria-live")
    ).toBe("polite")
  })

  it("saves overlapping changes one after another, in order", async () => {
    const form = setup()
    const first = pendingSave()
    const second = pendingSave()
    await form.chooseRegion("BE")
    await form.chooseRegion("CH")

    // The second save waits for the first to answer.
    expect(save).toHaveBeenCalledTimes(1)
    await first.succeed()
    expect(save).toHaveBeenCalledTimes(2)
    expect(save.mock.calls[1]?.[0].data.region).toBe("CH")

    await second.succeed()
    expect(form.region.value).toBe("CH")
    expect(form.status()).toBe("Enregistré")
  })

  it("lets only the latest change report its outcome", async () => {
    const form = setup()
    const first = pendingSave()
    const second = pendingSave()
    await form.chooseRegion("BE")
    await form.chooseRegion("CH")

    await first.succeed()
    // The first save is done, but the second is still running.
    expect(form.status()).toBe("Enregistrement…")
    expect(invalidate).not.toHaveBeenCalled()

    await second.succeed()
    expect(form.status()).toBe("Enregistré")
    expect(invalidate).toHaveBeenCalledTimes(1)
  })

  it("does not report an old failure for a newer change", async () => {
    const form = setup()
    const first = pendingSave()
    const second = pendingSave()
    await form.chooseRegion("BE")
    await form.chooseRegion("CH")

    await first.fail()
    expect(form.status()).toBe("Enregistrement…")
    expect(form.region.value).toBe("CH")

    await second.succeed()
    expect(form.region.value).toBe("CH")
    expect(form.status()).toBe("Enregistré")
  })

  it("goes back to the last stored values, not the first ones", async () => {
    const form = setup()
    const first = pendingSave()
    const second = pendingSave()
    await form.chooseRegion("BE")
    await form.chooseRegion("CH")

    await first.succeed()
    await second.fail()
    expect(form.region.value).toBe("BE")
    expect(form.status()).toMatch(/Impossible/)
    // The server holds BE now: the preview must follow, even after a failure.
    expect(invalidate).toHaveBeenCalledTimes(1)
  })

  it("goes back to the start when every save fails", async () => {
    const form = setup()
    save.mockRejectedValue(new Error("offline"))
    await form.chooseRegion("BE")
    await form.chooseCurrency("CHF")
    await form.chooseRegion("US")
    expect(form.region.value).toBe("FR")
    expect(form.currency.value).toBe("EUR")
    expect(invalidate).not.toHaveBeenCalled()
  })

  it("keeps working after a failure", async () => {
    const form = setup()
    save.mockRejectedValueOnce(new Error("offline"))
    await form.chooseRegion("BE")
    save.mockResolvedValueOnce({})
    await form.chooseRegion("CH")
    expect(form.region.value).toBe("CH")
    expect(form.status()).toBe("Enregistré")
  })

  it("reloads once per stored change, never for nothing", async () => {
    const form = setup()
    save.mockResolvedValue({})
    await form.chooseRegion("BE")
    await form.chooseRegion("CH")
    await form.chooseRegion("US")
    expect(invalidate).toHaveBeenCalledTimes(3)
  })

  it("survives a burst of changes", async () => {
    const form = setup()
    const requests = Array.from({ length: 12 }, () => pendingSave())
    const codes = ["BE", "CH", "US", "FR"]
    for (let index = 0; index < requests.length; index++) {
      await form.chooseRegion(codes[index % codes.length] ?? "FR")
    }
    // Answers arrive one by one, some failing.
    for (const [index, request] of requests.entries()) {
      if (index % 3 === 1) await request.fail()
      else await request.succeed()
    }
    expect(save).toHaveBeenCalledTimes(requests.length)
    const sent = save.mock.calls.map(([input]) => input.data.region)
    expect(sent).toEqual(
      requests.map((_, index) => codes[index % codes.length])
    )
    expect(form.region.value).toBe(codes[(requests.length - 1) % codes.length])
    expect(form.status()).toBe("Enregistré")
  })

  it("still says saved when reloading the preview fails", async () => {
    const form = setup()
    save.mockResolvedValueOnce({})
    invalidate.mockRejectedValueOnce(new Error("loader failed"))
    await form.chooseRegion("BE")
    expect(form.region.value).toBe("BE")
    expect(form.status()).toBe("Enregistré")
  })

  it("reloads the stale preview with the next change, even a failed one", async () => {
    const form = setup()
    save.mockResolvedValueOnce({})
    invalidate.mockRejectedValueOnce(new Error("loader failed"))
    await form.chooseRegion("BE")

    save.mockRejectedValueOnce(new Error("offline"))
    await form.chooseRegion("CH")
    expect(form.region.value).toBe("BE")
    expect(invalidate).toHaveBeenCalledTimes(2)
  })

  it("labels both lists", () => {
    setup()
    expect(screen.getAllByRole("combobox")).toHaveLength(2)
  })
})
