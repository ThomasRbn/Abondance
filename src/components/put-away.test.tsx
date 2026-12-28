// @vitest-environment happy-dom
import { cleanup, render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { createFormatter } from "@/lib/regional"
import type { Purchase, PutAwayInput } from "@/pantry/pantry.schema"
import { overwriteGetLocale } from "@/paraglide/runtime"
import { PutAway } from "./put-away"

const purchases: Purchase[] = [
  {
    id: "flour",
    name: "Flour",
    product: "White flour",
    amount: { tracking: "exact", quantity: 1, unit: "kg" },
    location: "cupboard",
  },
  {
    id: "milk",
    name: "Milk",
    product: null,
    amount: { tracking: "approximate", level: "full" },
    location: "fridge",
  },
]
const flour = {
  id: "flour",
  outcome: "keep",
  amount: purchases[0]?.amount,
  location: "cupboard",
}
const save = vi.fn(async (_: PutAwayInput) => {})
const show = () =>
  render(
    <PutAway
      purchases={purchases}
      format={createFormatter("en", { region: "FR", currency: "EUR" })}
      onSave={save}
    />
  )
const button = (name: string) => screen.getByRole("button", { name })
const row = (name: string) => within(screen.getByRole("listitem", { name }))

beforeEach(() => {
  overwriteGetLocale(() => "en")
  save.mockReset().mockResolvedValue(undefined)
})
afterEach(cleanup)

it("puts everything away with one tap", async () => {
  const user = userEvent.setup()
  show()
  expect(row("Flour").getByText(/1\skg · Cupboards/)).toBeTruthy()
  expect(row("Flour").getByText("White flour")).toBeTruthy()
  expect(row("Milk").getByText("Full · Fridge")).toBeTruthy()
  await user.click(button("Put away"))
  expect(save).toHaveBeenCalledExactlyOnceWith([
    flour,
    { ...flour, id: "milk", amount: purchases[1]?.amount, location: "fridge" },
  ])
})

it("corrects one, and says that another never came", async () => {
  const user = userEvent.setup()
  show()
  await user.click(row("Flour").getByRole("button"))
  await user.clear(screen.getByLabelText("Quantity"))
  // Opens what has to be corrected.
  await user.click(row("Milk").getByRole("button"))
  await user.selectOptions(
    row("Milk").getByLabelText("What to do"),
    "Not received: buy again"
  )
  await user.click(button("Put away"))
  expect(save).not.toHaveBeenCalled()
  await user.type(row("Flour").getByLabelText("Quantity"), "1,5")
  await user.selectOptions(row("Flour").getByLabelText("Location"), "Freezer")
  await user.click(button("Put away"))
  expect(save).toHaveBeenCalledExactlyOnceWith([
    {
      ...flour,
      location: "freezer",
      amount: { tracking: "exact", quantity: 1.5, unit: "kg" },
    },
    { id: "milk", outcome: "missing" },
  ])
})

it("tracks nothing for those who do not want to, and says when it failed", async () => {
  const user = userEvent.setup()
  show()
  save.mockRejectedValueOnce(new Error("offline"))
  await user.click(button("Track nothing"))
  expect(
    await screen.findByText(/^The action failed|^Couldn|failed/)
  ).toBeTruthy()
  await user.click(button("Track nothing"))
  expect(save).toHaveBeenLastCalledWith([
    { id: "flour", outcome: "ignore" },
    { id: "milk", outcome: "ignore" },
  ])
})
