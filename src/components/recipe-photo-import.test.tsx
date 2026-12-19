// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { useState } from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { convertRecipe } from "@/ai/convert"
import { overwriteGetLocale } from "@/paraglide/runtime"
import { type ReadAnswer, ReadFailed } from "@/recipes/photo-import"
import { sampleRecipe } from "@/test/ai"
import { type Page, RecipePhotoImport } from "./recipe-photo-import"

beforeEach(() => overwriteGetLocale(() => "en"))
afterEach(cleanup)

const recipe = convertRecipe(sampleRecipe)
const photo = (name: string) => new File([name], name, { type: "image/jpeg" })
const button = (name: string) => screen.getByRole("button", { name })
const alertText = () => document.querySelector("[aria-live=assertive]")

type Actions = Pick<
  React.ComponentProps<typeof RecipePhotoImport>,
  "prepare" | "read" | "onRead"
>

function Screen(actions: Actions) {
  const [pages, setPages] = useState<Page[]>([])
  return <RecipePhotoImport pages={pages} setPages={setPages} {...actions} />
}

function show(answer: () => Promise<ReadAnswer>) {
  const prepare = vi.fn(
    async (file: File, turns: number) => new Blob([`${file.name}/${turns}`])
  )
  const signals: AbortSignal[] = []
  const read = vi.fn((_: Blob[], signal: AbortSignal) => {
    signals.push(signal)
    return answer()
  })
  const onRead = vi.fn()
  const { unmount } = render(
    <Screen prepare={prepare} read={read} onRead={onRead} />
  )
  const user = userEvent.setup()
  const choose = (...names: string[]) =>
    user.upload(
      screen.getByLabelText("Choose the photos of the recipe"),
      names.map(photo)
    )
  return { user, choose, prepare, read, onRead, unmount, signals }
}

const good = async (): Promise<ReadAnswer> => ({
  ok: true,
  data: recipe,
  model: "good",
})

describe("RecipePhotoImport", () => {
  it("sends the pages in the chosen order, turned", async () => {
    const { user, choose, read, onRead } = show(good)
    expect(button("Read the recipe").hasAttribute("disabled")).toBe(true)
    await choose("a", "b")
    await choose("c")
    await user.click(button("Turn page 1"))
    await user.click(button("Move down: Page 1"))
    await user.click(button("Remove: Page 3"))
    await user.click(button("Read the recipe"))
    const sent = read.mock.calls[0]?.[0] ?? []
    expect(await Promise.all(sent.map((blob) => blob.text()))).toEqual([
      "b/0",
      "a/1",
    ])
    expect(onRead).toHaveBeenCalledExactlyOnceWith(recipe, sent)
  })

  it("comes back upright after four turns", async () => {
    const { user, choose, prepare } = show(good)
    await choose("a")
    for (let turn = 0; turn < 4; turn++) {
      await user.click(button("Turn page 1"))
    }
    await user.click(button("Read the recipe"))
    expect(prepare.mock.calls[0]?.[1]).toBe(0)
  })

  it("takes six pages at most, and says so", async () => {
    const { choose } = show(good)
    await choose("1", "2", "3", "4", "5")
    expect(alertText()?.textContent).toBe("")
    await choose("6", "7")
    expect(screen.getAllByRole("listitem")).toHaveLength(6)
    expect(alertText()?.textContent).toContain("6 pages at most")
    expect(screen.queryByRole("button", { name: "Add a page" })).toBeNull()
  })

  it.each<[string, () => Promise<ReadAnswer>, RegExp]>([
    [
      "the AI is overloaded",
      async () => ({ ok: false, error: "UNAVAILABLE", detail: null }),
      /overloaded/,
    ],
    [
      "the photos weigh too much",
      () => Promise.reject(new ReadFailed(413)),
      /25 MB/,
    ],
    ["a photo is damaged", () => Promise.reject(new ReadFailed(422)), /not a/],
    [
      "the network is down",
      () => Promise.reject(new TypeError()),
      /connection/,
    ],
    [
      "there is no recipe",
      async () => ({
        ok: true,
        model: "good",
        data: { ...recipe, title: null, ingredients: [], steps: [] },
      }),
      /No recipe was found/,
    ],
  ])("keeps the photos when %s", async (_, answer, message) => {
    const { user, choose, read, onRead } = show(answer)
    await choose("a")
    await user.click(button("Read the recipe"))
    expect(alertText()?.textContent).toMatch(message)
    expect(onRead).not.toHaveBeenCalled()
    await user.click(button("Read the recipe"))
    expect(read).toHaveBeenCalledTimes(2)
  })

  it("says which file is not a photo without sending anything", async () => {
    const { user, choose, prepare, read } = show(good)
    prepare.mockRejectedValueOnce(new Error("decode"))
    await choose("a")
    await user.click(button("Read the recipe"))
    expect(alertText()?.textContent).toMatch(/JPEG/)
    expect(read).not.toHaveBeenCalled()
  })

  it("stops preparing the photos once cancelled", async () => {
    const { user, choose, prepare, read } = show(good)
    let finish: (photo: Blob) => void = () => {}
    prepare.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve
        })
    )
    await choose("a", "b", "c")
    await user.click(button("Read the recipe"))
    await user.click(button("Cancel the reading"))
    finish(new Blob(["a"]))
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(prepare).toHaveBeenCalledOnce()
    expect(read).not.toHaveBeenCalled()
    expect(alertText()?.textContent).toBe("")
  })

  it("ignores an answer that comes after a cancellation", async () => {
    let finish: (answer: ReadAnswer) => void = () => {}
    const { user, choose, onRead, signals, unmount } = show(
      () =>
        new Promise((resolve) => {
          finish = resolve
        })
    )
    await choose("a")
    await user.click(button("Read the recipe"))
    await user.click(button("Cancel the reading"))
    expect(signals[0]?.aborted).toBe(true)
    finish(await good())
    await user.click(button("Read the recipe"))
    expect(onRead).not.toHaveBeenCalled()
    unmount()
    expect(signals[1]?.aborted).toBe(true)
  })
})
