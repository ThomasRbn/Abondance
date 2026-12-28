// @vitest-environment happy-dom
import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { act } from "react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { createFormatter } from "@/lib/regional"
import type { ScanResult } from "@/pantry/pantry.schema"
import { m } from "@/paraglide/messages"
import { overwriteGetLocale } from "@/paraglide/runtime"
import { type ScanActions, ScanSession } from "./scan-session"

const code = "3017620422003"
let movement = 0
const added = (name: string): ScanResult => ({
  status: "added",
  name,
  amount: { tracking: "exact", quantity: 500, unit: "g" },
  movement: ++movement,
})
const unknown = (
  reason: Extract<ScanResult, { status: "unknown" }>["reason"] = "not_found"
): ScanResult => ({ status: "unknown", reason })
const actions = {
  scan: vi.fn<ScanActions["scan"]>(),
  link: vi.fn<ScanActions["link"]>(),
  undo: vi.fn<ScanActions["undo"]>(),
}
let pass: (code: string) => void = () => {}
const show = () =>
  render(
    <ScanSession
      names={["Rice"]}
      format={createFormatter("en", { region: "FR", currency: "EUR" })}
      actions={actions}
      camera={(onCode) => {
        pass = onCode
        return null
      }}
    />
  )
const film = (...codes: string[]) =>
  act(async () => {
    for (const code of codes) pass(code)
  })
const rows = () => screen.queryAllByRole("listitem")
const button = (name: string) => screen.getByRole("button", { name })

beforeEach(() => {
  overwriteGetLocale(() => "en")
  movement = 0
  for (const action of Object.values(actions)) action.mockReset()
  actions.undo.mockResolvedValue(true)
})
afterEach(cleanup)

it("adds what passes, the last one first, and undoes it", async () => {
  const user = userEvent.setup()
  actions.scan.mockResolvedValueOnce(added("Rice"))
  actions.scan.mockResolvedValueOnce(added("Milk"))
  show()
  await film(code)
  await film("96385074")
  expect(rows().map((row) => row.textContent)).toEqual([
    expect.stringMatching(/^Milk500\sg/),
    expect.stringMatching(/^Rice500\sg/),
  ])
  expect(screen.getByRole("status").textContent).toContain("Milk")
  await user.click(button("Undo: Milk"))
  expect(actions.undo).toHaveBeenCalledWith(2)
  expect(rows()).toHaveLength(1)
})

it("goes on while a product is looked for", async () => {
  let answer: (result: ScanResult) => void = () => {}
  actions.scan.mockReturnValueOnce(
    new Promise((resolve) => {
      answer = resolve
    })
  )
  actions.scan.mockResolvedValueOnce(added("Milk"))
  show()
  await film(code, "96385074")
  expect(rows()[0]?.textContent).toContain("Milk")
  expect(rows()[1]?.textContent).toContain("Looking for the product")
  await act(async () => answer(added("Rice")))
  expect(rows()[1]?.textContent).toContain("Rice")
})

it("asks once about a code that was scanned twice", async () => {
  const user = userEvent.setup()
  actions.scan.mockResolvedValue(unknown())
  show()
  await film(code)
  await film(code)
  const [form] = screen.getAllByRole("form", { name: `Put away: ${code}` })
  if (!form) throw new Error("no form")
  await user.click(within(form).getByRole("button", { name: "Put away" }))
  expect(actions.link).not.toHaveBeenCalled()
  actions.link.mockResolvedValue(added("Rice"))
  actions.scan.mockResolvedValue(added("Rice"))
  await user.type(within(form).getByLabelText("Product"), "Rice")
  await user.click(within(form).getByRole("button", { name: "Put away" }))
  expect(actions.link).toHaveBeenCalledExactlyOnceWith({
    code,
    name: "Rice",
    quantity: null,
    unit: null,
    movement: null,
  })
  await waitFor(() =>
    expect(screen.getAllByRole("button", { name: "Undo: Rice" })).toHaveLength(
      2
    )
  )
})

it("corrects what was taken for something else", async () => {
  const user = userEvent.setup()
  actions.scan.mockResolvedValue(added("Rice"))
  actions.link.mockResolvedValue(null)
  show()
  await film(code)
  await user.click(button("Correct: Rice"))
  const name = screen.getByLabelText("Product")
  await user.clear(name)
  await user.type(name, "Round rice")
  await user.click(button("Put away"))
  expect(actions.link).toHaveBeenCalledWith({
    code,
    name: "Round rice",
    quantity: 500,
    unit: "g",
    movement: 1,
  })
  // Used in the meantime.
  expect(rows()).toHaveLength(0)
  expect(screen.getByRole("status").textContent).toContain(
    "has changed since in the pantry"
  )
})

it("tries again when the network or the service failed", async () => {
  const user = userEvent.setup()
  actions.scan.mockRejectedValueOnce(new Error("offline"))
  show()
  await film(code)
  expect(rows()[0]?.textContent).toContain("was not saved")
  actions.scan.mockResolvedValueOnce(unknown("unavailable"))
  await user.click(button(`Try again (${code})`))
  expect(rows()[0]?.textContent).toContain("does not answer")
  actions.scan.mockResolvedValueOnce(added("Rice"))
  await user.click(button(`Try again (${code})`))
  expect(rows()[0]?.textContent).toContain("Rice")
  actions.undo.mockRejectedValueOnce(new Error("offline"))
  await user.click(button("Undo: Rice"))
  expect(rows()).toHaveLength(1)
  expect(screen.getByRole("alert").textContent).toBe(m.week_failed())
})

it("takes a typed code, and says when it is wrong", async () => {
  const user = userEvent.setup()
  actions.scan.mockResolvedValue(unknown("store"))
  show()
  const field = screen.getByLabelText("Code under the bars")
  await user.type(field, "3017620422004{Enter}")
  expect(actions.scan).not.toHaveBeenCalled()
  expect(field.getAttribute("aria-invalid")).toBe("true")
  await user.clear(field)
  await user.type(field, "2000000000008{Enter}")
  expect(actions.scan).toHaveBeenCalledWith("2000000000008")
  expect(rows()[0]?.textContent).toContain("will not be remembered")
  await user.click(button("Ignore: 2000000000008"))
  expect(rows()).toHaveLength(0)
})
