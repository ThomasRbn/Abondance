// @vitest-environment happy-dom
import { cleanup, render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import type { CartLine, CartRun } from "@/cart/cart.schema"
import { createFormatter } from "@/lib/regional"
import { overwriteGetLocale } from "@/paraglide/runtime"
import { OnlineCart } from "./online-cart"

const nothing = {
  status: null,
  product: null,
  brand: null,
  size: null,
  count: null,
  price: null,
  url: null,
  reason: null,
}
const need = (position: number, name: string): CartLine => ({
  ...nothing,
  position,
  name,
  amounts: [{ quantity: 1, unit: "kg" }],
  vague: false,
})
const run: CartRun = {
  id: "5b0f3c1e-8f0a-4f59-9a51-0d6a3f1f7a11",
  store: { retailer: "Example Drive", url: "https://example.com/" },
  isDone: false,
  lines: [need(1, "Leek"), need(2, "Oil")],
}
const report = (runId = run.id) =>
  JSON.stringify({
    format: "abondance-cart",
    run: runId,
    lines: [
      { item: 1, status: "added", product: "Leeks", count: 2, price: 1.5 },
    ],
  })
const actions = { start: vi.fn(), save: vi.fn() }
const show = (current: CartRun | null, left = 2) =>
  render(
    <OnlineCart
      run={current}
      settings={{
        store: run.store,
        priorities: ["price", "brand", "organic"],
        tolerance: 20,
        allowLarger: true,
      }}
      left={left}
      currency="EUR"
      format={createFormatter("en", { region: "US", currency: "EUR" })}
      actions={actions}
    />
  )
const button = (name: string) => screen.getByRole("button", { name })
async function paste(user: ReturnType<typeof userEvent.setup>, text: string) {
  await user.click(screen.getByLabelText("Report"))
  await user.paste(text)
  await user.click(button("Read the report"))
}

beforeEach(() => {
  overwriteGetLocale(() => "en")
  actions.start.mockReset().mockResolvedValue(undefined)
  actions.save.mockReset().mockResolvedValue(true)
})
afterEach(cleanup)

it("starts when there is something to buy", async () => {
  const user = userEvent.setup()
  const { unmount } = show(null)
  await user.click(button("Prepare the instructions"))
  expect(actions.start).toHaveBeenCalledTimes(1)
  unmount()
  show(null, 0)
  expect(screen.queryByRole("button")).toBeNull()
  expect(screen.getByText(/^Everything is checked off/)).toBeTruthy()
})

it("copies the instructions, or selects them", async () => {
  const user = userEvent.setup()
  show(run)
  await user.click(button("Copy the instructions"))
  expect(await screen.findByText("Copied")).toBeTruthy()
  expect(await navigator.clipboard.readText()).toContain("1. Leek")

  vi.spyOn(navigator.clipboard, "writeText").mockRejectedValue(new Error("no"))
  await user.click(button("Copy the instructions"))
  expect(await screen.findByText(/^Couldn’t copy/)).toBeTruthy()
})

it("reads a report, has it completed, then saves it", async () => {
  const user = userEvent.setup()
  show(run)
  await paste(user, `Done!\n${report()}`)
  const heading = screen.getByRole("heading", { name: "Check the cart" })
  expect(document.activeElement).toBe(heading)
  expect(screen.getByText("Total: €3.00")).toBeTruthy()

  const oil = screen.getByRole("listitem", { name: "Oil" })
  expect(within(oil).getByText("Not in the report.")).toBeTruthy()
  await user.selectOptions(within(oil).getByRole("combobox"), "Swapped")
  await user.click(button("Save and check off"))
  expect(actions.save).not.toHaveBeenCalled()
  expect(within(oil).getByText("Enter the product and its count.")).toBeTruthy()

  await user.type(within(oil).getByLabelText("Product"), "Olive oil")
  for (const count of ["0", "2,5"]) {
    await user.clear(within(oil).getByLabelText("Count"))
    await user.type(within(oil).getByLabelText("Count"), count)
    expect(within(oil).getByText(/^The count must be a whole/)).toBeTruthy()
  }
  await user.clear(within(oil).getByLabelText("Count"))
  await user.type(within(oil).getByLabelText("Count"), "1")
  expect(screen.getByText(/^Total: at least €3.00/)).toBeTruthy()
  await user.type(within(oil).getByLabelText("Unit price"), "4,25")
  expect(screen.getByText("Total: €7.25")).toBeTruthy()
  await user.click(button("Save and check off"))
  expect(await screen.findByText(/^Saved/)).toBeTruthy()
  expect(actions.save.mock.calls[0]?.[0]).toMatchObject({
    runId: run.id,
    lines: [
      { position: 1, status: "added", product: "Leeks", count: 2, price: 1.5 },
      {
        position: 2,
        status: "substituted",
        product: "Olive oil",
        count: 1,
        price: 4.25,
      },
    ],
  })
  expect(
    screen.getByRole("link", { name: /^Open the website/ }).getAttribute("href")
  ).toBe("https://example.com/")
})

it("keeps no product for an item that is not in the cart", async () => {
  const user = userEvent.setup()
  show(run)
  await paste(user, report())
  const leek = screen.getByRole("listitem", { name: "Leek" })
  await user.selectOptions(within(leek).getByRole("combobox"), "Not found")
  await user.click(button("Save and check off"))
  expect(actions.save.mock.calls[0]?.[0].lines[0]).toMatchObject({
    status: "missing",
    product: null,
    count: null,
  })
})

it("says why a report cannot be read, and keeps it", async () => {
  const user = userEvent.setup()
  show(run)
  await paste(user, "All done!")
  expect(screen.getByRole("alert").textContent).toMatch(/^No report found/)
  await user.clear(screen.getByLabelText("Report"))
  await paste(user, report("other"))
  expect(screen.getByRole("alert").textContent).toMatch(/other instructions/)
  expect(screen.getByLabelText<HTMLTextAreaElement>("Report").value).toBe(
    report("other")
  )
})

it("shows a saved report, and says when it is too late to correct", async () => {
  const user = userEvent.setup()
  const [leek, oil] = run.lines
  if (!leek || !oil) throw new Error("no lines")
  show({
    ...run,
    isDone: true,
    lines: [
      { ...leek, status: "added", product: "Leeks", count: 1, price: 0 },
      { ...oil, status: "missing", reason: "Out of stock" },
    ],
  })
  expect(screen.getByText("Reason given: Out of stock")).toBeTruthy()
  actions.save.mockResolvedValueOnce(false)
  await user.click(button("Save and check off"))
  expect(await screen.findByText(/^Another cart was started/)).toBeTruthy()
  expect(actions.save.mock.calls[0]?.[0].lines[0].price).toBe(0)

  actions.save.mockRejectedValueOnce(new Error("offline"))
  await user.click(button("Save and check off"))
  expect(await screen.findByText(/^Couldn’t save/)).toBeTruthy()
})
