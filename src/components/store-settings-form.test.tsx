// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { overwriteGetLocale } from "@/paraglide/runtime"
import type { StoreSettings } from "@/store/store.schema"
import { StoreSettingsForm } from "./store-settings-form"

const initial: StoreSettings = {
  store: null,
  priorities: ["price", "brand", "organic"],
  tolerance: 20,
  allowLarger: true,
}
const save = vi.fn<(settings: StoreSettings) => Promise<void>>()
const field = (name: string) => screen.getByLabelText<HTMLInputElement>(name)
const submit = () => screen.getByRole("button", { name: "Save" })

beforeEach(() => {
  overwriteGetLocale(() => "en")
  save.mockReset().mockResolvedValue()
})
afterEach(cleanup)

it("saves the store and the preferences", async () => {
  const user = userEvent.setup()
  render(<StoreSettingsForm initial={initial} save={save} />)
  await user.type(field("Retailer"), "Example Drive")
  await user.type(field("Website address"), "drive.example.com/town")
  await user.selectOptions(field("Slightly too little"), "Never")
  await user.click(field("Take a larger size if it costs less"))
  await user.click(submit())
  expect(await screen.findByText("Saved")).toBeTruthy()
  expect(save).toHaveBeenCalledWith({
    store: { retailer: "Example Drive", url: "https://drive.example.com/town" },
    priorities: ["price", "brand", "organic"],
    tolerance: 0,
    allowLarger: false,
  })
  // As it was saved.
  expect(field("Website address").value).toBe("https://drive.example.com/town")
})

it("swaps two priorities, so that each stays once", async () => {
  const user = userEvent.setup()
  render(<StoreSettingsForm initial={initial} save={save} />)
  await user.selectOptions(field("First"), "Organic")
  expect(["First", "Then", "Last"].map((name) => field(name).value)).toEqual([
    "organic",
    "brand",
    "price",
  ])
  await user.click(submit())
  expect(save.mock.calls[0]?.[0].priorities).toEqual([
    "organic",
    "brand",
    "price",
  ])
})

it("asks for both the retailer and the address, or neither", async () => {
  const user = userEvent.setup()
  const store = { retailer: "Example Drive", url: "https://example.com/" }
  render(<StoreSettingsForm initial={{ ...initial, store }} save={save} />)
  await user.clear(field("Website address"))
  await user.click(submit())
  expect(screen.getByRole("alert").textContent).toMatch(/^Enter the retailer/)
  expect(save).not.toHaveBeenCalled()

  await user.clear(field("Retailer"))
  expect(screen.queryByRole("alert")).toBeNull()
  await user.click(submit())
  expect(save).toHaveBeenCalledWith(initial)
})

it("keeps what was typed when saving fails", async () => {
  const user = userEvent.setup()
  save.mockRejectedValueOnce(new Error("offline"))
  render(<StoreSettingsForm initial={initial} save={save} />)
  await user.type(field("Retailer"), "Example Drive")
  await user.type(field("Website address"), "example.com")
  await user.click(submit())
  expect((await screen.findByRole("alert")).textContent).toMatch(/^Couldn’t/)
  expect(field("Website address").value).toBe("example.com")
  await user.click(submit())
  expect(await screen.findByText("Saved")).toBeTruthy()
})
